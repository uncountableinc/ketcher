import {
  KETCHER_SAVED_OPTIONS_KEY,
  KETCHER_SETTINGS_OVERRIDES_KEY,
  SettingsManager,
} from '../SettingsManager';
import { getDefaultSettings } from 'application/settings/schema';

const HOST_DEFAULTS = {
  showValenceWarnings: false,
  ignoreChiralFlag: true,
  showHydrogenLabels: 'Hetero',
} as const;

const readStoredOverrides = () =>
  JSON.parse(localStorage.getItem(KETCHER_SETTINGS_OVERRIDES_KEY) ?? 'null');

describe('SettingsManager options', () => {
  beforeEach(() => {
    localStorage.clear();
    SettingsManager.setHostDefaultOptions({});
  });

  it('returns the fork defaults for empty storage', () => {
    expect(SettingsManager.getOptions()).toEqual(getDefaultSettings());
    expect(readStoredOverrides()).toEqual({ version: 1, overrides: {} });
    expect(localStorage.getItem(KETCHER_SAVED_OPTIONS_KEY)).toBeNull();
  });

  it('applies a versioned override over the host defaults', () => {
    localStorage.setItem(
      KETCHER_SETTINGS_OVERRIDES_KEY,
      JSON.stringify({ version: 1, overrides: { showValenceWarnings: true } }),
    );
    SettingsManager.setHostDefaultOptions(HOST_DEFAULTS);

    expect(SettingsManager.getOptions()).toEqual({
      ...getDefaultSettings(),
      ...HOST_DEFAULTS,
      showValenceWarnings: true,
    });
  });

  it('migrates a legacy full blob and leaves the legacy key unchanged', () => {
    const legacy = JSON.stringify({
      ...getDefaultSettings(),
      atomColoring: false,
      bondLength: 2.1,
    });
    localStorage.setItem(KETCHER_SAVED_OPTIONS_KEY, legacy);

    const options = SettingsManager.getOptions();
    SettingsManager.saveOptions({ rotationStep: 30 });

    expect(options.atomColoring).toBe(false);
    expect(options.bondLength).toBe(40);
    expect(readStoredOverrides()).toEqual({
      version: 1,
      overrides: { atomColoring: false, rotationStep: 30 },
    });
    expect(localStorage.getItem(KETCHER_SAVED_OPTIONS_KEY)).toBe(legacy);
  });

  it('records only changed fields and never persists host defaults', () => {
    SettingsManager.setHostDefaultOptions(HOST_DEFAULTS);

    SettingsManager.saveOptions({ ...SettingsManager.getOptions() });
    expect(readStoredOverrides()).toEqual({ version: 1, overrides: {} });

    SettingsManager.ignoreChiralFlag = false;
    expect(SettingsManager.ignoreChiralFlag).toBe(false);
    expect(readStoredOverrides()).toEqual({
      version: 1,
      overrides: { ignoreChiralFlag: false },
    });

    SettingsManager.setHostDefaultOptions({});
    expect(SettingsManager.getOptions().showValenceWarnings).toBe(true);
    expect(SettingsManager.ignoreChiralFlag).toBe(false);
  });
});
