import { fromMultipleMove } from 'application/editor/actions/fragment';
import { BondDelete } from 'application/editor/operations/bond/BondDelete';
import type { ReStruct } from 'application/render';
import ReBond from 'application/render/restruct/rebond';
import {
  AttachmentGroup,
  Bond,
  BondCrossing,
  Struct,
  Vec2,
} from 'domain/entities';
import {
  addAtom,
  addBond,
  mockSvgGeometry,
  renderStruct,
} from './renderFixtures';

/*
 * The editor draws the back bond of each crossing in pieces, with the gap the
 * crossing rule finds (crossing-bond-rule.test.ts), so it matches the Indigo
 * thumbnails and exports.
 */

// The number of separate pieces each line of the bond is drawn in.
function pieces(struct: Struct, bondId: number): number {
  const bond = struct.bonds.get(bondId);
  if (!bond) throw new Error(`no bond ${bondId}`);
  return bondPaths(struct, bondId).reduce(
    (count, path) => count + (path.getAttribute('d')?.match(/M/g)?.length ?? 0),
    0,
  );
}

function bondPaths(struct: Struct, bondId: number): SVGPathElement[] {
  const bond = struct.bonds.get(bondId);
  if (!bond) throw new Error(`no bond ${bondId}`);
  return Array.from(
    document.querySelectorAll<SVGPathElement>(
      `path[data-testid="bond"][data-fromatomid="${bond.begin}"][data-toatomid="${bond.end}"]`,
    ),
  );
}

function bondLineLengths(struct: Struct, bondId: number): number[] {
  return bondPaths(struct, bondId).flatMap((path) => {
    const coordinates =
      path
        .getAttribute('d')
        ?.match(/-?\d+(?:\.\d+)?/g)
        ?.map(Number) ?? [];
    const lengths: number[] = [];
    for (let index = 0; index + 3 < coordinates.length; index += 4) {
      lengths.push(
        Math.hypot(
          coordinates[index + 2] - coordinates[index],
          coordinates[index + 3] - coordinates[index + 1],
        ),
      );
    }
    return lengths;
  });
}

function expectShortEndpointPiece(
  restruct: ReStruct,
  struct: Struct,
  bondId: number,
) {
  const reBond = restruct.bonds.get(bondId);
  if (!reBond) throw new Error(`no rendered bond ${bondId}`);
  const segment = reBond.getCrossingSegment(restruct);
  const cut = reBond.crossingCut;
  if (!segment || !cut) throw new Error(`no crossing cut for bond ${bondId}`);

  const shortPiece = bondLineLengths(struct, bondId).find(
    (length) =>
      length > restruct.render.options.lineWidth &&
      length < 2 * segment.halfWidth,
  );
  expect(shortPiece).toBeDefined();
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

// Drags the molecule of a bond by d, as the select tool does: the move
// translates the drawn bond instead of redrawing it.
function dragMolecule(
  restruct: ReStruct,
  struct: Struct,
  bondId: number,
  d: Vec2,
) {
  const bond = struct.bonds.get(bondId);
  if (!bond) throw new Error(`no bond ${bondId}`);
  // fromMultipleMove performs the move and returns its undo.
  const undo = fromMultipleMove(restruct, { atoms: [bond.begin, bond.end] }, d);
  restruct.update(false);
  return undo;
}

// The x coordinate where the first drawn line of the bond starts.
function drawnStartX(struct: Struct, bondId: number): number {
  const d = bondPaths(struct, bondId)[0]?.getAttribute('d') ?? '';
  return Number(d.match(/M\s*(-?[\d.]+)/)?.[1]);
}

describe('crossing bond rendering', () => {
  beforeEach(mockSvgGeometry);

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('cuts the earlier bond in KET order and keeps the later bond whole', () => {
    const { struct, h, v } = cross();
    renderStruct(struct);

    expect(pieces(struct, h)).toBe(2);
    expect(pieces(struct, v)).toBe(1);
  });

  it('puts a Front bond in front of a later bond', () => {
    const { struct, h, v } = cross({ crossing: BondCrossing.FRONT });
    renderStruct(struct);

    expect(pieces(struct, h)).toBe(1);
    expect(pieces(struct, v)).toBe(2);
  });

  it.each([
    ['double', Bond.PATTERN.TYPE.DOUBLE, 4],
    ['triple', Bond.PATTERN.TYPE.TRIPLE, 6],
  ])('cuts every line of a %s back bond', (_, type, linePieces) => {
    const { struct, h } = cross({ type });
    renderStruct(struct);

    expect(pieces(struct, h)).toBe(linePieces);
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
    renderStruct(struct);

    expect(pieces(struct, h)).toBe(6);
  });

  it('keeps a short endpoint piece of a shifted double back bond', () => {
    const struct = new Struct();
    const endpoint = addAtom(struct, 0, 0);
    const h = addBond(struct, endpoint, addAtom(struct, 2, 0), {
      type: Bond.PATTERN.TYPE.DOUBLE,
    });
    addBond(struct, endpoint, addAtom(struct, 1, 1));
    addBond(struct, addAtom(struct, 0.52, -1), addAtom(struct, 0.52, 1));
    const restruct = renderStruct(struct);

    expectShortEndpointPiece(restruct, struct, h);
  });

  it('keeps a wedge back bond whole', () => {
    const { struct, h, v } = cross({ stereo: Bond.PATTERN.STEREO.UP });
    renderStruct(struct);

    expect(pieces(struct, h)).toBe(1);
    expect(pieces(struct, v)).toBe(1);
  });

  it('leaves bonds that share an atom whole', () => {
    const struct = new Struct();
    const centre = addAtom(struct, 0, 0);
    const a = addBond(struct, centre, addAtom(struct, 1, 0));
    const b = addBond(struct, centre, addAtom(struct, 0, 1));
    renderStruct(struct);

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
    renderStruct(struct);

    expect(pieces(struct, ringBonds[2])).toBe(1);
    expect(pieces(struct, haptic)).toBe(2);
  });

  it('redraws a bond that did not move when the bond in front moves away', () => {
    const { struct, h, v } = cross();
    const restruct = renderStruct(struct);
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
    const restruct = renderStruct(struct);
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
    const restruct = renderStruct(struct);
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

    renderStruct(struct);

    expect(updateGeometry).toHaveBeenCalledTimes(2);
    updateGeometry.mockRestore();
  });

  it('removes a gap when the bond in front is deleted', () => {
    const { struct, h, v } = cross();
    const restruct = renderStruct(struct);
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
    const restruct = renderStruct(struct);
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

  it('removes the gap when the back bond is dragged away', () => {
    const { struct, h } = cross();
    const restruct = renderStruct(struct);
    const startX = drawnStartX(struct, h);
    expect(pieces(struct, h)).toBe(2);

    dragMolecule(restruct, struct, h, new Vec2(5, 0));

    expect(pieces(struct, h)).toBe(1);
    expect(drawnStartX(struct, h)).toBeGreaterThan(startX);
  });

  it('cuts a bond when another molecule is dragged across it', () => {
    const struct = new Struct();
    const h = addBond(struct, addAtom(struct, 0, 0), addAtom(struct, 2, 0));
    const v = addBond(struct, addAtom(struct, 4, -1), addAtom(struct, 4, 1));
    const restruct = renderStruct(struct);
    expect(pieces(struct, h)).toBe(1);

    const undo = dragMolecule(restruct, struct, v, new Vec2(-3, 0));
    expect(pieces(struct, h)).toBe(2);

    undo.perform(restruct);
    restruct.update(false);
    expect(pieces(struct, h)).toBe(1);
  });
});
