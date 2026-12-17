import fs from 'node:fs';
import path from 'node:path';
import { Bond, KetSerializer, SdfSerializer, type SdfItem } from 'ketcher-core';

interface KetLibraryTemplate {
  props: { group: string };
  struct: unknown;
}

const ketTemplates: KetLibraryTemplate[] = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'library-ket.json'), 'utf8'),
);

const libraryTemplates: SdfItem[] = [
  ...new SdfSerializer().deserialize(
    fs.readFileSync(path.join(__dirname, 'library.sdf'), 'utf8'),
  ),
  ...ketTemplates.map(({ props, struct }) => ({
    struct: new KetSerializer().deserialize(JSON.stringify(struct)),
    props,
  })),
];

const getTemplates = (group: string) =>
  libraryTemplates.filter((template) => template.props.group === group);

const getTemplateNames = (group: string) =>
  getTemplates(group).map((template) => template.struct.name);

const getNumberedNames = (prefix: string, count: number) =>
  Array.from({ length: count }, (_, index) => `${prefix} ${index + 1}`);

const HAPTIC_3D_TEMPLATE_NAMES = [
  'Ferrocene_haptic',
  'bis(benzene)chromium_haptic',
];

const assertDefined = <T>(value: T | undefined): T => {
  if (value === undefined) throw new Error('Expected a value');
  return value;
};

const expectTwoHapticBonds = (struct: SdfItem['struct']) => {
  expect(struct.attachmentGroups.size).toBe(2);
  expect(
    [...struct.bonds.values()].filter(
      (bond) => bond.type === Bond.PATTERN.TYPE.HAPTIC,
    ),
  ).toHaveLength(2);
};

describe('bundled organometallic template groups', () => {
  it('adds the Cyclopentadienyl Rings group in source order', () => {
    expect(getTemplateNames('Cyclopentadienyl Rings')).toEqual(
      getNumberedNames('Cyclopentadienyl', 13),
    );
  });

  it('adds the Phenyl Rings group in source order', () => {
    expect(getTemplateNames('Phenyl Rings')).toEqual(
      getNumberedNames('Phenyl', 28),
    );
  });

  // A MOL record with the chiral flag off puts the start atom of each wedge
  // bond in an AND stereo group, and the tile then shows "AND Enantiomer".
  it('keeps the phenyl ring wedges out of AND stereo groups', () => {
    for (const { struct } of getTemplates('Phenyl Rings')) {
      const andLabels = [...struct.atoms.values()]
        .map((atom) => atom.stereoLabel)
        .filter((stereoLabel) => stereoLabel?.startsWith('&'));
      expect(andLabels).toEqual([]);
    }
  });

  it('adds the Metallocenes group in source order', () => {
    expect(getTemplateNames('Metallocenes')).toEqual([
      'Sandwich M (a)',
      'Sandwich M (b)',
      'Sandwich M (c)',
      'Sandwich M (d)',
      'Ferrocene',
      'Cp2MCl2 (bent)',
      'ansa-Cp2M (X bridge)',
      'ansa-bis(indenyl)M (X bridge)',
      'Cp2TiMe2',
      'Ferrocene (tilted)',
    ]);
  });

  it('keeps two haptic bonds to two attachment groups in each metallocene', () => {
    for (const { struct } of getTemplates('Metallocenes')) {
      expectTwoHapticBonds(struct);
    }
  });

  it('draws the haptic 3D Templates with haptic bonds', () => {
    const templates = getTemplates('3D Templates');
    expect(templates).toHaveLength(22);
    for (const name of HAPTIC_3D_TEMPLATE_NAMES) {
      const template = templates.find(({ struct }) => struct.name === name);
      expectTwoHapticBonds(assertDefined(template).struct);
    }
  });

  // The three near edges of each benzene ring are bold, for perspective.
  it('draws the near edges of the bis(benzene)chromium rings bold', () => {
    const { struct } = assertDefined(
      getTemplates('3D Templates').find(
        (template) => template.struct.name === 'bis(benzene)chromium_haptic',
      ),
    );
    const boldBonds = [...struct.bonds.values()].filter(
      (bond) => bond.display === Bond.PATTERN.DISPLAY.BOLD,
    );
    expect(boldBonds).toHaveLength(6);
    for (const bond of boldBonds) {
      expect(bond.type).toBe(Bond.PATTERN.TYPE.AROMATIC);
    }
  });
});
