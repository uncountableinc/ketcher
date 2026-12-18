import { Action } from 'application/editor/actions/action';
import { BaseOperation } from 'application/editor/operations/BaseOperation';
import { AtomAttr } from 'application/editor/operations/atom/AtomAttr';
import { AtomMove } from 'application/editor/operations/atom/AtomMove';
import { BondAttr } from 'application/editor/operations/bond/BondAttr';
import { BondMove } from 'application/editor/operations/bond/BondMove';
import { RGroupAttr } from 'application/editor/operations/rgroup/RGroupAttr';
import { TextMove } from 'application/editor/operations/Text/TextMove';
import { Vec2 } from 'domain/entities';
import type { ReStruct } from 'application/render';

// Minimal ReStruct stub – the isDummy() overrides only read from
// `restruct.molecule.{atoms,bonds,rgroups}`.
const makeRestruct = (molecule: Record<string, unknown> = {}): ReStruct =>
  ({
    molecule: {
      atoms: new Map(),
      bonds: new Map(),
      rgroups: new Map(),
      ...molecule,
    },
  }) as unknown as ReStruct;

const makeInvalidationRestruct = (): ReStruct => {
  const atom = { a: { neighbors: [], fragment: 1 } };
  const bond = { b: { begin: 1, end: 1 } };
  return {
    molecule: {
      atoms: new Map([[1, { isPreview: false }]]),
      bonds: new Map([[1, { isPreview: false }]]),
      halfBonds: new Map(),
    },
    atoms: new Map([[1, atom]]),
    bonds: new Map([[1, bond]]),
    attachmentGroups: new Map(),
    render: { options: {} },
    getBondEndpoint: () => atom,
    markAtom: jest.fn(),
    markBond: jest.fn(),
    loopRemove: jest.fn(),
  } as unknown as ReStruct;
};

describe('BaseOperation.isDummy()', () => {
  it('returns false by default (operation is treated as a real change)', () => {
    const operation = new BaseOperation('Add atom' as never);
    expect(operation.isDummy(makeRestruct())).toBe(false);
  });
});

describe('attribute operations isDummy()', () => {
  it('AtomAttr is dummy when the attribute already equals the new value', () => {
    const restruct = makeRestruct({ atoms: new Map([[1, { label: 'C' }]]) });
    expect(new AtomAttr(1, 'label', 'C').isDummy(restruct)).toBe(true);
    expect(new AtomAttr(1, 'label', 'O').isDummy(restruct)).toBe(false);
  });

  // Fork behaviour, operation-null-guards: upstream expects false here, which
  // makes the action keep an operation whose execute() then dereferences the
  // missing atom. AtomAttr.execute guards that lookup in this fork and isDummy
  // reports true, so the action drops the operation and the undo stack stays
  // clean. See __tests__/unc-regression/operation-null-guards.test.ts.
  it('AtomAttr does not throw and is dummy when the atom is gone', () => {
    const restruct = makeRestruct({ atoms: new Map() });
    expect(() => new AtomAttr(1, 'label', 'C').isDummy(restruct)).not.toThrow();
    expect(new AtomAttr(1, 'label', 'C').isDummy(restruct)).toBe(true);
  });

  it('BondAttr is dummy only when the attribute already matches', () => {
    const restruct = makeRestruct({ bonds: new Map([[1, { type: 1 }]]) });
    expect(new BondAttr(1, 'type', 1).isDummy(restruct)).toBe(true);
    expect(new BondAttr(1, 'type', 2).isDummy(restruct)).toBe(false);
  });

  it('BondAttr does not throw and is not dummy when the bond is gone', () => {
    const restruct = makeRestruct({ bonds: new Map() });
    expect(() => new BondAttr(1, 'type', 1).isDummy(restruct)).not.toThrow();
    expect(new BondAttr(1, 'type', 1).isDummy(restruct)).toBe(false);
  });

  it('does not invalidate an atom when the attribute already has the value', () => {
    const restruct = makeInvalidationRestruct();

    new AtomAttr(1, 'isPreview', false).execute(restruct);

    expect(restruct.markAtom).not.toHaveBeenCalled();
  });

  it('does not invalidate a bond when the attribute already has the value', () => {
    const restruct = makeInvalidationRestruct();

    new BondAttr(1, 'isPreview', false).execute(restruct);

    expect(restruct.markAtom).not.toHaveBeenCalled();
    expect(restruct.markBond).not.toHaveBeenCalled();
  });

  it('BondAttr execute does not throw when the bond is gone', () => {
    const restruct = makeRestruct({ bonds: new Map() });
    const operation = new BondAttr(1, 'type', 1, false);

    expect(() => operation.execute(restruct)).not.toThrow();
    expect(operation.data2).toBeNull();
  });

  it('RGroupAttr does not throw and is not dummy when the r-group is gone', () => {
    const restruct = makeRestruct({ rgroups: new Map() });
    expect(() =>
      new RGroupAttr(1, 'range', '>0').isDummy(restruct),
    ).not.toThrow();
    expect(new RGroupAttr(1, 'range', '>0').isDummy(restruct)).toBe(false);
  });
});

describe('move operations isDummy()', () => {
  it('is dummy for a zero displacement and real otherwise', () => {
    expect(new AtomMove(1, new Vec2(0, 0)).isDummy()).toBe(true);
    expect(new AtomMove(1, new Vec2(1, 0)).isDummy()).toBe(false);

    expect(new BondMove(1, new Vec2(0, 0)).isDummy()).toBe(true);
    expect(new BondMove(1, new Vec2(0, 2)).isDummy()).toBe(false);

    expect(new TextMove(1, new Vec2(0, 0)).isDummy()).toBe(true);
    expect(new TextMove(1, new Vec2(3, 4)).isDummy()).toBe(false);
  });
});

describe('Action.isDummy()', () => {
  const restruct = makeRestruct();

  it('an empty action is a dummy', () => {
    expect(new Action().isDummy()).toBe(true);
    expect(new Action().isDummy(restruct)).toBe(true);
  });

  it('with a restruct, is dummy only when every operation is a no-op', () => {
    const allDummy = new Action([
      new AtomMove(1, new Vec2(0, 0)),
      new BondMove(2, new Vec2(0, 0)),
    ]);
    expect(allDummy.isDummy(restruct)).toBe(true);

    const oneReal = new Action([
      new AtomMove(1, new Vec2(0, 0)),
      new AtomMove(2, new Vec2(5, 0)),
    ]);
    expect(oneReal.isDummy(restruct)).toBe(false);
  });

  it('an operation without an isDummy() override keeps the action non-dummy', () => {
    const action = new Action([
      new AtomMove(1, new Vec2(0, 0)),
      new BaseOperation('Add atom' as never),
    ]);
    expect(action.isDummy(restruct)).toBe(false);
  });

  it('without a restruct, any operation makes the action non-dummy', () => {
    const action = new Action([new AtomMove(1, new Vec2(0, 0))]);
    expect(action.isDummy()).toBe(false);
  });
});
