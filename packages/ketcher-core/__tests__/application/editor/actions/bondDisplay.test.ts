import { fromAtomMerge } from 'application/editor/actions/atomMerge';
import {
  bondChangingAction,
  fromBondFlipping,
  fromBondsAttrs,
} from 'application/editor/actions/bond';
import { fromPaste } from 'application/editor/actions/paste';
import { BondAdd } from 'application/editor/operations/bond/BondAdd';
import { BondAttr } from 'application/editor/operations/bond/BondAttr';
import { BondDelete } from 'application/editor/operations/bond/BondDelete';
import { Render, ReStruct } from 'application/render';
import type { RenderOptions } from 'application/render/render.types';
import {
  Atom,
  Bond,
  BondDisplay,
  Fragment,
  Struct,
  Vec2,
} from 'domain/entities';
import { KetSerializer } from 'domain/serializers';

function createReStruct(struct: Struct) {
  struct.initHalfBonds();
  struct.initNeighbors();
  const render = new Render(
    document as unknown as HTMLElement,
    { scale: 40, width: 100, height: 100 } as unknown as RenderOptions,
  );
  return new ReStruct(struct, render);
}

function addAtom(struct: Struct, x: number, y: number, fragment?: number) {
  return struct.atoms.add(
    new Atom({ label: 'C', pp: new Vec2(x, y), fragment }),
  );
}

function addBoldBond(struct: Struct, begin: number, end: number) {
  return struct.bonds.add(
    new Bond({
      begin,
      end,
      type: Bond.PATTERN.TYPE.SINGLE,
      display: BondDisplay.BOLD,
    }),
  );
}

describe('bond display lifecycle', () => {
  it('preserves aromatic type when a stereo bond tool is applied', () => {
    const struct = new Struct();
    const begin = addAtom(struct, 0, 0);
    const end = addAtom(struct, 1, 0);
    const bondId = struct.bonds.add(
      new Bond({
        begin,
        end,
        type: Bond.PATTERN.TYPE.AROMATIC,
      }),
    );
    const restruct = createReStruct(struct);

    bondChangingAction(restruct, bondId, struct.bonds.get(bondId) as Bond, {
      type: Bond.PATTERN.TYPE.SINGLE,
      stereo: Bond.PATTERN.STEREO.UP,
    });

    expect(struct.bonds.get(bondId)).toMatchObject({
      type: Bond.PATTERN.TYPE.AROMATIC,
      stereo: Bond.PATTERN.STEREO.UP,
    });
  });

  it('preserves display through add, clear and delete undo', () => {
    const struct = new Struct();
    const begin = addAtom(struct, 0, 0);
    const end = addAtom(struct, 1, 0);
    const restruct = createReStruct(struct);
    new BondAdd(begin, end, {
      type: Bond.PATTERN.TYPE.SINGLE,
      display: BondDisplay.BOLD,
    }).perform(restruct);
    const bondId = [...struct.bonds.keys()][0] as number;

    expect(struct.bonds.get(bondId)?.display).toBe(BondDisplay.BOLD);

    const clearInverse = new BondAttr(bondId, 'display', undefined).perform(
      restruct,
    );
    expect(struct.bonds.get(bondId)?.display).toBeUndefined();
    clearInverse.perform(restruct);
    expect(struct.bonds.get(bondId)?.display).toBe(BondDisplay.BOLD);

    const deleteInverse = new BondDelete(bondId).perform(restruct);
    expect(struct.bonds.has(bondId)).toBe(false);
    deleteInverse.perform(restruct);
    expect(struct.bonds.get(bondId)?.display).toBe(BondDisplay.BOLD);
  });

  it('preserves display through bond flipping', () => {
    const struct = new Struct();
    const begin = addAtom(struct, 0, 0);
    const end = addAtom(struct, 1, 0);
    const bondId = addBoldBond(struct, begin, end);
    const restruct = createReStruct(struct);

    fromBondFlipping(restruct, bondId);

    expect(
      [...struct.bonds.values()].find(
        (bond) => bond.begin === end && bond.end === begin,
      )?.display,
    ).toBe(BondDisplay.BOLD);
  });

  it('preserves display through paste', () => {
    const pastedStruct = new Struct();
    const pastedBegin = addAtom(pastedStruct, 0, 0, 0);
    const pastedEnd = addAtom(pastedStruct, 1, 0, 0);
    pastedStruct.frags.add(new Fragment());
    addBoldBond(pastedStruct, pastedBegin, pastedEnd);
    const target = new Struct();
    const restruct = createReStruct(target);

    fromPaste(restruct, pastedStruct, new Vec2(0, 0));

    expect([...target.bonds.values()][0].display).toBe(BondDisplay.BOLD);
  });

  it('preserves display when atom merge moves a bond to the destination atom', () => {
    const struct = new Struct();
    const source = addAtom(struct, 0, 0);
    const neighbor = addAtom(struct, 1, 0);
    const destination = addAtom(struct, 0, 0);
    addBoldBond(struct, source, neighbor);
    const restruct = createReStruct(struct);

    fromAtomMerge(restruct, source, destination);

    expect(
      [...struct.bonds.values()].find(
        (bond) => bond.begin === destination || bond.end === destination,
      )?.display,
    ).toBe(BondDisplay.BOLD);
  });
});

describe('bond display on atom merge bond replacement', () => {
  function createReplacedBoldBondReStruct(replacingBondStereo: number) {
    const struct = new Struct();
    const source = addAtom(struct, 0, 0);
    const neighbor = addAtom(struct, 1, 0);
    const destination = addAtom(struct, 0, 0);
    struct.bonds.add(
      new Bond({
        begin: source,
        end: neighbor,
        type: Bond.PATTERN.TYPE.SINGLE,
        stereo: replacingBondStereo,
      }),
    );
    const boldBondId = addBoldBond(struct, destination, neighbor);
    const restruct = createReStruct(struct);
    return { struct, restruct, source, destination, boldBondId };
  }

  it('clears display when a wedge bond replaces a bold bond and restores it on undo', () => {
    const { struct, restruct, source, destination, boldBondId } =
      createReplacedBoldBondReStruct(Bond.PATTERN.STEREO.UP);

    const inverse = fromAtomMerge(restruct, source, destination);

    expect(struct.bonds.get(boldBondId)?.stereo).toBe(Bond.PATTERN.STEREO.UP);
    expect(struct.bonds.get(boldBondId)?.display).toBeUndefined();
    expect(() => new KetSerializer().serialize(struct)).not.toThrow();

    inverse.perform(restruct);

    expect(struct.bonds.get(boldBondId)?.stereo).toBe(Bond.PATTERN.STEREO.NONE);
    expect(struct.bonds.get(boldBondId)?.display).toBe(BondDisplay.BOLD);
  });

  it('keeps display when a plain bond replaces a bold bond', () => {
    const { struct, restruct, source, destination, boldBondId } =
      createReplacedBoldBondReStruct(Bond.PATTERN.STEREO.NONE);

    fromAtomMerge(restruct, source, destination);

    expect(struct.bonds.get(boldBondId)?.display).toBe(BondDisplay.BOLD);
    expect(() => new KetSerializer().serialize(struct)).not.toThrow();
  });
});

describe('bond display attribute edits', () => {
  function createBoldBondReStruct() {
    const struct = new Struct();
    const begin = addAtom(struct, 0, 0);
    const end = addAtom(struct, 1, 0);
    const bondId = addBoldBond(struct, begin, end);
    const restruct = createReStruct(struct);
    return { struct, restruct, bondId };
  }

  it('clears display when a bold bond gets a wedge and restores it on undo', () => {
    const { struct, restruct, bondId } = createBoldBondReStruct();

    const inverse = fromBondsAttrs(restruct, bondId, {
      stereo: Bond.PATTERN.STEREO.UP,
    });

    expect(struct.bonds.get(bondId)?.display).toBeUndefined();
    expect(() => new KetSerializer().serialize(struct)).not.toThrow();

    inverse.perform(restruct);

    expect(struct.bonds.get(bondId)?.stereo).toBe(Bond.PATTERN.STEREO.NONE);
    expect(struct.bonds.get(bondId)?.display).toBe(BondDisplay.BOLD);
  });

  it('clears display when a bold bond gets a query type', () => {
    const { struct, restruct, bondId } = createBoldBondReStruct();

    fromBondsAttrs(restruct, bondId, { type: Bond.PATTERN.TYPE.ANY });

    expect(struct.bonds.get(bondId)?.display).toBeUndefined();
    expect(() => new KetSerializer().serialize(struct)).not.toThrow();
  });

  it('keeps display when a bold bond becomes a double bond', () => {
    const { struct, restruct, bondId } = createBoldBondReStruct();

    fromBondsAttrs(restruct, bondId, { type: Bond.PATTERN.TYPE.DOUBLE });

    expect(struct.bonds.get(bondId)?.type).toBe(Bond.PATTERN.TYPE.DOUBLE);
    expect(struct.bonds.get(bondId)?.display).toBe(BondDisplay.BOLD);
  });
});
