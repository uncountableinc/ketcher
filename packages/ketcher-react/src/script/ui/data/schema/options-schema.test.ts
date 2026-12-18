import { getDefaultSettings, ShowHydrogenLabels } from 'ketcher-core';
import { getDefaultOptions } from './options-schema';

// Uncountable default settings (MAT-119229). ketcher-core keeps the same
// values in application/settings/schema.ts.
const UNCOUNTABLE_DEFAULTS = {
  showValenceWarnings: false,
  ignoreChiralFlag: true,
  showHydrogenLabels: ShowHydrogenLabels.Hetero,
};

describe('Uncountable default options', () => {
  it.each(Object.entries(UNCOUNTABLE_DEFAULTS))(
    'defaults %s to %j',
    (key, value) => {
      expect(getDefaultOptions()[key]).toBe(value);
    },
  );

  it.each(Object.keys(UNCOUNTABLE_DEFAULTS))(
    'matches the ketcher-core default of %s',
    (key) => {
      expect(getDefaultOptions()[key]).toBe(
        getDefaultSettings()[key as keyof typeof UNCOUNTABLE_DEFAULTS],
      );
    },
  );
});
