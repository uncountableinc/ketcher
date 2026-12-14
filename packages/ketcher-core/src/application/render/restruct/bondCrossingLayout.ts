import { Bond } from 'domain/entities/bond';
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

function inKetOrder(restruct: ReStruct, drawn: DrawnSegment[]) {
  const position = new Map<number, number>();
  getKetBondSequence(restruct.molecule).forEach((bondId, index) =>
    position.set(bondId, index),
  );
  const last = position.size;
  return [...drawn].sort(
    (a, b) =>
      (position.get(a.bondId) ?? last) - (position.get(b.bondId) ?? last),
  );
}

// Finds the gap of each back bond from the current drawn geometry, and marks
// each bond whose gaps changed for redraw. A moved bond can open or close a
// gap in a bond that did not move, and a change of B resizes every gap, so the
// pass reads every drawn bond. It runs the KET order only when two bonds
// cross, because that order clones the structure.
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

  restruct.bonds.forEach((reBond, bondId) => {
    const cut = cuts.get(bondId) ?? null;
    const unchanged =
      sameCrossingGaps(reBond.crossingCut?.gaps, cut?.gaps) &&
      (!cut || reBond.crossingCut?.axisBegin.equals(cut.axisBegin));
    reBond.crossingCut = cut;
    if (!unchanged) restruct.markBond(bondId, 1);
  });
}
