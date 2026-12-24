import {
  KETCHER_SAVED_OPTIONS_KEY,
  KETCHER_SETTINGS_OVERRIDES_KEY,
  SettingsManager,
  type SettingsFormValue,
} from 'ketcher-core';
import {
  initOptionsState,
  readInheritedSettings,
  saveSettings,
} from '../index';
import { setDefaultSettings } from '../../modal/form';
import { getDefaultOptions } from '../../../data/schema/options-schema';

const HOST_DEFAULTS = {
  showValenceWarnings: false,
  ignoreChiralFlag: true,
  showHydrogenLabels: 'Hetero',
} as const;

const readStoredOverrides = () =>
  JSON.parse(localStorage.getItem(KETCHER_SETTINGS_OVERRIDES_KEY) ?? 'null');

const submitSettings = (settings: SettingsFormValue) =>
  saveSettings(settings)(jest.fn());

describe('settings form values with host defaults', () => {
  beforeEach(() => {
    localStorage.clear();
    SettingsManager.setHostDefaultOptions({});
  });

  it('keeps the form defaults without host defaults', () => {
    expect(readInheritedSettings()).toEqual(getDefaultOptions());
    expect(initOptionsState().settings).toEqual(getDefaultOptions());
  });

  it('applies host defaults below the user overrides', () => {
    localStorage.setItem(
      KETCHER_SETTINGS_OVERRIDES_KEY,
      JSON.stringify({ version: 1, overrides: { showValenceWarnings: true } }),
    );
    SettingsManager.setHostDefaultOptions(HOST_DEFAULTS);

    expect(initOptionsState().settings).toEqual({
      ...getDefaultOptions(),
      ...HOST_DEFAULTS,
      showValenceWarnings: true,
    });
  });

  it('resets the dialog to the host defaults, not to the user overrides', () => {
    localStorage.setItem(
      KETCHER_SETTINGS_OVERRIDES_KEY,
      JSON.stringify({ version: 1, overrides: { atomColoring: false } }),
    );
    SettingsManager.setHostDefaultOptions(HOST_DEFAULTS);

    expect(setDefaultSettings().data.result).toEqual({
      ...getDefaultOptions(),
      ...HOST_DEFAULTS,
    });
  });

  it('records no override for a dialog submit with no change', async () => {
    const legacy = JSON.stringify({ atomColoring: false });
    localStorage.setItem(KETCHER_SAVED_OPTIONS_KEY, legacy);
    SettingsManager.setHostDefaultOptions(HOST_DEFAULTS);

    await submitSettings(initOptionsState().settings);

    expect(readStoredOverrides()).toEqual({
      version: 1,
      overrides: { atomColoring: false },
    });
    expect(localStorage.getItem(KETCHER_SAVED_OPTIONS_KEY)).toBe(legacy);
  });

  it('records a changed dialog field as an override', async () => {
    SettingsManager.setHostDefaultOptions(HOST_DEFAULTS);

    await submitSettings({
      ...initOptionsState().settings,
      showValenceWarnings: true,
    });

    expect(readStoredOverrides()).toEqual({
      version: 1,
      overrides: { showValenceWarnings: true },
    });
  });
});
