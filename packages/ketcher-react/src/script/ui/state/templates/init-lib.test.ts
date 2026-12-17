import { Bond, type SdfItem } from 'ketcher-core';
import initTmplLib from './init-lib';
import { registerLibraryPreviewIdentities } from '../../dialog/template/libraryPreviews';

jest.mock('../../dialog/template/libraryPreviews', () => ({
  registerLibraryPreviewIdentities: jest.fn(),
}));

jest.mock('../../../../templates/library.sdf', () =>
  [
    'Methane',
    '  Ketcher 12172600002D 1   1.00000     0.00000     0',
    '',
    '  1  0  0  0  0  0  0  0  0  0999 V2000',
    '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
    'M  END',
    '>  <group>',
    'Alkanes',
    '',
    '$$$$',
    '',
  ].join('\n'),
);

jest.mock('../../../../templates/library-ket.json', () => [
  mockSandwichTemplate(),
]);

function mockSandwichTemplate() {
  const ringAtomIndexes = [0, 1, 2, 3, 4];
  const ringAtoms = (centerY: number) =>
    ringAtomIndexes.map((index) => ({
      label: 'C',
      location: [
        Math.cos((index * 2 * Math.PI) / 5),
        centerY + 0.3 * Math.sin((index * 2 * Math.PI) / 5),
        0,
      ],
    }));
  const ringBonds = (firstAtomIndex: number) =>
    ringAtomIndexes.map((index) => ({
      type: 4,
      atoms: [
        firstAtomIndex + index,
        firstAtomIndex + ((index + 1) % ringAtomIndexes.length),
      ],
    }));
  const hapticConnection = (attachmentGroupId: string) => ({
    type: 'haptic',
    endpoint1: { moleculeId: 'mol0', atomId: '10' },
    endpoint2: { moleculeId: 'mol0', attachmentGroupId },
  });
  return {
    props: { group: 'Sandwich Complexes', abbreviation: 'Cp2M' },
    struct: {
      root: {
        nodes: [{ $ref: 'mol0' }],
        connections: [hapticConnection('0'), hapticConnection('1')],
      },
      mol0: {
        type: 'molecule',
        atoms: [
          ...ringAtoms(1.2),
          ...ringAtoms(-1.2),
          { label: 'Fe', location: [0, 0, 0] },
        ],
        bonds: [...ringBonds(0), ...ringBonds(5)],
        attachmentGroups: [
          { id: '0', atoms: [0, 1, 2, 3, 4] },
          { id: '1', atoms: [5, 6, 7, 8, 9] },
        ],
      },
      header: { moleculeName: 'Sandwich' },
      ket_version: '2.0.0',
    },
  };
}

const loadTemplateLibrary = async (): Promise<SdfItem[]> => {
  const dispatch = jest.fn();
  await initTmplLib(dispatch, '', document.createElement('div'));
  return dispatch.mock.calls[0][0].data.lib;
};

describe('initTmplLib', () => {
  it('appends the bundled KET templates after the SDF records', async () => {
    const library = await loadTemplateLibrary();

    expect(library.map((template) => template.struct.name)).toEqual([
      'Methane',
      'Sandwich',
    ]);
    expect(library[1].props).toEqual({
      group: 'Sandwich Complexes',
      abbreviation: 'Cp2M',
    });
  });

  it('keeps the haptic bonds and attachment groups of a KET template', async () => {
    const [, sandwich] = await loadTemplateLibrary();

    expect(sandwich.struct.attachmentGroups.size).toBe(2);
    expect(
      [...sandwich.struct.bonds.values()].filter(
        (bond) => bond.type === Bond.PATTERN.TYPE.HAPTIC,
      ),
    ).toHaveLength(2);
  });

  it('registers the KET templates with preview ordinals after the SDF records', async () => {
    const library = await loadTemplateLibrary();

    expect(registerLibraryPreviewIdentities).toHaveBeenCalledWith(
      library,
      'templateLibrary',
    );
  });
});
