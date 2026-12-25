import fs from 'node:fs';
import path from 'node:path';
import { KetSerializer, SdfSerializer, type SdfItem } from 'ketcher-core';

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
});
