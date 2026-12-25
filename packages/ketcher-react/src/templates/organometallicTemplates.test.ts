import fs from 'node:fs';
import path from 'node:path';
import { SdfSerializer } from 'ketcher-core';

const libraryTemplates = new SdfSerializer().deserialize(
  fs.readFileSync(path.join(__dirname, 'library.sdf'), 'utf8'),
);

const getTemplateNames = (group: string) =>
  libraryTemplates
    .filter((template) => template.props.group === group)
    .map((template) => template.struct.name);

const getNumberedNames = (prefix: string, count: number) =>
  Array.from({ length: count }, (_, index) => `${prefix} ${index + 1}`);

describe('bundled organometallic template groups', () => {
  it('adds the Cyclopentadienyl Rings group in source order', () => {
    expect(getTemplateNames('Cyclopentadienyl Rings')).toEqual(
      getNumberedNames('Cyclopentadienyl', 13),
    );
  });
});
