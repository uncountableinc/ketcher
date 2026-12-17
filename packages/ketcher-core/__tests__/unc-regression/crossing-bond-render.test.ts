import { ReStruct, Render } from 'application/render';
import { BondDelete } from 'application/editor/operations/bond/BondDelete';
import type { RenderOptions } from 'application/render/render.types';
import {
  AttachmentGroup,
  Atom,
  Bond,
  BondCrossing,
  Struct,
  Vec2,
} from 'domain/entities';
import ReBond from 'application/render/restruct/rebond';

/*
 * The editor draws the back bond of each crossing in pieces, with the gap the
 * crossing rule finds (crossing-bond-rule.test.ts), so it matches the Indigo
 * thumbnails and exports.
 */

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
  // An empty box, so no atom label clips a bond end in these tests.
  globalThis.SVGElement.prototype.getBBox = () =>
    ({ x: 0, y: 0, width: 0, height: 0 }) as DOMRect;
}

function addAtom(struct: Struct, x: number, y: number, label = 'C') {
  return struct.atoms.add(new Atom({ label, pp: new Vec2(x, y) }));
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

// The number of separate pieces each line of the bond is drawn in.
function pieces(struct: Struct, bondId: number): number {
  const bond = struct.bonds.get(bondId);
  if (!bond) throw new Error(`no bond ${bondId}`);
  return Array.from(
    document.querySelectorAll(
      `path[data-testid="bond"][data-fromatomid="${bond.begin}"][data-toatomid="${bond.end}"]`,
    ),
  ).reduce(
    (count, path) => count + (path.getAttribute('d')?.match(/M/g)?.length ?? 0),
    0,
  );
}

// A horizontal bond from (0, 0) to (2, 0) and a vertical bond from (1, -1)
// to (1, 1), in two molecules. The horizontal bond comes first in KET order.
function cross(horizontal: Partial<Bond> = {}, vertical: Partial<Bond> = {}) {
  const struct = new Struct();
  const h = addBond(struct, addAtom(struct, 0, 0), addAtom(struct, 2, 0), {
    ...horizontal,
  });
  const v = addBond(struct, addAtom(struct, 1, -1), addAtom(struct, 1, 1), {
    ...vertical,
  });
  return { struct, h, v };
}

describe('crossing bond rendering', () => {
  beforeEach(mockSvgGeometry);

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('cuts the earlier bond in KET order and keeps the later bond whole', () => {
    const { struct, h, v } = cross();
    render(struct);

    expect(pieces(struct, h)).toBe(2);
    expect(pieces(struct, v)).toBe(1);
  });

  it('puts a Front bond in front of a later bond', () => {
    const { struct, h, v } = cross({ crossing: BondCrossing.FRONT });
    render(struct);

    expect(pieces(struct, h)).toBe(1);
    expect(pieces(struct, v)).toBe(2);
  });

  it('puts a Back bond behind an earlier bond', () => {
    const { struct, h, v } = cross({}, { crossing: BondCrossing.BACK });
    render(struct);

    expect(pieces(struct, h)).toBe(1);
    expect(pieces(struct, v)).toBe(2);
  });

  it('cuts both lines of a double back bond', () => {
    const { struct, h } = cross({ type: Bond.PATTERN.TYPE.DOUBLE });
    render(struct);

    expect(pieces(struct, h)).toBe(4);
  });

  it('keeps a short piece of a double back bond between two front bonds', () => {
    // The two front bonds leave a piece of each line that is longer than the
    // line width but shorter than the double bond is wide.
    const struct = new Struct();
    const h = addBond(struct, addAtom(struct, 0, 0), addAtom(struct, 2, 0), {
      type: Bond.PATTERN.TYPE.DOUBLE,
    });
    [0.8, 1.425].forEach((x) =>
      addBond(struct, addAtom(struct, x, -1), addAtom(struct, x, 1)),
    );
    render(struct);

    expect(pieces(struct, h)).toBe(6);
  });

  it('cuts every line of a triple back bond', () => {
    const { struct, h } = cross({ type: Bond.PATTERN.TYPE.TRIPLE });
    render(struct);

    expect(pieces(struct, h)).toBe(6);
  });

  it('keeps a wedge back bond whole', () => {
    const { struct, h, v } = cross({ stereo: Bond.PATTERN.STEREO.UP });
    render(struct);

    expect(pieces(struct, h)).toBe(1);
    expect(pieces(struct, v)).toBe(1);
  });

  it('cuts one gap for each crossing bond', () => {
    const struct = new Struct();
    const h = addBond(struct, addAtom(struct, 0, 0), addAtom(struct, 4, 0));
    addBond(struct, addAtom(struct, 1, -1), addAtom(struct, 1, 1));
    addBond(struct, addAtom(struct, 3, -1), addAtom(struct, 3, 1));
    render(struct);

    expect(pieces(struct, h)).toBe(3);
  });

  it('leaves bonds that share an atom whole', () => {
    const struct = new Struct();
    const centre = addAtom(struct, 0, 0);
    const a = addBond(struct, centre, addAtom(struct, 1, 0));
    const b = addBond(struct, centre, addAtom(struct, 0, 1));
    render(struct);

    expect(pieces(struct, a)).toBe(1);
    expect(pieces(struct, b)).toBe(1);
  });

  it('puts a ring bond in front of the later haptic line when the ring is above the metal', () => {
    const struct = new Struct();
    const ring = [
      [0, 0],
      [2, 0],
      [2, 2],
      [0, 2],
    ].map(([x, y]) => addAtom(struct, x, y));
    const ringBonds = ring.map((atom, index) =>
      addBond(struct, atom, ring[(index + 1) % ring.length]),
    );
    const group = struct.addAttachmentGroup(
      new AttachmentGroup({ atomIds: ring }),
    );
    // Page y grows downwards, so the metal is below the ring. Its line to the
    // group centre crosses the lower ring bond.
    const metal = addAtom(struct, 1, 4, 'Fe');
    const haptic = addBond(struct, metal, group, {
      type: Bond.PATTERN.TYPE.HAPTIC,
    });
    render(struct);

    expect(pieces(struct, ringBonds[2])).toBe(1);
    expect(pieces(struct, haptic)).toBe(2);
  });

  it('puts the haptic line in front when the ring is below the metal', () => {
    const struct = new Struct();
    const ring = [
      [0, 0],
      [2, 0],
      [2, 2],
      [0, 2],
    ].map(([x, y]) => addAtom(struct, x, y));
    const ringBonds = ring.map((atom, index) =>
      addBond(struct, atom, ring[(index + 1) % ring.length]),
    );
    const group = struct.addAttachmentGroup(
      new AttachmentGroup({ atomIds: ring }),
    );
    const metal = addAtom(struct, 1, -2, 'Fe');
    const haptic = addBond(struct, metal, group, {
      type: Bond.PATTERN.TYPE.HAPTIC,
    });
    render(struct);

    expect(pieces(struct, ringBonds[0])).toBe(2);
    expect(pieces(struct, haptic)).toBe(1);
  });

  it('redraws a bond that did not move when the bond in front moves away', () => {
    const { struct, h, v } = cross();
    const restruct = render(struct);
    expect(pieces(struct, h)).toBe(2);

    const vertical = struct.bonds.get(v);
    if (!vertical) throw new Error('no vertical bond');
    [vertical.begin, vertical.end].forEach((atomId) => {
      const atom = struct.atoms.get(atomId);
      if (!atom) throw new Error('no atom');
      atom.pp = atom.pp.add(new Vec2(5, 0));
      restruct.markAtom(atomId, 1);
    });
    restruct.markBond(v, 1);
    restruct.update(false);

    expect(pieces(struct, h)).toBe(1);
    expect(pieces(struct, v)).toBe(1);
  });

  it('keeps the drawn back bond when a drag step elsewhere changes B a little', () => {
    const { struct, h } = cross();
    const far = addBond(struct, addAtom(struct, 10, 0), addAtom(struct, 11, 0));
    const restruct = render(struct);
    const bond = struct.bonds.get(h);
    if (!bond) throw new Error('no horizontal bond');
    const drawn = document.querySelector<SVGPathElement>(
      `path[data-testid="bond"][data-fromatomid="${bond.begin}"][data-toatomid="${bond.end}"]`,
    );
    if (!drawn) throw new Error('no drawn horizontal bond');
    expect(pieces(struct, h)).toBe(2);

    const farBond = struct.bonds.get(far);
    const farEnd = farBond && struct.atoms.get(farBond.end);
    if (!farBond || !farEnd) throw new Error('no far bond');
    farEnd.pp = farEnd.pp.add(new Vec2(0.01, 0));
    restruct.markAtom(farBond.end, 1);
    restruct.markBond(far, 1);
    restruct.update(false);

    expect(document.body.contains(drawn)).toBe(true);
    expect(pieces(struct, h)).toBe(2);
  });

  it('orders the crossing bonds again when an undo moves a bond to the end of the bond order', () => {
    const struct = new Struct();
    const left = addAtom(struct, 0, 0);
    const right = addAtom(struct, 2, 0);
    const top = addAtom(struct, 1, -1);
    const bottom = addAtom(struct, 1, 1);
    const corner = addAtom(struct, 3, 1.5);
    const h = addBond(struct, left, right);
    const v = addBond(struct, top, bottom);
    addBond(struct, right, corner);
    addBond(struct, corner, bottom);
    const restruct = render(struct);
    expect(pieces(struct, h)).toBe(2);
    expect(pieces(struct, v)).toBe(1);

    const horizontal = struct.bonds.get(h);
    if (!horizontal) throw new Error('no horizontal bond');
    struct.bonds.delete(h);
    struct.bonds.set(h, horizontal);
    restruct.markBond(h, 1);
    restruct.update(false);

    expect(pieces(struct, h)).toBe(1);
    expect(pieces(struct, v)).toBe(2);
  });

  it('updates bond geometry once before drawing crossing gaps', () => {
    const updateGeometry = jest.spyOn(ReBond.prototype, 'updateGeometry');
    const { struct } = cross();

    render(struct);

    expect(updateGeometry).toHaveBeenCalledTimes(2);
    updateGeometry.mockRestore();
  });

  it('removes a gap when the bond in front is deleted', () => {
    const { struct, h, v } = cross();
    const restruct = render(struct);
    expect(pieces(struct, h)).toBe(2);

    new BondDelete(v).perform(restruct);
    restruct.update(false);

    expect(pieces(struct, h)).toBe(1);
  });

  it('redraws only bonds affected by a crossing move', () => {
    const { struct, h, v } = cross();
    const unrelatedBegin = addAtom(struct, 10, 0);
    const unrelatedEnd = addAtom(struct, 12, 0);
    const unrelated = addBond(struct, unrelatedBegin, unrelatedEnd);
    const show = jest.spyOn(ReBond.prototype, 'show');
    const restruct = render(struct);
    show.mockClear();

    const vertical = struct.bonds.get(v);
    if (!vertical) throw new Error('no vertical bond');
    [vertical.begin, vertical.end].forEach((atomId) => {
      const atom = struct.atoms.get(atomId);
      if (!atom) throw new Error('no atom');
      atom.pp = atom.pp.add(new Vec2(5, 0));
      restruct.markAtom(atomId, 1);
    });
    restruct.markBond(v, 1);
    restruct.update(false);

    expect(show).toHaveBeenCalledTimes(2);
    const shownBondIds = show.mock.calls.map((call) => call[1]);
    expect(shownBondIds).toEqual(expect.arrayContaining([h, v]));
    expect(shownBondIds).not.toContain(unrelated);
    show.mockRestore();
  });
});
