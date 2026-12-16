import {
  crossingRank,
  findCrossingGaps,
  visibleLinePieces,
  type CrossingSegment,
} from 'application/render/restruct/bondCrossings';
import { BondCrossing } from 'domain/entities/bond';
import { Vec2 } from 'domain/entities/vec2';

/*
 * The crossing rule matches the Indigo render2d rule: of two segments that
 * cross at an interior point and share no atom, the higher Crossing rank is in
 * front, then the haptic rule, then the later segment in KET order. The back
 * segment loses (front half width + 0.1) / sine, capped at 0.35 and never
 * below the front line, each side. A side whose visible piece would be
 * shorter than 0.15 is dropped, and the gap narrows only when both sides
 * would drop.
 */

const HALF_WIDTH = 1 / 60;

function segment(
  begin: [number, number],
  end: [number, number],
  atoms: [number, number],
  extra: Partial<CrossingSegment> = {},
): CrossingSegment {
  return {
    begin: new Vec2(begin[0], begin[1]),
    end: new Vec2(end[0], end[1]),
    beginAtom: atoms[0],
    endAtom: atoms[1],
    rank: 0,
    halfWidth: HALF_WIDTH,
    cut: true,
    ...extra,
  };
}

const horizontal = (extra?: Partial<CrossingSegment>) =>
  segment([0, 0], [1, 0], [0, 1], extra);
const vertical = (extra?: Partial<CrossingSegment>) =>
  segment([0.5, -0.5], [0.5, 0.5], [2, 3], extra);

const halfGap = HALF_WIDTH + 0.1;

describe('crossing bond rule', () => {
  it('maps Crossing values to ranks', () => {
    expect(crossingRank(BondCrossing.FRONT)).toBe(1);
    expect(crossingRank(BondCrossing.BACK)).toBe(-1);
    expect(crossingRank(null)).toBe(0);
    expect(crossingRank(undefined)).toBe(0);
  });

  describe('visible line pieces', () => {
    const cut = {
      axisBegin: new Vec2(0, 0),
      axisDir: new Vec2(1, 0),
      gaps: [{ from: 0.4, to: 0.6 }],
    };

    it('returns the whole line when no cut is present', () => {
      expect(visibleLinePieces(new Vec2(0, 0), new Vec2(1, 0), null)).toEqual([
        [new Vec2(0, 0), new Vec2(1, 0)],
      ]);
    });

    it('removes the cut interval from a line', () => {
      expect(visibleLinePieces(new Vec2(0, 0), new Vec2(1, 0), cut)).toEqual([
        [new Vec2(0, 0), new Vec2(0.4, 0)],
        [new Vec2(0.6, 0), new Vec2(1, 0)],
      ]);
    });

    it('preserves the gap when the line endpoints are reversed', () => {
      expect(visibleLinePieces(new Vec2(1, 0), new Vec2(0, 0), cut)).toEqual([
        [new Vec2(0, 0), new Vec2(0.4, 0)],
        [new Vec2(0.6, 0), new Vec2(1, 0)],
      ]);
    });
  });

  it('cuts the earlier bond in KET order on a tie', () => {
    const [first, second] = findCrossingGaps([horizontal(), vertical()], 1);
    expect(second).toEqual([]);
    expect(first).toHaveLength(1);
    expect(first[0].from).toBeCloseTo(0.5 - halfGap);
    expect(first[0].to).toBeCloseTo(0.5 + halfGap);
  });

  it('puts the higher Crossing rank in front', () => {
    const [first, second] = findCrossingGaps(
      [horizontal({ rank: 1 }), vertical()],
      1,
    );
    expect(first).toEqual([]);
    expect(second).toHaveLength(1);

    const [backFirst, backSecond] = findCrossingGaps(
      [horizontal(), vertical({ rank: -1 })],
      1,
    );
    expect(backFirst).toEqual([]);
    expect(backSecond).toHaveLength(1);
  });

  it('widens the gap at a shallow angle up to 0.35 bond length', () => {
    const shallow = segment([0.1, -0.05], [1.1, 0.05], [2, 3]);
    const [gap] = findCrossingGaps(
      [segment([0, 0], [1.2, 0], [0, 1]), shallow],
      1,
    )[0];
    expect(gap.from).toBeCloseTo(0.25);
    expect(gap.to).toBeCloseTo(0.95);
  });

  it('uses the front half width for a double front bond', () => {
    const [gap] = findCrossingGaps(
      [horizontal(), vertical({ halfWidth: 0.1 })],
      1,
    )[0];
    expect(gap.to - gap.from).toBeCloseTo(0.4);
  });

  it('skips shared, touching, parallel, and collinear segments', () => {
    const shared = segment([0.5, -0.5], [0.5, 0.5], [1, 3]);
    const touching = segment([0.5, 0], [0.5, 1], [2, 3]);
    const parallel = segment([0, 0.5], [1, 0.5], [2, 3]);
    const collinear = segment([0.5, 0], [1.5, 0], [2, 3]);
    [shared, touching, parallel, collinear].forEach((other) => {
      expect(findCrossingGaps([horizontal(), other], 1)).toEqual([[], []]);
    });
  });

  it('keeps a back bond whole when it is not cut', () => {
    expect(
      findCrossingGaps([horizontal({ cut: false }), vertical()], 1),
    ).toEqual([[], []]);
  });

  it('merges overlapping gaps and keeps separate ones', () => {
    const near = segment([0.6, -0.5], [0.6, 0.5], [4, 5]);
    const far = segment([0.1, -0.5], [0.1, 0.5], [6, 7]);
    const [gaps] = findCrossingGaps([horizontal(), vertical(), near, far], 1);
    expect(gaps).toHaveLength(2);
    expect(gaps[0].from).toBeCloseTo(0);
    expect(gaps[0].to).toBeCloseTo(0.1 + halfGap);
    expect(gaps[1].from).toBeCloseTo(0.5 - halfGap);
    expect(gaps[1].to).toBeCloseTo(0.6 + halfGap);
  });

  describe('visible pieces', () => {
    const angle = (20 * Math.PI) / 180;
    const slanted = segment(
      [0.5 - Math.cos(angle), -Math.sin(angle)],
      [0.5 + Math.cos(angle), Math.sin(angle)],
      [2, 3],
    );
    const verticalAt = (x: number) => segment([x, -0.5], [x, 0.5], [2, 3]);

    it('keeps both pieces and the clearance when both fit', () => {
      const [gap] = findCrossingGaps([horizontal(), verticalAt(0.7)], 1)[0];
      expect(gap.from).toBeCloseTo(0.7 - halfGap);
      expect(gap.to).toBeCloseTo(0.7 + halfGap);
    });

    it('keeps the clearance and drops a short piece near an atom', () => {
      const [end] = findCrossingGaps([horizontal(), verticalAt(0.85)], 1)[0];
      expect(end.from).toBeCloseTo(0.85 - halfGap);
      expect(end.to).toBeCloseTo(1);

      const [begin] = findCrossingGaps([horizontal(), verticalAt(0.15)], 1)[0];
      expect(begin.from).toBeCloseTo(0);
      expect(begin.to).toBeCloseTo(0.15 + halfGap);
    });

    it('drops the piece between a label and the gap', () => {
      const [gap] = findCrossingGaps(
        [horizontal({ hiddenEnd: 0.25 }), verticalAt(0.85)],
        1,
      )[0];
      expect(gap.from).toBeCloseTo(0.85 - halfGap);
      expect(gap.to).toBeCloseTo(1);
    });

    it('narrows the gap to keep a piece on each side of a short bond', () => {
      const [gap] = findCrossingGaps(
        [horizontal({ hiddenBegin: 0.25, hiddenEnd: 0.25 }), slanted],
        1,
      )[0];
      expect(gap.from).toBeCloseTo(0.4);
      expect(gap.to).toBeCloseTo(0.6);
    });

    it('never narrows the gap below the front line', () => {
      const [gap] = findCrossingGaps(
        [horizontal({ hiddenBegin: 0.45, hiddenEnd: 0.45 }), slanted],
        1,
      )[0];
      const cover = HALF_WIDTH / Math.sin(angle);
      expect(gap.from).toBeCloseTo(0.5 - cover);
      expect(gap.to).toBeCloseTo(0.5 + cover);
    });
  });

  describe('haptic rule', () => {
    const ringBond = segment([0, 0], [1, 0], [0, 1]);
    const haptic = (metalY: number) =>
      segment([0.5, metalY], [0.5, -metalY], [9, -1], {
        groupAtoms: [0, 1, 2, 3, 4],
        groupAtEnd: true,
      });

    it('puts the ring bond in front when the group is above the metal', () => {
      const [ring, line] = findCrossingGaps([ringBond, haptic(1)], 1);
      expect(ring).toEqual([]);
      expect(line).toHaveLength(1);
    });

    it('puts the haptic line in front when the group is below the metal', () => {
      const [ring, line] = findCrossingGaps([ringBond, haptic(-1)], 1);
      expect(ring).toHaveLength(1);
      expect(line).toEqual([]);
    });

    it('falls back to KET order when the heights match', () => {
      const level = segment([0.5, 0.01], [0.6, -0.01], [9, -1], {
        groupAtoms: [0, 1],
      });
      const flat = segment([0, 0], [1, 0.005], [0, 1]);
      const [ring, line] = findCrossingGaps([flat, level], 1);
      expect(ring).toHaveLength(1);
      expect(line).toEqual([]);
    });

    it('lets a Crossing value override the haptic rule', () => {
      const [ring, line] = findCrossingGaps(
        [{ ...ringBond, rank: -1 }, haptic(1)],
        1,
      );
      expect(ring).toHaveLength(1);
      expect(line).toEqual([]);
    });

    it('ignores a bond outside the group', () => {
      const outside = segment([0, 0], [1, 0], [7, 8]);
      const [bond, line] = findCrossingGaps([outside, haptic(1)], 1);
      expect(bond).toHaveLength(1);
      expect(line).toEqual([]);
    });
  });

  it('finds crossings of a long bond through the grid', () => {
    const long = segment([0, 0], [40, 0], [0, 1]);
    const crossers = Array.from({ length: 20 }, (_, index) =>
      segment(
        [2 * index + 0.5, -0.5],
        [2 * index + 0.5, 0.5],
        [10 + 2 * index, 11 + 2 * index],
      ),
    );
    const [gaps] = findCrossingGaps([long, ...crossers], 1);
    expect(gaps).toHaveLength(20);
  });

  describe('dense cell', () => {
    function denseCell(count: number) {
      let seed = 7;
      const random = () => {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        return seed / 2147483648;
      };
      return Array.from({ length: count }, (_, index) => {
        const x = 0.35 + 0.2 * random();
        const y = 0.1 + 0.2 * random();
        const direction = random() * Math.PI;
        return segment(
          [x, y],
          [x + 0.3 * Math.cos(direction), y + 0.3 * Math.sin(direction)],
          [2 * index, 2 * index + 1],
        );
      });
    }

    function crossingAt(back: CrossingSegment, front: CrossingSegment) {
      const r = back.end.sub(back.begin);
      const s = front.end.sub(front.begin);
      const denominator = Vec2.cross(r, s);
      if (Math.abs(denominator) < 1e-3 * r.length() * s.length()) return null;
      const q = front.begin.sub(back.begin);
      const t = Vec2.cross(q, s) / denominator;
      const u = Vec2.cross(q, r) / denominator;
      const margin = 0.02;
      const interior =
        Math.min(t, 1 - t) * r.length() > margin &&
        Math.min(u, 1 - u) * s.length() > margin;
      return interior ? t * r.length() : null;
    }

    function p95CrossingPass(segments: CrossingSegment[], runs: number) {
      const times = Array.from({ length: runs }, () => {
        const start = performance.now();
        findCrossingGaps(segments, 1);
        return performance.now() - start;
      }).sort((a, b) => a - b);
      return times[Math.ceil(0.95 * runs) - 1];
    }

    it('gives every crossing pair in one cell its gap', () => {
      const segments = denseCell(300);
      const gaps = findCrossingGaps(segments, 1);
      let crossings = 0;
      const missed: number[][] = [];
      segments.forEach((back, i) => {
        segments.slice(i + 1).forEach((front, offset) => {
          const at = crossingAt(back, front);
          if (at === null) return;
          crossings++;
          if (!gaps[i].some((gap) => gap.from <= at && at <= gap.to)) {
            missed.push([i, i + 1 + offset]);
          }
        });
      });
      expect(crossings).toBeGreaterThan(1000);
      expect(missed).toEqual([]);
    });

    it('keeps the crossing pass within its limits when every bond shares one cell', () => {
      expect(p95CrossingPass(denseCell(500), 20)).toBeLessThanOrEqual(500);
      expect(p95CrossingPass(denseCell(2000), 5)).toBeLessThanOrEqual(6000);
    }, 60000);
  });
});
