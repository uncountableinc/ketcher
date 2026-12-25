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
      expect(struct.attachmentGroups.size).toBe(2);
      expect(
        [...struct.bonds.values()].filter(
          (bond) => bond.type === Bond.PATTERN.TYPE.HAPTIC,
        ),
      ).toHaveLength(2);
    }
  });

  it('attaches each metallocene at a Cp ring atom and bond', () => {
    for (const { struct, props } of getTemplates('Metallocenes')) {
      const groupAtomIds = [...struct.attachmentGroups.values()].map(
        (group) => group.atomIds,
      );
      const attachAtomId = Number(props.atomid) || 0;
      const attachBond = struct.bonds.get(Number(props.bondid) || 0);
      expect(
        groupAtomIds.some((atomIds) => atomIds.includes(attachAtomId)),
      ).toBe(true);
      expect(
        groupAtomIds.some(
          (atomIds) =>
            attachBond !== undefined &&
            atomIds.includes(attachBond.begin) &&
            atomIds.includes(attachBond.end),
        ),
      ).toBe(true);
    }
  });
});
