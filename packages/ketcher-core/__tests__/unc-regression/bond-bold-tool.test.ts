import { bondChangingAction } from 'application/editor/actions/bond';
import { Render, ReStruct } from 'application/render';
import type { RenderOptions } from 'application/render/render.types';
import {
  Atom,
  Bond,
  BondDisplay,
  type BondAttributes,
  Struct,
  Vec2,
} from 'domain/entities';

const boldToolProps: Partial<BondAttributes> = {
  type: Bond.PATTERN.TYPE.SINGLE,
  stereo: Bond.PATTERN.STEREO.NONE,
  display: BondDisplay.BOLD,
};

function createBond(attributes: Partial<BondAttributes>) {
  const struct = new Struct();
  const begin = struct.atoms.add(new Atom({ label: 'C', pp: new Vec2(0, 0) }));
  const end = struct.atoms.add(new Atom({ label: 'C', pp: new Vec2(1, 0) }));
  const bondId = struct.bonds.add(
    new Bond({ begin, end, type: Bond.PATTERN.TYPE.SINGLE, ...attributes }),
  );
  struct.initHalfBonds();
  struct.initNeighbors();
  const render = new Render(
    document as unknown as HTMLElement,
    { scale: 40, width: 100, height: 100 } as unknown as RenderOptions,
  );
  const restruct = new ReStruct(struct, render);
  return { struct, restruct, bondId };
}

function applyTool(
  restruct: ReStruct,
  bondId: number,
  props: Partial<BondAttributes>,
) {
  const bond = restruct.molecule.bonds.get(bondId) as Bond;
  return bondChangingAction(restruct, bondId, bond, { ...props });
}

describe('bond bold tool', () => {
  it('sets bold and keeps a double bond type', () => {
    const { struct, restruct, bondId } = createBond({
      type: Bond.PATTERN.TYPE.DOUBLE,
    });

    applyTool(restruct, bondId, boldToolProps);

    const bond = struct.bonds.get(bondId);
    expect(bond?.display).toBe(BondDisplay.BOLD);
    expect(bond?.type).toBe(Bond.PATTERN.TYPE.DOUBLE);
  });

  it('clears stereo when it sets bold', () => {
    const { struct, restruct, bondId } = createBond({
      stereo: Bond.PATTERN.STEREO.UP,
    });

    applyTool(restruct, bondId, boldToolProps);

    const bond = struct.bonds.get(bondId);
    expect(bond?.display).toBe(BondDisplay.BOLD);
    expect(bond?.stereo).toBe(Bond.PATTERN.STEREO.NONE);
  });

  it('changes an unsupported type to single when it sets bold', () => {
    const { struct, restruct, bondId } = createBond({
      type: Bond.PATTERN.TYPE.ANY,
    });

    applyTool(restruct, bondId, boldToolProps);

    const bond = struct.bonds.get(bondId);
    expect(bond?.display).toBe(BondDisplay.BOLD);
    expect(bond?.type).toBe(Bond.PATTERN.TYPE.SINGLE);
  });

  it('clears bold on a bold bond and keeps the type', () => {
    const { struct, restruct, bondId } = createBond({
      type: Bond.PATTERN.TYPE.AROMATIC,
      display: BondDisplay.BOLD,
    });

    applyTool(restruct, bondId, boldToolProps);

    const bond = struct.bonds.get(bondId);
    expect(bond?.display).toBeUndefined();
    expect(bond?.type).toBe(Bond.PATTERN.TYPE.AROMATIC);
  });

  it('clears bold when a stereo tool changes the bond', () => {
    const { struct, restruct, bondId } = createBond({
      display: BondDisplay.BOLD,
    });

    applyTool(restruct, bondId, {
      type: Bond.PATTERN.TYPE.SINGLE,
      stereo: Bond.PATTERN.STEREO.UP,
    });

    const bond = struct.bonds.get(bondId);
    expect(bond?.display).toBeUndefined();
    expect(bond?.stereo).toBe(Bond.PATTERN.STEREO.UP);
  });

  it('undoes and redoes a bold set', () => {
    const { struct, restruct, bondId } = createBond({
      stereo: Bond.PATTERN.STEREO.DOWN,
    });

    const setAction = applyTool(restruct, bondId, boldToolProps);
    const undoAction = setAction.perform(restruct);

    let bond = struct.bonds.get(bondId);
    expect(bond?.display).toBeUndefined();
    expect(bond?.stereo).toBe(Bond.PATTERN.STEREO.DOWN);

    undoAction.perform(restruct);

    bond = struct.bonds.get(bondId);
    expect(bond?.display).toBe(BondDisplay.BOLD);
    expect(bond?.stereo).toBe(Bond.PATTERN.STEREO.NONE);
  });
});
