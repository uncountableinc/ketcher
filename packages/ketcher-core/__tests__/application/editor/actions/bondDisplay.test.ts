import { fromAtomMerge } from 'application/editor/actions/atomMerge';
import { fromBondFlipping } from 'application/editor/actions/bond';
import { fromPaste } from 'application/editor/actions/paste';
import { Render } from 'application/render';
import type { RenderOptions } from 'application/render/render.types';
import { ReStruct } from 'application/render/restruct';
import { BondAdd, BondAttr, BondDelete } from 'application/editor/operations';
import { Atom, Bond, Fragment, Struct, Vec2 } from 'domain/entities';

function createReStruct(atomPositions: Vec2[]) {
  const struct = new Struct();
  const atomIds = atomPositions.map((pp) =>
    struct.atoms.add(new Atom({ label: 'C', pp, fragment: 0 })),
  );
  const render = new Render(
    document as unknown as HTMLElement,
    {
      microModeScale: 20,
      width: 100,
      height: 100,
    } as RenderOptions,
  );
  const restruct = new ReStruct(struct, render);
  restruct.assignConnectedComponents();
  return { restruct, atomIds };
}

function addBoldBond(restruct: ReStruct, begin: number, end: number): number {
  const operation = new BondAdd(
    begin,
    end,
    { type: Bond.PATTERN.TYPE.SINGLE, display: 'bold' },
    false,
  );
  operation.execute(restruct);
  if (operation.data.bid === null) {
    throw new Error('BondAdd did not create a bond');
  }
  return operation.data.bid;
}

describe('bond display lifecycle', () => {
  it('preserves display through BondAttr undo', () => {
    const { restruct, atomIds } = createReStruct([
      new Vec2(0, 0),
      new Vec2(1, 0),
    ]);
    const bondId = addBoldBond(restruct, atomIds[0], atomIds[1]);

    const restore = new BondAttr(bondId, 'display', undefined, false).perform(
      restruct,
    );
    expect(restruct.molecule.bonds.get(bondId)?.display).toBeUndefined();

    restore.perform(restruct);
    expect(restruct.molecule.bonds.get(bondId)?.display).toBe('bold');
  });

  it('preserves display through bond deletion undo', () => {
    const { restruct, atomIds } = createReStruct([
      new Vec2(0, 0),
      new Vec2(1, 0),
    ]);
    const bondId = addBoldBond(restruct, atomIds[0], atomIds[1]);

    const restore = new BondDelete(bondId).perform(restruct);
    expect(restruct.molecule.bonds.has(bondId)).toBe(false);

    restore.perform(restruct);
    expect(restruct.molecule.bonds.get(bondId)?.display).toBe('bold');
  });

  it('preserves display through paste', () => {
    const { restruct } = createReStruct([]);
    const pastedStruct = new Struct();
    const begin = pastedStruct.atoms.add(
      new Atom({ label: 'C', pp: new Vec2(0, 0), fragment: 0 }),
    );
    const end = pastedStruct.atoms.add(
      new Atom({ label: 'C', pp: new Vec2(1, 0), fragment: 0 }),
    );
    pastedStruct.frags.add(new Fragment());
    pastedStruct.bonds.add(
      new Bond({
        begin,
        end,
        type: Bond.PATTERN.TYPE.SINGLE,
        display: 'bold',
      }),
    );

    const [, pasteItems] = fromPaste(restruct, pastedStruct, new Vec2(2, 2));

    expect(restruct.molecule.bonds.get(pasteItems.bonds[0])?.display).toBe(
      'bold',
    );
  });

  it('preserves display through bond flipping', () => {
    const { restruct, atomIds } = createReStruct([
      new Vec2(0, 0),
      new Vec2(1, 0),
    ]);
    const bondId = addBoldBond(restruct, atomIds[0], atomIds[1]);

    fromBondFlipping(restruct, bondId);

    const flippedBond = [...restruct.molecule.bonds.values()].find(
      (bond) => bond.begin === atomIds[1] && bond.end === atomIds[0],
    );
    expect(flippedBond?.display).toBe('bold');
  });

  it('preserves display through atom merge', () => {
    const { restruct, atomIds } = createReStruct([
      new Vec2(0, 0),
      new Vec2(1, 0),
      new Vec2(2, 0),
    ]);
    addBoldBond(restruct, atomIds[0], atomIds[1]);

    fromAtomMerge(restruct, atomIds[0], atomIds[2]);

    const mergedBond = [...restruct.molecule.bonds.values()].find(
      (bond) =>
        new Set([bond.begin, bond.end]).has(atomIds[1]) &&
        new Set([bond.begin, bond.end]).has(atomIds[2]),
    );
    expect(mergedBond?.display).toBe('bold');
  });
});
