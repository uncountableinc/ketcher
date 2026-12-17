import { ReStruct, Render } from 'application/render';
import type { RenderOptions } from 'application/render/render.types';
import { Atom, Bond, BondDisplay, Struct, Vec2 } from 'domain/entities';

/*
 * The crossing rule reads the half width of each bond from getCrossingSegment
 * and makes the gap in the back bond clear that width. The half width must
 * reach the outer edge of the outermost line that the bond draws, or the back
 * bond runs into the front bond. The cut flag tells the rule which bonds
 * draw a gap when they are the back bond.
 */

type SvgSvgElementWithRaphaelMethods = SVGSVGElement & {
  createSVGMatrix: () => DOMMatrix;
  createSVGPoint: () => DOMPoint;
};

type DrawnPath = { node?: Element; items?: DrawnPath[] };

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
  // An empty box, so no atom label clips a bond end in these tests.
  globalThis.SVGElement.prototype.getBBox = () =>
    ({ x: 0, y: 0, width: 0, height: 0 }) as DOMRect;
}

function addAtom(struct: Struct, x: number, y: number) {
  return struct.atoms.add(new Atom({ label: 'C', pp: new Vec2(x, y) }));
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

function render(struct: Struct) {
  struct.initNeighbors();
  struct.setImplicitHydrogen();
  struct.markFragments();
  const container = document.createElement('div');
  document.body.appendChild(container);
  const restruct = new ReStruct(struct, new Render(container, option));
  restruct.update(true);
  return restruct;
}

// The bond from (1, 0) to (2, 0), with a neighbour bond at each end on the
// same side, so a double bond shifts its second line to that side.
function inChain(attrs: Partial<Bond>) {
  const struct = new Struct();
  const begin = addAtom(struct, 1, 0);
  const end = addAtom(struct, 2, 0);
  addBond(struct, addAtom(struct, 0, 1), begin);
  const bondId = addBond(struct, begin, end, attrs);
  addBond(struct, end, addAtom(struct, 3, 1));
  return { struct, bondId };
}

function alone(attrs: Partial<Bond>) {
  const struct = new Struct();
  const bondId = addBond(
    struct,
    addAtom(struct, 1, 0),
    addAtom(struct, 2, 0),
    attrs,
  );
  return { struct, bondId };
}

// A benzene ring of bonds of the given kind. Returns its first bond.
function inRing(attrs: Partial<Bond>) {
  const struct = new Struct();
  const atoms = Array.from({ length: 6 }, (_, index) => {
    const angle = (Math.PI / 3) * index;
    return addAtom(struct, Math.cos(angle), Math.sin(angle));
  });
  const bondIds = atoms.map((atom, index) =>
    addBond(struct, atom, atoms[(index + 1) % atoms.length], attrs),
  );
  return { struct, bondId: bondIds[0] };
}

function pathData(path: DrawnPath): string[] {
  if (path.items) return path.items.flatMap(pathData);
  return [path.node?.getAttribute('d') ?? ''];
}

function segmentOf({ struct, bondId }: { struct: Struct; bondId: number }) {
  const restruct = render(struct);
  const reBond = restruct.bonds.get(bondId);
  if (!reBond) throw new Error(`no bond ${bondId}`);
  const segment = reBond.getCrossingSegment(restruct);
  if (!segment) throw new Error(`bond ${bondId} has no crossing segment`);

  // The largest distance from the centreline to a point of the drawn path.
  const axis = segment.end.sub(segment.begin).normalized();
  let drawnOffset = 0;
  pathData(reBond.path).forEach((d) => {
    for (const [, x, y] of d.matchAll(/[ML]\s*(-?[\d.]+)[,\s]+(-?[\d.]+)/g)) {
      const point = new Vec2(Number(x), Number(y));
      drawnOffset = Math.max(
        drawnOffset,
        Math.abs(Vec2.cross(point.sub(segment.begin), axis)),
      );
    }
  });
  const outerEdge = drawnOffset + restruct.render.options.lineWidth / 2;
  return { segment, outerEdge };
}

const { TYPE, STEREO } = Bond.PATTERN;
const BOLD = BondDisplay.BOLD;

describe('bond crossing segment', () => {
  beforeEach(mockSvgGeometry);

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it.each<[string, Partial<Bond>, boolean]>([
    ['single', {}, true],
    ['wedge', { stereo: STEREO.UP }, false],
    ['bold single', { display: BOLD }, false],
    ['double', { type: TYPE.DOUBLE }, true],
    ['crossed double', { type: TYPE.DOUBLE, stereo: STEREO.CIS_TRANS }, true],
    ['bold double', { type: TYPE.DOUBLE, display: BOLD }, false],
    ['triple', { type: TYPE.TRIPLE }, true],
    ['aromatic', { type: TYPE.AROMATIC }, true],
    ['bold aromatic', { type: TYPE.AROMATIC, display: BOLD }, false],
    ['single or double', { type: TYPE.SINGLE_OR_DOUBLE }, false],
    ['single or aromatic', { type: TYPE.SINGLE_OR_AROMATIC }, false],
    ['double or aromatic', { type: TYPE.DOUBLE_OR_AROMATIC }, false],
    ['any', { type: TYPE.ANY }, true],
    ['hydrogen', { type: TYPE.HYDROGEN }, false],
    ['dative', { type: TYPE.DATIVE }, false],
  ])(
    'gives a %s bond in a chain its drawn half width and cut flag',
    (_, attrs, cut) => {
      const { segment, outerEdge } = segmentOf(inChain(attrs));
      expect(segment.halfWidth).toBeCloseTo(outerEdge, 2);
      expect(segment.cut).toBe(cut);
    },
  );

  it('reaches the thin line of a bold double bond with no neighbours', () => {
    const { segment, outerEdge } = segmentOf(
      alone({ type: TYPE.DOUBLE, display: BOLD }),
    );
    expect(segment.halfWidth).toBeCloseTo(outerEdge, 2);
    expect(segment.cut).toBe(false);
  });

  it.each<[string, Partial<Bond>, boolean]>([
    ['aromatic', { type: TYPE.AROMATIC }, true],
    ['bold aromatic', { type: TYPE.AROMATIC, display: BOLD }, false],
  ])(
    'gives a %s ring bond its drawn half width and cut flag',
    (_, attrs, cut) => {
      const { segment, outerEdge } = segmentOf(inRing(attrs));
      expect(segment.halfWidth).toBeCloseTo(outerEdge, 2);
      expect(segment.cut).toBe(cut);
    },
  );
});
