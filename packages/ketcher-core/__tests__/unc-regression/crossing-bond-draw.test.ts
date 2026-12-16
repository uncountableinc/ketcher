import type { RaphaelPaper } from 'raphael';
import draw from 'application/render/draw';
import type { RenderOptions } from 'application/render/render.types';
import {
  visibleLinePieces,
  type CrossingCut,
} from 'application/render/restruct/bondCrossings';
import type { HalfBond } from 'domain/entities/halfBond';
import { Vec2 } from 'domain/entities/vec2';

/*
 * The bond draw primitives take an optional crossing cut. With a cut, each
 * line of the bond loses the gap interval along the bond axis. Without a cut,
 * each primitive builds the same path as before.
 */

const cut: CrossingCut = {
  axisBegin: new Vec2(0, 0),
  axisDir: new Vec2(1, 0),
  gaps: [{ from: 0.4, to: 0.6 }],
  minPieceLength: 0,
};

const options = {
  lineattr: {},
  bondSnappingStyle: {},
  bondSpace: 0.1,
} as unknown as RenderOptions;

function recordingPaper() {
  const paths: unknown[][] = [];
  const element = { attr: () => element };
  const paper = {
    path: (...args: unknown[]) => {
      paths.push(args);
      return element;
    },
  } as unknown as RaphaelPaper;
  return { paper, paths };
}

function halfBond(x: number, y: number): HalfBond {
  return { p: new Vec2(x, y), norm: new Vec2(0, 1) } as unknown as HalfBond;
}

function stroke(from: [number, number], to: [number, number]) {
  return `M${from[0].toFixed(8)},${from[1].toFixed(8)}L${to[0].toFixed(
    8,
  )},${to[1].toFixed(8)}\t`;
}

function cutStroke(y: number) {
  return stroke([0, y], [0.4, y]) + stroke([0.6, y], [1, y]);
}

describe('crossing bond draw primitives', () => {
  describe('visible line pieces', () => {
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

    it('drops a piece shorter than the minimum piece length', () => {
      // An inner double bond line from 0.35 to 1 keeps only 0.05 before the
      // gap. Round line caps would draw that piece as a dot.
      expect(
        visibleLinePieces(new Vec2(0.35, 0.1), new Vec2(1, 0.1), {
          ...cut,
          minPieceLength: 0.1,
        }),
      ).toEqual([[new Vec2(0.6, 0.1), new Vec2(1, 0.1)]]);
    });

    it('leaves no rounding sliver when a gap runs to the line end', () => {
      // The projection of this end point is one rounding step longer than
      // the line, so a gap that ends at the line length left a piece of
      // length zero, which round line caps draw as a dot.
      const end = new Vec2(3, 5);
      const length = end.length();
      const pieces = visibleLinePieces(new Vec2(0, 0), end, {
        axisBegin: new Vec2(0, 0),
        axisDir: end.normalized(),
        gaps: [{ from: length / 2, to: length }],
        minPieceLength: 0,
      });
      expect(pieces).toHaveLength(1);
      expect(pieces[0][0]).toEqual(new Vec2(0, 0));
    });
  });

  it('draws a single bond as one stroke without a cut', () => {
    const { paper, paths } = recordingPaper();
    draw.bondSingle(paper, halfBond(0, 0), halfBond(1, 0), options, false);
    expect(paths).toEqual([[stroke([0, 0], [1, 0])]]);
  });

  it.each([
    [
      'single',
      (paper: RaphaelPaper) =>
        draw.bondSingle(
          paper,
          halfBond(0, 0),
          halfBond(1, 0),
          options,
          false,
          '#000',
          cut,
        ),
    ],
    [
      'any',
      (paper: RaphaelPaper) =>
        draw.bondAny(
          paper,
          halfBond(0, 0),
          halfBond(1, 0),
          options,
          false,
          cut,
        ),
    ],
    [
      'haptic',
      (paper: RaphaelPaper) =>
        draw.bondHaptic(
          paper,
          halfBond(0, 0),
          halfBond(1, 0),
          options,
          false,
          '#000',
          cut,
        ),
    ],
  ])('draws a %s bond around the gap of a cut', (_, drawBond) => {
    const { paper, paths } = recordingPaper();
    drawBond(paper);
    expect(paths).toEqual([[cutStroke(0)]]);
  });

  it('keeps the double bond path template without a cut', () => {
    const { paper, paths } = recordingPaper();
    draw.bondDouble(
      paper,
      new Vec2(0, 0.05),
      new Vec2(0, -0.05),
      new Vec2(1, 0.05),
      new Vec2(1, -0.05),
      false,
      options,
      false,
    );
    expect(paths[0][0]).toBe('M{0},{1}L{2},{3}M{4},{5}L{6},{7}');
  });

  it('cuts both lines of a double bond', () => {
    const { paper, paths } = recordingPaper();
    draw.bondDouble(
      paper,
      new Vec2(0, 0.05),
      new Vec2(0, -0.05),
      new Vec2(1, 0.05),
      new Vec2(1, -0.05),
      false,
      options,
      false,
      cut,
    );
    expect(paths).toEqual([[cutStroke(0.05) + cutStroke(-0.05)]]);
  });

  it('cuts all three lines of a triple bond', () => {
    const { paper, paths } = recordingPaper();
    draw.bondTriple(
      paper,
      halfBond(0, 0),
      halfBond(1, 0),
      options,
      false,
      '#000',
      cut,
    );
    expect(paths).toEqual([[cutStroke(0) + cutStroke(0.1) + cutStroke(-0.1)]]);
  });

  it('cuts the solid lines of an aromatic bond', () => {
    expect(
      draw.aromaticBondPaths(
        new Vec2(0, 0.05),
        new Vec2(0, -0.05),
        new Vec2(1, 0.05),
        new Vec2(1, -0.05),
        0,
        null,
        cut,
      ),
    ).toEqual([cutStroke(0.05), cutStroke(-0.05)]);
  });

  it('cuts the dashed lines of a query aromatic bond', () => {
    const dash = [0.1, 0.1];
    const [dashed, solid] = draw.aromaticBondPaths(
      new Vec2(0, 0.05),
      new Vec2(0, -0.05),
      new Vec2(1, 0.05),
      new Vec2(1, -0.05),
      1,
      dash,
      cut,
    );
    expect(solid).toBe(cutStroke(-0.05));
    // Dashes 0 to 0.1 and 0.2 to 0.3 before the gap, 0.6 to 0.7 and 0.8 to
    // 0.9 after it.
    const xs = [...dashed.matchAll(/M ([\d.]+) ,/g)].map((m) => Number(m[1]));
    expect(xs.some((x) => x > 0.4 && x < 0.6)).toBe(false);
    expect(xs).toHaveLength(4);
  });
});
