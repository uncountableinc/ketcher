import { BondCrossing } from 'domain/entities/bond';
import { Vec2 } from 'domain/entities/vec2';

const GAP_CLEARANCE = 0.1;
const GAP_MAX_HALF_LENGTH = 0.35;
const GAP_MIN_PIECE_LENGTH = 0.15;
const HAPTIC_LEVEL_TOLERANCE = 0.05;
const ENDPOINT_TOLERANCE = 0.01;
const PARALLEL_SINE = 1e-6;
const MAX_CELLS_PER_SEGMENT = 16;
// The share of a line below which a visible piece is rounding error from the
// projection onto the bond axis.
const ROUNDING_PIECE_SHARE = 1e-9;

export interface CrossingSegment {
  begin: Vec2;
  end: Vec2;
  beginAtom: number;
  endAtom: number;
  rank: number;
  halfWidth: number;
  cut: boolean;
  groupAtoms?: number[];
  groupAtEnd?: boolean;
  hiddenBegin?: number;
  hiddenEnd?: number;
}

export interface CrossingGap {
  from: number;
  to: number;
}

// The gaps of one drawn bond, as distances along the axis that starts at
// axisBegin and runs along the unit vector axisDir. The gaps are sorted and do
// not overlap, as findCrossingGaps returns them. A visible piece shorter than
// minPieceLength is dropped, because round line caps draw it as a dot. Use
// the line width.
export interface CrossingCut {
  axisBegin: Vec2;
  axisDir: Vec2;
  gaps: CrossingGap[];
  minPieceLength: number;
}

export function crossingRank(crossing: BondCrossing | null | undefined) {
  if (crossing === BondCrossing.FRONT) return 1;
  if (crossing === BondCrossing.BACK) return -1;
  return 0;
}

function shareAtom(a: CrossingSegment, b: CrossingSegment) {
  return (
    (a.beginAtom >= 0 &&
      (a.beginAtom === b.beginAtom || a.beginAtom === b.endAtom)) ||
    (a.endAtom >= 0 && (a.endAtom === b.beginAtom || a.endAtom === b.endAtom))
  );
}

function hapticFront(
  haptic: CrossingSegment,
  bond: CrossingSegment,
  bondLength: number,
) {
  const group = haptic.groupAtoms;
  if (
    !group?.length ||
    bond.groupAtoms?.length ||
    !group.includes(bond.beginAtom) ||
    !group.includes(bond.endAtom)
  ) {
    return 0;
  }
  const groupAtEnd = haptic.groupAtEnd ?? true;
  const centre = groupAtEnd ? haptic.end : haptic.begin;
  const metal = groupAtEnd ? haptic.begin : haptic.end;
  const rise = metal.y - centre.y;
  if (Math.abs(rise) <= HAPTIC_LEVEL_TOLERANCE * bondLength) return 0;
  return rise > 0 ? -1 : 1;
}

function isFront(a: CrossingSegment, b: CrossingSegment, bondLength: number) {
  if (a.rank !== b.rank) return a.rank > b.rank;
  let haptic = hapticFront(a, b, bondLength);
  if (haptic === 0) haptic = -hapticFront(b, a, bondLength);
  return haptic > 0;
}

function cellRange(segment: CrossingSegment, cell: number) {
  return {
    x0: Math.floor(Math.min(segment.begin.x, segment.end.x) / cell),
    y0: Math.floor(Math.min(segment.begin.y, segment.end.y) / cell),
    x1: Math.floor(Math.max(segment.begin.x, segment.end.x) / cell),
    y1: Math.floor(Math.max(segment.begin.y, segment.end.y) / cell),
  };
}

function addGap(
  back: CrossingSegment,
  length: number,
  front: CrossingSegment,
  t: number,
  sine: number,
  bondLength: number,
  gaps: CrossingGap[],
) {
  const at = t * length;
  const footprint = front.halfWidth / sine;
  const clearance = front.halfWidth + GAP_CLEARANCE * bondLength;
  const half = Math.max(
    footprint,
    Math.min(clearance / sine, GAP_MAX_HALF_LENGTH * bondLength),
  );
  const piece = GAP_MIN_PIECE_LENGTH * bondLength;
  const spareBegin = at - (back.hiddenBegin ?? 0) - piece;
  const spareEnd = length - (back.hiddenEnd ?? 0) - at - piece;
  const needed = Math.max(spareBegin, spareEnd) >= half ? half : footprint;
  const vanishes = Math.max(spareBegin, spareEnd) < needed;
  const keepsBegin = vanishes || spareBegin >= needed;
  const keepsEnd = vanishes || spareEnd >= needed;
  const from = keepsBegin
    ? at - Math.min(Math.max(spareBegin, footprint), half)
    : 0;
  const to = keepsEnd
    ? at + Math.min(Math.max(spareEnd, footprint), half)
    : length;
  gaps.push({ from: Math.max(0, from), to: Math.min(length, to) });
}

function mergeGaps(gaps: CrossingGap[]) {
  gaps.sort((a, b) => a.from - b.from);
  const merged: CrossingGap[] = [];
  gaps.forEach((gap) => {
    const last = merged[merged.length - 1];
    if (last && gap.from <= last.to) last.to = Math.max(last.to, gap.to);
    else merged.push({ ...gap });
  });
  return merged;
}

export function findCrossingGaps(
  segments: CrossingSegment[],
  bondLength: number,
): CrossingGap[][] {
  const gaps: CrossingGap[][] = segments.map(() => []);
  if (segments.length < 2 || bondLength <= 0) return gaps;

  let cell = bondLength;
  segments.forEach((segment) => {
    cell = Math.max(
      cell,
      Vec2.dist(segment.begin, segment.end) / MAX_CELLS_PER_SEGMENT,
    );
  });

  const grid = new Map<string, number[]>();
  segments.forEach((segment, index) => {
    const { x0, y0, x1, y1 } = cellRange(segment, cell);
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        const key = `${x},${y}`;
        const members = grid.get(key);
        if (members) members.push(index);
        else grid.set(key, [index]);
      }
    }
  });

  const endpointTolerance = ENDPOINT_TOLERANCE * bondLength;
  const testedWith: number[] = segments.map(() => -1);
  const directions = segments.map((segment) => segment.end.sub(segment.begin));
  const lengths = directions.map((direction) => direction.length());
  segments.forEach((a, i) => {
    const r = directions[i];
    const lengthA = lengths[i];
    if (lengthA <= endpointTolerance) return;

    const { x0, y0, x1, y1 } = cellRange(a, cell);
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        (grid.get(`${x},${y}`) ?? []).forEach((j) => {
          if (j <= i || testedWith[j] === i) return;
          testedWith[j] = i;

          const b = segments[j];
          if (shareAtom(a, b)) return;
          const s = directions[j];
          const lengthB = lengths[j];
          if (lengthB <= endpointTolerance) return;
          const denominator = Vec2.cross(r, s);
          const sine = Math.abs(denominator) / (lengthA * lengthB);
          if (sine < PARALLEL_SINE) return;

          const qx = b.begin.x - a.begin.x;
          const qy = b.begin.y - a.begin.y;
          const t = (qx * s.y - qy * s.x) / denominator;
          const u = (qx * r.y - qy * r.x) / denominator;
          if (
            t * lengthA <= endpointTolerance ||
            (1 - t) * lengthA <= endpointTolerance ||
            u * lengthB <= endpointTolerance ||
            (1 - u) * lengthB <= endpointTolerance
          ) {
            return;
          }

          if (isFront(a, b, bondLength)) {
            if (b.cut) addGap(b, lengthB, a, u, sine, bondLength, gaps[j]);
          } else if (a.cut) {
            addGap(a, lengthA, b, t, sine, bondLength, gaps[i]);
          }
        });
      }
    }
  });

  return gaps.map(mergeGaps);
}

// Returns the visible pieces of the line from a to b. Each line of a double,
// triple, or aromatic bond projects onto the bond axis, so all of them lose
// the same interval, as in the Indigo drawLineWithGaps.
export function visibleLinePieces(
  a: Vec2,
  b: Vec2,
  cut: CrossingCut | null | undefined,
): [Vec2, Vec2][] {
  if (!cut?.gaps.length) return [[a, b]];
  const sa = Vec2.dot(a.sub(cut.axisBegin), cut.axisDir);
  const sb = Vec2.dot(b.sub(cut.axisBegin), cut.axisDir);
  if (Math.abs(sb - sa) < PARALLEL_SINE) return [[a, b]];

  const forward = sa < sb;
  const first = forward ? a : b;
  const last = forward ? b : a;
  const s0 = Math.min(sa, sb);
  const s1 = Math.max(sa, sb);
  const at = (s: number) => {
    const f = (s - s0) / (s1 - s0);
    return Vec2.lc2(first, 1 - f, last, f);
  };

  // The pieces of an inner double bond line can be much shorter than those
  // of the centre line that the crossing rule sized.
  const minPiece = Math.max(
    cut.minPieceLength,
    ROUNDING_PIECE_SHARE * (s1 - s0),
  );
  const pieces: [Vec2, Vec2][] = [];
  let start = s0;
  cut.gaps.forEach((gap) => {
    if (gap.to <= start || gap.from >= s1) return;
    if (gap.from - start > minPiece) pieces.push([at(start), at(gap.from)]);
    start = gap.to;
  });
  if (s1 - start > minPiece) pieces.push([at(start), last]);
  return pieces;
}
