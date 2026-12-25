import {
  fromTemplateOnAtom,
  fromTemplateOnBondAction,
} from 'application/editor/actions/template';
import type { Action } from 'application/editor/actions';
import { Render, ReStruct } from 'application/render';
import { AttachmentGroup, Atom, Bond, Struct, Vec2 } from 'domain/entities';
import type { EditorTemplate } from 'application/editor/actions/template.types';
import { mockSvgGeometry } from '../../../unc-regression/svgGeometryMock';

beforeAll(mockSvgGeometry);

function createReStruct(struct: Struct) {
  struct.initHalfBonds();
  struct.initNeighbors();

  const render = new Render(document.body, {
    microModeScale: 40,
    width: 100,
    height: 100,
  });

  return new ReStruct(struct, render);
}

function addAtom(struct: Struct, label: string, x: number, y: number) {
  return struct.atoms.add(new Atom({ label, pp: new Vec2(x, y) }));
}

function createFerroceneTemplate(): EditorTemplate {
  const molecule = new Struct();
  function createRing(centerY: number) {
    return Array.from({ length: 5 }, (_, index) => {
      const angle = (index * 2 * Math.PI) / 5;
      return addAtom(molecule, 'C', Math.cos(angle), centerY + Math.sin(angle));
    });
  }
  const firstRing = createRing(0);
  const secondRing = createRing(2);
  const iron = addAtom(molecule, 'Fe', 0, 1);
  function addRingBonds(ring: number[]) {
    const firstRingBond = molecule.bonds.add(
      new Bond({
        begin: ring[0],
        end: ring[1],
        type: Bond.PATTERN.TYPE.AROMATIC,
      }),
    );
    for (let index = 1; index < ring.length; index++) {
      molecule.bonds.add(
        new Bond({
          begin: ring[index],
          end: ring[(index + 1) % ring.length],
          type: Bond.PATTERN.TYPE.AROMATIC,
        }),
      );
    }
    return firstRingBond;
  }
  const firstRingBond = addRingBonds(firstRing);
  addRingBonds(secondRing);
  const firstGroup = new AttachmentGroup({ atomIds: firstRing });
  firstGroup.recalculatePosition(molecule.atoms);
  const firstGroupId = molecule.addAttachmentGroup(firstGroup);
  const secondGroup = new AttachmentGroup({ atomIds: secondRing });
  secondGroup.recalculatePosition(molecule.atoms);
  const secondGroupId = molecule.addAttachmentGroup(secondGroup);
  molecule.bonds.add(
    new Bond({
      begin: firstGroupId,
      end: iron,
      type: Bond.PATTERN.TYPE.HAPTIC,
    }),
  );
  molecule.bonds.add(
    new Bond({
      begin: secondGroupId,
      end: iron,
      type: Bond.PATTERN.TYPE.HAPTIC,
    }),
  );

  return { molecule, aid: firstRing[0], bid: firstRingBond, angle0: 0 };
}

function getHapticBonds(struct: Struct) {
  return [...struct.bonds.values()].filter(
    (bond) => bond.type === Bond.PATTERN.TYPE.HAPTIC,
  );
}

function expectFerrocenePlacement(struct: Struct) {
  expect(struct.attachmentGroups.size).toBe(2);
  expect(
    [...struct.attachmentGroups.values()].map(
      (attachmentGroup) => attachmentGroup.atomIds,
    ),
  ).toHaveLength(2);

  const hapticBonds = getHapticBonds(struct);
  expect(hapticBonds).toHaveLength(2);
  expect(
    hapticBonds.every(
      (bond) =>
        struct.attachmentGroups.has(bond.begin) ||
        struct.attachmentGroups.has(bond.end),
    ),
  ).toBe(true);
}

function expectPlacementUndo(struct: Struct, restruct: ReStruct, undo: Action) {
  const redo = undo.perform(restruct);
  expect(struct.attachmentGroups.size).toBe(0);
  expect(struct.bonds.size).toBe(0);
  redo.perform(restruct);
  expectFerrocenePlacement(struct);
}

describe('template attachment groups', () => {
  it('copies attachment groups when placing a template on an atom', () => {
    const struct = new Struct();
    const atomId = addAtom(struct, 'C', 0, 0);
    const restruct = createReStruct(struct);

    const [undo] = fromTemplateOnAtom(
      restruct,
      createFerroceneTemplate(),
      atomId,
      0,
      false,
    );

    expectFerrocenePlacement(struct);
    expectPlacementUndo(struct, restruct, undo);
  });

  it('copies attachment groups when placing a template on an atom with an extra bond', () => {
    const struct = new Struct();
    const atomId = addAtom(struct, 'C', 0, 0);
    const restruct = createReStruct(struct);

    const [undo] = fromTemplateOnAtom(
      restruct,
      createFerroceneTemplate(),
      atomId,
      0,
      true,
    );

    expectFerrocenePlacement(struct);
    undo.perform(restruct);
    expect(struct.attachmentGroups.size).toBe(0);
    expect(struct.atoms.size).toBe(1);
    expect(struct.bonds.size).toBe(0);
  });

  it('copies attachment groups when placing a template on a bond', () => {
    const struct = new Struct();
    const begin = addAtom(struct, 'C', 0, 0);
    const end = addAtom(struct, 'C', 1, 0);
    const bondId = struct.bonds.add(
      new Bond({ begin, end, type: Bond.PATTERN.TYPE.SINGLE }),
    );
    const restruct = createReStruct(struct);

    const [undo] = fromTemplateOnBondAction(
      restruct,
      createFerroceneTemplate(),
      bondId,
      undefined,
      false,
      false,
    );

    expectFerrocenePlacement(struct);
    undo.perform(restruct);
    expect(struct.attachmentGroups.size).toBe(0);
    expect(struct.atoms.size).toBe(2);
    expect(struct.bonds.size).toBe(1);
  });
});
