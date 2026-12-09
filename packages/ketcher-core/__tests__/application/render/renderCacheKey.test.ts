import { Struct } from 'domain/entities/struct';
import { getRenderCacheKey } from 'application/render/renderCacheKey';
import defaultOptions from 'application/render/options';

const renderOptions = defaultOptions({});

describe('getRenderCacheKey', () => {
  const originalPolymerMode = globalThis.isPolymerEditorTurnedOn;

  afterEach(() => {
    globalThis.isPolymerEditorTurnedOn = originalPolymerMode;
  });

  it('includes every serializable Struct field except the excluded fields', () => {
    const struct = new Struct();
    const initialKey = getRenderCacheKey(struct, 'templates', renderOptions);
    const excludedFields = new Set([
      'name',
      'abbreviation',
      'nextArrowId',
      'halfBonds',
      'sGroupForest',
    ]);

    for (const field of Object.keys(struct)) {
      if (excludedFields.has(field)) {
        continue;
      }

      const originalValue = Reflect.get(struct, field);
      Reflect.set(struct, field, { changed: field });
      expect(getRenderCacheKey(struct, 'templates', renderOptions)).not.toBe(
        initialKey,
      );
      Reflect.set(struct, field, originalValue);
    }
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

    for (const field of [
      'abbreviation',
      'nextArrowId',
      'halfBonds',
      'sGroupForest',
    ]) {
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

    globalThis.isPolymerEditorTurnedOn = !originalPolymerMode;

    expect(getRenderCacheKey(struct, 'templates', changedOptions)).not.toBe(
      initialKey,
    );
    expect(getRenderCacheKey(struct, 'other', renderOptions)).not.toBe(
      initialKey,
    );
  });
});
