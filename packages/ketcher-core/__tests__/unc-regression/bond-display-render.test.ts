import { HapticBondStyle, ReStruct, Render } from 'application/render';
import type { RenderOptions } from 'application/render/render.types';
import {
  getBoldBarEndCorners,
  isExplicitBoldBond,
} from 'application/render/restruct/boldBondGeometry';
import { Atom, Bond, BondDisplay, Struct, Vec2 } from 'domain/entities';

type SvgSvgElementWithRaphaelMethods = SVGSVGElement & {
  createSVGMatrix: () => DOMMatrix;
  createSVGPoint: () => DOMPoint;
};

const option = {
  microModeScale: 20,
  width: 100,
  height: 100,
} as RenderOptions;

function mockSvgGeometry() {
  const svgSvgElement = globalThis.SVGSVGElement
    .prototype as unknown as SvgSvgElementWithRaphaelMethods;
  const identity = {
    a: 1,
    b: 0,
    c: 0,
    d: 1,
    e: 0,
    f: 0,
    inverse() {
      return this;
    },
    multiply() {
      return this;
    },
    translate() {
      return this;
    },
    scale() {
      return this;
    },
    rotate() {
      return this;
    },
  };
  svgSvgElement.createSVGMatrix = () => identity as unknown as DOMMatrix;
  svgSvgElement.createSVGPoint = () =>
    ({
      x: 0,
      y: 0,
      matrixTransform() {
        return this;
      },
    }) as unknown as DOMPoint;
  globalThis.SVGElement.prototype.getBBox = () =>
    ({ x: 0, y: 0, width: 10, height: 10 }) as DOMRect;
}

function addBond(
  struct: Struct,
  begin: number,
  end: number,
  attrs: Partial<Bond> = {},
): number {
  const bond = new Bond({
    begin,
    end,
    type: Bond.PATTERN.TYPE.SINGLE,
    ...attrs,
  });
  const bondId = struct.bonds.add(bond);
  struct.bondInitHalfBonds(bondId, bond);
  return bondId;
}

function renderBondPaths(
  struct: Struct,
  begin: number,
  end: number,
  renderOptions = option,
) {
  struct.initNeighbors();
  struct.setImplicitHydrogen();
  struct.markFragments();
  const container = document.createElement('div');
  document.body.appendChild(container);
  const render = new Render(container, renderOptions);
  const restruct = new ReStruct(struct, render);
  restruct.update(true);
  return Array.from(
    container.querySelectorAll(
      `path[data-testid="bond"][data-fromatomid="${begin}"][data-toatomid="${end}"]`,
    ),
  ).map((path) => ({
    d: path.getAttribute('d') ?? '',
    fill: path.getAttribute('fill'),
    strokeDasharray: path.getAttribute('stroke-dasharray'),
  }));
}

function chain(type: number, display?: BondDisplay) {
  const struct = new Struct();
  const left = struct.atoms.add(new Atom({ label: 'C', pp: new Vec2(0, 1) }));
  const begin = struct.atoms.add(new Atom({ label: 'C', pp: new Vec2(1, 0) }));
  const end = struct.atoms.add(new Atom({ label: 'C', pp: new Vec2(2, 0) }));
  const right = struct.atoms.add(new Atom({ label: 'C', pp: new Vec2(3, 1) }));
  addBond(struct, left, begin);
  addBond(struct, begin, end, { type, display });
  addBond(struct, end, right);
  return { struct, begin, end };
}

function lineCommands(d: string): number {
  return d.match(/L/g)?.length ?? 0;
}

describe('explicit bold bond rendering', () => {
  beforeEach(mockSvgGeometry);

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('draws an ordinary single bond as one line', () => {
    const { struct, begin, end } = chain(Bond.PATTERN.TYPE.SINGLE);

    const paths = renderBondPaths(struct, begin, end);

    expect(paths).toHaveLength(1);
    expect(lineCommands(paths[0].d)).toBe(1);
  });

  it.each([
    [HapticBondStyle.Solid, null],
    [HapticBondStyle.Dashed, '3,4'],
  ])('applies the %s haptic bond style', (hapticBondStyle, dashArray) => {
    const struct = new Struct();
    const begin = struct.atoms.add(
      new Atom({ label: 'Fe', pp: new Vec2(0, 0) }),
    );
    const end = struct.atoms.add(new Atom({ label: 'C', pp: new Vec2(2, 0) }));
    addBond(struct, begin, end, {
      type: Bond.PATTERN.TYPE.HAPTIC,
    });

    const paths = renderBondPaths(struct, begin, end, {
      ...option,
      hapticBondStyle,
    });

    expect(paths).toHaveLength(1);
    expect(paths[0].strokeDasharray).toBe(dashArray);
  });

  it('draws a solid haptic bond when the style is omitted', () => {
    const struct = new Struct();
    const begin = struct.atoms.add(
      new Atom({ label: 'Fe', pp: new Vec2(0, 0) }),
    );
    const end = struct.atoms.add(new Atom({ label: 'C', pp: new Vec2(2, 0) }));
    addBond(struct, begin, end, {
      type: Bond.PATTERN.TYPE.HAPTIC,
    });

    const paths = renderBondPaths(struct, begin, end);

    expect(paths).toHaveLength(1);
    expect(paths[0].strokeDasharray).toBeNull();
  });

  it('draws a bold single bond as a filled bar', () => {
    const { struct, begin, end } = chain(
      Bond.PATTERN.TYPE.SINGLE,
      BondDisplay.BOLD,
    );

    const paths = renderBondPaths(struct, begin, end);

    expect(paths).toHaveLength(1);
    expect(lineCommands(paths[0].d)).toBe(3);
    expect(paths[0].d).toMatch(/Z$/i);
  });

  it('draws a bold double bond as a filled bar and a second line', () => {
    const { struct, begin, end } = chain(
      Bond.PATTERN.TYPE.DOUBLE,
      BondDisplay.BOLD,
    );

    const paths = renderBondPaths(struct, begin, end);
    const allPaths = Array.from(document.querySelectorAll('path')).map(
      (path) => path.getAttribute('d') ?? '',
    );

    expect(lineCommands(paths[0].d)).toBe(3);
    expect(allPaths.filter((d) => lineCommands(d) === 3)).toHaveLength(1);
    expect(allPaths).toContainEqual(expect.stringMatching(/^M[^L]*L[^L]*$/));
    expect(
      allPaths.filter((d) => /^M[^L]*L[^L]*$/.test(d)).length,
    ).toBeGreaterThanOrEqual(3);
  });

  it('draws a bold aromatic ring bond as a filled bar', () => {
    const struct = new Struct();
    const ids = [0, 1, 2, 3, 4, 5].map((index) => {
      const angle = (Math.PI / 3) * index;
      return struct.atoms.add(
        new Atom({
          label: 'C',
          pp: new Vec2(Math.cos(angle), Math.sin(angle)),
        }),
      );
    });
    ids.forEach((id, index) => {
      addBond(struct, id, ids[(index + 1) % ids.length], {
        type: Bond.PATTERN.TYPE.AROMATIC,
        display: index === 0 ? BondDisplay.BOLD : undefined,
      });
    });

    const paths = renderBondPaths(struct, ids[0], ids[1]);

    expect(paths).toHaveLength(1);
    expect(lineCommands(paths[0].d)).toBe(3);
  });

  it('computes bond geometry before drawing so a wedge beside a stereo-bold wedge matches redraw', () => {
    // The shared-far bond is stereo bold, because the start-shared and
    // tail-far bonds end at its atoms. Every bond computes its geometry before
    // drawing, so the wide end of the start-shared bond on the first render
    // matches its redraw.
    const struct = new Struct();
    const start = struct.atoms.add(
      new Atom({ label: 'C', pp: new Vec2(0, 0) }),
    );
    const shared = struct.atoms.add(
      new Atom({ label: 'C', pp: new Vec2(1, 0.5) }),
    );
    const far = struct.atoms.add(new Atom({ label: 'C', pp: new Vec2(2, 0) }));
    const tail = struct.atoms.add(
      new Atom({ label: 'C', pp: new Vec2(3, 0.5) }),
    );
    const up = { stereo: Bond.PATTERN.STEREO.UP };
    const firstBond = addBond(struct, start, shared, up);
    addBond(struct, shared, far, up);
    addBond(struct, tail, far, up);

    struct.initNeighbors();
    struct.setImplicitHydrogen();
    struct.markFragments();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const render = new Render(container, option);
    const restruct = new ReStruct(struct, render);

    restruct.update(true);
    const selector = `path[data-testid="bond"][data-fromatomid="${start}"][data-toatomid="${shared}"]`;
    const firstRenderPaths = Array.from(
      container.querySelectorAll(selector),
    ).map((path) => path.getAttribute('d'));

    expect(firstRenderPaths).toEqual(['M10,5L20,8.32555721L20,11.67444279Z']);

    restruct.markBond(firstBond, 1);
    restruct.update(false);
    const redrawPaths = Array.from(container.querySelectorAll(selector)).map(
      (path) => path.getAttribute('d'),
    );

    expect(redrawPaths).toEqual(firstRenderPaths);
  });

  it('ignores bold on a stereo or triple bond', () => {
    const base = {
      customQuery: null,
      display: BondDisplay.BOLD,
    };

    expect(
      isExplicitBoldBond({
        ...base,
        type: Bond.PATTERN.TYPE.SINGLE,
        stereo: Bond.PATTERN.STEREO.UP,
      }),
    ).toBe(false);
    expect(
      isExplicitBoldBond({
        ...base,
        type: Bond.PATTERN.TYPE.TRIPLE,
        stereo: Bond.PATTERN.STEREO.NONE,
      }),
    ).toBe(false);
    expect(
      isExplicitBoldBond({
        ...base,
        type: Bond.PATTERN.TYPE.AROMATIC,
        stereo: Bond.PATTERN.STEREO.NONE,
      }),
    ).toBe(true);
  });

  it('orders bar corners the same way with and without a neighbour', () => {
    const dir = new Vec2(1, 0);
    const halfBond = { p: new Vec2(0, 0), dir, norm: dir.turnLeft() };

    const [plainFirst] = getBoldBarEndCorners(halfBond, undefined, 1);
    const [mitredFirst] = getBoldBarEndCorners(
      halfBond,
      { dir: new Vec2(-0.5, 0.86) },
      1,
    );

    expect(Vec2.cross(dir, plainFirst)).toBeGreaterThan(0);
    expect(Vec2.cross(dir, mitredFirst)).toBeGreaterThan(0);
    expect(Vec2.dist(plainFirst, halfBond.p)).toBeCloseTo(0.7);
  });
});
