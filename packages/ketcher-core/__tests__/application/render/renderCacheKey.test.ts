import fs from 'fs';
import path from 'path';
import { Atom } from 'domain/entities/atom';
import { Struct } from 'domain/entities/struct';
import { Vec2 } from 'domain/entities/vec2';
import { KetSerializer } from 'domain/serializers';
import {
  getRenderCacheKey,
  STRUCT_KEY_FIELDS,
} from 'application/render/renderCacheKey';
import defaultOptions from 'application/render/options';

const renderOptions = defaultOptions({});
const excludedStructFields = [
  'name',
  'abbreviation',
  'nextArrowId',
  'halfBonds',
  'loops',
  'sGroupForest',
  'functionalGroups',
];
const connectedMonomersKet = fs.readFileSync(
  path.join(
    __dirname,
    '../../../../../ketcher-autotests/tests/test-data/KET/two-monomers-connected-with-each-other.ket',
  ),
  'utf8',
);

describe('getRenderCacheKey', () => {
  const originalPolymerMode = globalThis.isPolymerEditorTurnedOn;

  afterEach(() => {
    globalThis.isPolymerEditorTurnedOn = originalPolymerMode;
  });

  it('keys or excludes every Struct field', () => {
    expect(Object.keys(new Struct()).sort()).toEqual(
      [...Object.keys(STRUCT_KEY_FIELDS), ...excludedStructFields].sort(),
    );
  });

  it('changes when an atom changes', () => {
    const struct = new Struct();
    const atomId = struct.atoms.add(
      new Atom({ label: 'C', pp: new Vec2(0, 0) }),
    );
    const initialKey = getRenderCacheKey(struct, 'templates', renderOptions);

    struct.atoms.set(atomId, new Atom({ label: 'N', pp: new Vec2(0, 0) }));

    expect(getRenderCacheKey(struct, 'templates', renderOptions)).not.toBe(
      initialKey,
    );
  });

  it('keys connected monomers without walking the monomer graph', () => {
    const serializer = new KetSerializer();
    const initialKey = getRenderCacheKey(
      serializer.deserialize(connectedMonomersKet),
      'templates',
      renderOptions,
    );

    expect(
      getRenderCacheKey(
        serializer.deserialize(connectedMonomersKet),
        'templates',
        renderOptions,
      ),
    ).toBe(initialKey);
    expect(
      getRenderCacheKey(new Struct(), 'templates', renderOptions),
    ).not.toBe(initialKey);
  });

  it('does not use the structure name in the key', () => {
    const struct = new Struct();
    const initialKey = getRenderCacheKey(struct, 'templates', renderOptions);

    struct.name = 'renamed';

    expect(getRenderCacheKey(struct, 'templates', renderOptions)).toBe(
      initialKey,
    );
  });

  it('does not use derived or identity fields in the key', () => {
    const struct = new Struct();
    const initialKey = getRenderCacheKey(struct, 'templates', renderOptions);

    for (const field of excludedStructFields) {
      const originalValue = Reflect.get(struct, field);
      Reflect.set(struct, field, { changed: field });
      expect(getRenderCacheKey(struct, 'templates', renderOptions)).toBe(
        initialKey,
      );
      Reflect.set(struct, field, originalValue);
    }
  });

  it('isolates render options and polymer mode', () => {
    const struct = new Struct();
    const initialKey = getRenderCacheKey(struct, 'templates', renderOptions);
    const changedOptions = { ...renderOptions, autoScaleMargin: 10 };

    expect(getRenderCacheKey(struct, 'templates', changedOptions)).not.toBe(
      initialKey,
    );
    expect(getRenderCacheKey(struct, 'other', renderOptions)).not.toBe(
      initialKey,
    );

    globalThis.isPolymerEditorTurnedOn = !originalPolymerMode;

    expect(getRenderCacheKey(struct, 'templates', renderOptions)).not.toBe(
      initialKey,
    );
  });
});
