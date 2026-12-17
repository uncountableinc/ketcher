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

// A gap end that moves less than this share of B keeps the drawn pieces of
// its bond. Each step of a drag changes B, and so every gap, by a fraction of
// a pixel, and a redraw of every back bond on each step costs more than the
// shift it shows.
const GAP_REDRAW_TOLERANCE = 1e-3;

// Lists each input of the KET bond order. The cache skips a structure clone
// during drag steps and is replaced when the structure topology changes.
function topologyKey(struct: Struct) {
  const parts: string[] = [];
  struct.frags.forEach((_fragment, fragmentId) => parts.push(`f${fragmentId}`));
  struct.atoms.forEach((atom, atomId) =>
    parts.push(`a${atomId}:${atom.fragment}:${[...atom.sgs].join('.')}`),
  );
  struct.bonds.forEach((bond, bondId) =>
    parts.push(`b${bondId}:${bond.begin}:${bond.end}:${bond.type}`),
  );
  struct.rgroups.forEach((rgroup, rgroupId) =>
    parts.push(`r${rgroupId}:${[...rgroup.frags].join('.')}`),
  );
  struct.attachmentGroups.forEach((group, groupId) =>
    parts.push(`g${groupId}:${group.atomIds.join('.')}`),
  );
  return parts.join(' ');
}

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

// Whether any two drawn bonds cross. The real pass needs the KET bond order,
// which prepares a KET serialization of the structure, so this cheap check
// skips that work on the usual redraw where nothing crosses.
function hasCrossing(drawn: DrawnSegment[], bondLength: number) {
  const segments = drawn.map(({ segment }) => ({ ...segment, cut: true }));
  return findCrossingGaps(segments, bondLength).some((gaps) => gaps.length);
}

function inKetOrder(restruct: ReStruct, drawn: DrawnSegment[]) {
  const topology = topologyKey(restruct.molecule);
  let position: Map<number, number>;
  if (
    restruct.crossingKetOrderTopology === topology &&
    restruct.crossingKetOrder !== null
  ) {
    position = restruct.crossingKetOrder;
  } else {
    position = new Map<number, number>();
    getKetBondSequence(restruct.molecule).forEach((bondId, index) =>
      position.set(bondId, index),
    );
    restruct.crossingKetOrderTopology = topology;
    restruct.crossingKetOrder = position;
  }
  const last = position.size;
  return [...drawn].sort(
    (a, b) =>
      (position.get(a.bondId) ?? last) - (position.get(b.bondId) ?? last),
  );
}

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
// gap in a bond that did not move, so the pass reads every drawn bond.
export function updateBondCrossingCuts(restruct: ReStruct): void {
  const drawn: DrawnSegment[] = [];
  restruct.bonds.forEach((reBond, bondId) => {
    const segment = reBond.getCrossingSegment(restruct);
    if (segment) drawn.push({ bondId, segment });
  });

  const bondLength = meanBondLength(restruct, drawn);
  const { lineWidth } = restruct.render.options;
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
        minPieceLength: lineWidth,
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
