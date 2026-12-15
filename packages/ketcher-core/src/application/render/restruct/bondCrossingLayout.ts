import { Bond } from 'domain/entities/bond';
import type { Struct } from 'domain/entities/struct';
import { Vec2 } from 'domain/entities/vec2';
import { getKetBondSequence } from 'domain/serializers/ket/toKet/bondSequence';
import {
  findCrossingGaps,
  sameCrossingGaps,
  type CrossingCut,
  type CrossingSegment,
} from './bondCrossings';
import type ReStruct from './restruct';

interface DrawnSegment {
  bondId: number;
  segment: CrossingSegment;
}

interface KetOrder {
  topology: string;
  position: Map<number, number>;
}

// A gap end that moves less than this share of B keeps the drawn pieces of
// its bond. Each step of a drag changes B, and so every gap, by a fraction of
// a pixel, and a redraw of every back bond on each step costs more than the
// shift it shows.
const GAP_REDRAW_TOLERANCE = 1e-3;

// The KET order depends only on the topology of the structure, so the steps
// of a drag reuse the order of the first step and skip the structure clone.
const ketOrders = new WeakMap<ReStruct, KetOrder>();

// B in the crossing rule: the mean length of the drawn bonds, without the
// haptic lines, as Indigo computes it. One model unit is one standard bond.
function meanBondLength(restruct: ReStruct, drawn: DrawnSegment[]) {
  let total = 0;
  let count = 0;
  drawn.forEach(({ bondId, segment }) => {
    if (restruct.molecule.bonds.get(bondId)?.type === Bond.PATTERN.TYPE.HAPTIC)
      return;
    total += Vec2.dist(segment.begin, segment.end);
    count++;
  });
  return count > 0 ? total / count : restruct.render.options.microModeScale;
}

function hasCrossing(drawn: DrawnSegment[], bondLength: number) {
  const segments = drawn.map(({ segment }) => ({ ...segment, cut: true }));
  return findCrossingGaps(segments, bondLength).some((gaps) => gaps.length);
}

// Lists each input of the KET bond order: the fragment order, the fragment
// and S-groups of each atom, the bond order with the ends and type of each
// bond, the R-group fragments, and the attachment groups.
function topologyKey(struct: Struct) {
  const parts: string[] = [];
  struct.frags.forEach((_fragment, fragmentId) => parts.push(`f${fragmentId}`));
  struct.atoms.forEach((atom, atomId) =>
    parts.push(`a${atomId}:${atom.fragment}:${[...atom.sgs].join('.')}`),
  );
  struct.bonds.forEach((bond, bondId) =>
    parts.push(`b${bondId}:${bond.begin}:${bond.end}:${bond.type}`),
  );
  struct.rgroups.forEach((rgroup, rgnumber) =>
    parts.push(`r${rgnumber}:${[...rgroup.frags].join('.')}`),
  );
  struct.attachmentGroups.forEach((group, groupId) =>
    parts.push(`g${groupId}:${group.atomIds.join('.')}`),
  );
  return parts.join(' ');
}

function ketPositions(restruct: ReStruct) {
  const topology = topologyKey(restruct.molecule);
  const cached = ketOrders.get(restruct);
  if (cached?.topology === topology) return cached.position;

  const position = new Map<number, number>();
  getKetBondSequence(restruct.molecule).forEach((bondId, index) =>
    position.set(bondId, index),
  );
  ketOrders.set(restruct, { topology, position });
  return position;
}

function inKetOrder(restruct: ReStruct, drawn: DrawnSegment[]) {
  const position = ketPositions(restruct);
  const last = position.size;
  return [...drawn].sort(
    (a, b) =>
      (position.get(a.bondId) ?? last) - (position.get(b.bondId) ?? last),
  );
}

// True when the drawn pieces of a bond still show its new cut: the bond did
// not move, and no gap end moved more than the tolerance.
function keepsDrawnCut(
  drawn: CrossingCut | null,
  cut: CrossingCut | null,
  tolerance: number,
) {
  if (!drawn || !cut) return !drawn && !cut;
  return (
    drawn.axisBegin.equals(cut.axisBegin) &&
    drawn.axisDir.equals(cut.axisDir) &&
    sameCrossingGaps(drawn.gaps, cut.gaps, tolerance)
  );
}

// Finds the gap of each back bond from the current drawn geometry, and marks
// each bond whose gaps changed for redraw. A moved bond can open or close a
// gap in a bond that did not move, and a change of B resizes every gap, so the
// pass reads every drawn bond. It computes the KET order only when two bonds
// cross and the topology changed, because that order clones the structure.
export function updateBondCrossingCuts(restruct: ReStruct): void {
  const drawn: DrawnSegment[] = [];
  restruct.bonds.forEach((reBond, bondId) => {
    const segment = reBond.getCrossingSegment(restruct);
    if (segment) drawn.push({ bondId, segment });
  });

  const bondLength = meanBondLength(restruct, drawn);
  const cuts = new Map<number, CrossingCut>();
  if (hasCrossing(drawn, bondLength)) {
    const ordered = inKetOrder(restruct, drawn);
    const gaps = findCrossingGaps(
      ordered.map(({ segment }) => segment),
      bondLength,
    );
    ordered.forEach(({ bondId, segment }, index) => {
      if (!gaps[index].length) return;
      cuts.set(bondId, {
        axisBegin: segment.begin,
        axisDir: segment.end.sub(segment.begin).normalized(),
        gaps: gaps[index],
      });
    });
  }

  const tolerance = GAP_REDRAW_TOLERANCE * bondLength;
  restruct.bonds.forEach((reBond, bondId) => {
    const cut = cuts.get(bondId) ?? null;
    if (keepsDrawnCut(reBond.crossingCut, cut, tolerance)) return;
    reBond.crossingCut = cut;
    restruct.markBond(bondId, 1);
  });
}
