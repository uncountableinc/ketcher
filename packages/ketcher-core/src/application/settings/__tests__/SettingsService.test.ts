/**
 * Unit tests for SettingsService
 */

import { SettingsService } from '../SettingsService';
import { MemoryStorageAdapter } from '../MemoryStorageAdapter';
import type { Settings, ISettingsStorage, DeepPartial } from '../types';
import { getDefaultSettings } from '../schema';
import { SettingsManager } from 'utilities';

describe('SettingsService', () => {
  let service: SettingsService;
  let storage: ISettingsStorage;

  beforeEach(async () => {
    SettingsService.resetInstance();
    SettingsManager.setHostDefaultOptions({});
    storage = new MemoryStorageAdapter();
    service = await SettingsService.getInstance({
      storage,
      autoSave: false, // Disable auto-save for easier testing
    });
  });

  describe('initialization', () => {
    it('should initialize with defaults when storage is empty', async () => {
      const settings = service.getSettings();
      const defaults = getDefaultSettings();

      expect(settings.resetToSelect).toBe(defaults.resetToSelect);
      expect(settings.atomColoring).toBe(defaults.atomColoring);
      expect(settings['smart-layout']).toBe(defaults['smart-layout']);
    });

    it('should load from storage when available', async () => {
      const customSettings: DeepPartial<Settings> = {
        resetToSelect: false,
        atomColoring: false,
      };

      await storage.save('ketcher-opts', customSettings as Settings);

      SettingsService.resetInstance();
      const newService = await SettingsService.getInstance({ storage });

      const settings = newService.getSettings();
      expect(settings.resetToSelect).toBe(false);
      expect(settings.atomColoring).toBe(false);
    });

    it('should merge stored settings with defaults', async () => {
      const partialSettings: DeepPartial<Settings> = {
        resetToSelect: false,
      };

      await storage.save('ketcher-opts', partialSettings as Settings);

      SettingsService.resetInstance();
      const newService = await SettingsService.getInstance({ storage });

      const settings = newService.getSettings();
      const defaults = getDefaultSettings();

      // Custom value
      expect(settings.resetToSelect).toBe(false);
      // Default values should still be present
      expect(settings.rotationStep).toBe(defaults.rotationStep);
      expect(settings.atomColoring).toBe(defaults.atomColoring);
    });

    it('should use defaults on invalid stored settings', async () => {
      const invalidSettings = { invalid: 'data' };
      await storage.save(
        'ketcher-opts',
        invalidSettings as unknown as Settings,
      );

      SettingsService.resetInstance();
      const newService = await SettingsService.getInstance({ storage });

      const settings = newService.getSettings();
      const defaults = getDefaultSettings();

      expect(settings).toEqual(defaults);
    });

    it('should not allow multiple initializations', async () => {
      // getInstance already initializes, calling it again should return the same instance
      const service2 = await SettingsService.getInstance({ storage });

      expect(service2).toBe(service);
      expect(service.getSettings()).toBeDefined();
    });

    it('should always return initialized instance via getInstance', async () => {
      // With singleton pattern, getInstance always returns an initialized instance
      SettingsService.resetInstance();
      const newService = await SettingsService.getInstance({ storage });

      // Should be able to call methods immediately after getInstance
      expect(() => newService.getSettings()).not.toThrow();
      expect(newService.getSettings()).toBeDefined();
    });
  });

  describe('getSettings', () => {
    it('should return complete settings object with flat structure', () => {
      const settings = service.getSettings();

      // Check for flat properties
      expect(settings).toHaveProperty('resetToSelect');
      expect(settings).toHaveProperty('rotationStep');
      expect(settings).toHaveProperty('atomColoring');
      expect(settings).toHaveProperty('bondThickness');
      expect(settings).toHaveProperty('smart-layout');
      expect(settings).toHaveProperty('showAtomIds');
      expect(settings).toHaveProperty('miewMode');
      expect(settings).toHaveProperty('selectionTool');
    });

    it('should return immutable settings (frozen copy)', () => {
      const settings = service.getSettings();
      const settingsAgain = service.getSettings();

      // Different object instances
      expect(settings).not.toBe(settingsAgain);

      // But same values
      expect(settings).toEqual(settingsAgain);
    });
  });

  describe('updateSettings', () => {
    it('should update settings with partial object', async () => {
      await service.updateSettings({
        resetToSelect: false,
      });

      const settings = service.getSettings();
      expect(settings.resetToSelect).toBe(false);
    });

    it('should deep merge nested updates', async () => {
      await service.updateSettings({
        atomColoring: false,
      });

      await service.updateSettings({
        bondThickness: 2.5,
      });

      const settings = service.getSettings();
      expect(settings.atomColoring).toBe(false);
      expect(settings.bondThickness).toBe(2.5);
    });

    it('should preserve other settings when updating one property', async () => {
      const initialRotation = service.getSettings().rotationStep;

      await service.updateSettings({
        atomColoring: false,
      });

      const updatedRotation = service.getSettings().rotationStep;
      expect(updatedRotation).toEqual(initialRotation);
    });

    it('should return updated settings', async () => {
      const updated = await service.updateSettings({
        resetToSelect: false,
      });

      expect(updated.resetToSelect).toBe(false);
    });

    it('should emit settings:changed event', async () => {
      const listener = jest.fn();
      service.subscribe(listener);

      await service.updateSettings({
        resetToSelect: false,
      });

      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenCalledWith(
        expect.objectContaining({ resetToSelect: false }),
      );
    });

    it('should validate settings before applying', async () => {
      await expect(
        service.updateSettings({
          rotationStep: 200, // Invalid: max is 90
        }),
      ).rejects.toThrow();
    });

    it('should not update if validation fails', async () => {
      const beforeSettings = service.getSettings();

      try {
        await service.updateSettings({
          rotationStep: 200,
        });
      } catch {
        // Expected to fail
      }

      const afterSettings = service.getSettings();
      expect(afterSettings).toEqual(beforeSettings);
    });

    it('should persist to storage when autoSave is enabled', async () => {
      SettingsService.resetInstance();
      const autoSaveService = await SettingsService.getInstance({
        storage,
        autoSave: true,
      });

      await autoSaveService.updateSettings({
        resetToSelect: false,
      });

      const stored = await storage.load('ketcher-opts-overrides');
      expect(stored).toEqual({
        version: 1,
        overrides: { resetToSelect: false },
      });
    });
  });

  describe('resetToDefaults', () => {
    it('should reset all settings to defaults', async () => {
      await service.updateSettings({
        resetToSelect: false,
        atomColoring: false,
      });

      await service.resetToDefaults();

      const settings = service.getSettings();
      const defaults = getDefaultSettings();

      expect(settings).toEqual(defaults);
    });

    it('should emit settings:changed event', async () => {
      const listener = jest.fn();
      service.subscribe(listener);

      await service.resetToDefaults();

      expect(listener).toHaveBeenCalledTimes(1);
    });
  });

  describe('presets', () => {
    it('should load ACS preset', async () => {
      await service.loadPreset('acs');

      const settings = service.getSettings();
      expect(settings.atomColoring).toBe(false);
      expect(settings.fontszUnit).toBe('pt');
      expect(settings.bondThicknessUnit).toBe('pt');
    });

    it('should throw error for unknown preset', async () => {
      await expect(service.loadPreset('unknown')).rejects.toThrow(
        'Unknown preset',
      );
    });

    it('should get available preset names', () => {
      const presets = service.getAvailablePresets();

      expect(Array.isArray(presets)).toBe(true);
      expect(presets).toContain('acs');
    });

    it('should emit settings:changed event when loading preset', async () => {
      const listener = jest.fn();
      service.subscribe(listener);

      await service.loadPreset('acs');

      expect(listener).toHaveBeenCalledTimes(1);
    });
  });

  describe('import/export', () => {
    it('should export settings as JSON string', () => {
      const json = service.exportSettings();

      expect(typeof json).toBe('string');
      expect(() => JSON.parse(json)).not.toThrow();

      const parsed = JSON.parse(json);
      // Flat format - should have properties at root level
      expect(parsed).toHaveProperty('resetToSelect');
      expect(parsed).toHaveProperty('atomColoring');
    });

    it('should import settings from JSON string', async () => {
      const customSettings = {
        resetToSelect: false,
        rotationStep: 30,
        atomColoring: false,
      };

      const json = JSON.stringify(customSettings);
      await service.importSettings(json);

      const settings = service.getSettings();
      expect(settings.resetToSelect).toBe(false);
      expect(settings.rotationStep).toBe(30);
      expect(settings.atomColoring).toBe(false);
    });

    it('should throw error on invalid JSON', async () => {
      await expect(service.importSettings('invalid json')).rejects.toThrow(
        'Failed to import settings',
      );
    });

    it('should validate imported settings', async () => {
      const invalidSettings = {
        rotationStep: 200, // Invalid
      };

      const json = JSON.stringify(invalidSettings);

      await expect(service.importSettings(json)).rejects.toThrow();
    });
  });

  describe('subscription management', () => {
    it('should subscribe to settings changes', async () => {
      const listener = jest.fn();
      service.subscribe(listener);

      await service.updateSettings({ resetToSelect: false });

      expect(listener).toHaveBeenCalled();
    });

    it('should support multiple subscribers', async () => {
      const listener1 = jest.fn();
      const listener2 = jest.fn();

      service.subscribe(listener1);
      service.subscribe(listener2);

      await service.updateSettings({ resetToSelect: false });

      expect(listener1).toHaveBeenCalled();
      expect(listener2).toHaveBeenCalled();
    });

    it('should unsubscribe correctly', async () => {
      const listener = jest.fn();
      const unsubscribe = service.subscribe(listener);

      unsubscribe();

      await service.updateSettings({ resetToSelect: false });

      expect(listener).not.toHaveBeenCalled();
    });

    it('should pass updated settings to listener', async () => {
      const listener = jest.fn();
      service.subscribe(listener);

      await service.updateSettings({ resetToSelect: false });

      expect(listener).toHaveBeenCalledWith(
        expect.objectContaining({ resetToSelect: false }),
      );
    });
  });

  describe('validateSettings', () => {
    it('should validate valid settings', () => {
      const result = service.validateSettings({
        resetToSelect: true,
        rotationStep: 15,
      });

      expect(result.valid).toBe(true);
    });

    it('should return errors for invalid settings', () => {
      const result = service.validateSettings({
        rotationStep: 200, // Invalid
      });

      expect(result.valid).toBe(false);
      expect(result.errors).toBeDefined();
    });
  });

  describe('custom configuration', () => {
    it('should accept custom storage adapter', async () => {
      SettingsService.resetInstance();
      const customStorage = new MemoryStorageAdapter();
      const customService = await SettingsService.getInstance({
        storage: customStorage,
      });

      expect(customService.getSettings()).toBeDefined();
    });

    it('should accept custom defaults', async () => {
      SettingsService.resetInstance();
      const customDefaults = {
        resetToSelect: false,
      };

      const customService = await SettingsService.getInstance({
        storage,
        defaults: customDefaults,
      });

      const settings = customService.getSettings();
      // Custom defaults are merged with standard defaults
      // Since storage is empty, it should use the custom default
      expect(settings.resetToSelect).toBe(false);
    });

    it('should accept custom storage key', async () => {
      SettingsService.resetInstance();
      const customKey = 'my-custom-settings';
      const customService = await SettingsService.getInstance({
        storage,
        storageKey: customKey,
      });

      await customService.updateSettings({ resetToSelect: false });

      // Manually enable auto-save and update again
      SettingsService.resetInstance();
      const autoSaveService = await SettingsService.getInstance({
        storage,
        storageKey: customKey,
        autoSave: true,
      });
      await autoSaveService.updateSettings({
        resetToSelect: false,
      });

      const stored = await storage.load(customKey);
      expect(stored).toBeDefined();
    });

    it('should respect autoSave setting', async () => {
      SettingsService.resetInstance();
      const serviceWithAutoSave = await SettingsService.getInstance({
        storage,
        autoSave: true,
      });

      await serviceWithAutoSave.updateSettings({
        resetToSelect: false,
      });

      const stored = await storage.load('ketcher-opts-overrides');
      expect(stored).toEqual({
        version: 1,
        overrides: { resetToSelect: false },
      });
    });
  });

  describe('domain-layer settings sync (SettingsManager)', () => {
    afterEach(() => {
      SettingsManager.valenceMode = 'default';
    });

    it('should mirror valence-mode into SettingsManager on init', async () => {
      await storage.save('ketcher-opts', {
        resetToSelect: false,
        'valence-mode': 'biovia-2017',
      } as Settings);

      SettingsService.resetInstance();
      await SettingsService.getInstance({ storage });

      expect(SettingsManager.valenceMode).toBe('biovia-2017');
    });

    it('should mirror valence-mode into SettingsManager on updateSettings', async () => {
      expect(SettingsManager.valenceMode).toBe('default');

      await service.updateSettings({ 'valence-mode': 'biovia-2017' });

      expect(SettingsManager.valenceMode).toBe('biovia-2017');
    });
  });

  describe('host defaults and user overrides', () => {
    const OVERRIDES_KEY = 'ketcher-opts-overrides';
    const LEGACY_KEY = 'ketcher-opts';
    const HOST_DEFAULTS: DeepPartial<Settings> = {
      showValenceWarnings: false,
      ignoreChiralFlag: true,
      showHydrogenLabels: 'Hetero',
    };

    const createService = async (
      hostDefaults?: DeepPartial<Settings>,
    ): Promise<SettingsService> => {
      SettingsService.resetInstance();
      return SettingsService.getInstance({
        storage,
        autoSave: true,
        defaults: hostDefaults,
      });
    };

    it('uses the fork defaults and stores empty overrides for empty storage', async () => {
      const autoSaveService = await createService();

      expect(autoSaveService.getSettings()).toEqual(getDefaultSettings());
      expect(await storage.load(OVERRIDES_KEY)).toEqual({
        version: 1,
        overrides: {},
      });
      expect(await storage.load(LEGACY_KEY)).toBeNull();
    });

    it('loads a versioned override', async () => {
      await storage.save(OVERRIDES_KEY, {
        version: 1,
        overrides: { atomColoring: false },
      });

      const autoSaveService = await createService(HOST_DEFAULTS);

      expect(autoSaveService.getSettings()).toEqual({
        ...getDefaultSettings(),
        ...HOST_DEFAULTS,
        atomColoring: false,
      });
    });

    it('keeps only legacy values that differ from the fork defaults', async () => {
      await storage.save(LEGACY_KEY, {
        ...getDefaultSettings(),
        atomColoring: false,
      });

      const autoSaveService = await createService(HOST_DEFAULTS);

      expect(await storage.load(OVERRIDES_KEY)).toEqual({
        version: 1,
        overrides: { atomColoring: false },
      });
      expect(autoSaveService.getSettings().showValenceWarnings).toBe(false);
      expect(autoSaveService.getSettings().atomColoring).toBe(false);
    });

    it('leaves the legacy key unchanged after migration and updates', async () => {
      const legacy = { ...getDefaultSettings(), atomColoring: false };
      await storage.save(LEGACY_KEY, legacy);

      const autoSaveService = await createService(HOST_DEFAULTS);
      await autoSaveService.updateSettings({ rotationStep: 30 });
      await autoSaveService.resetToDefaults();

      expect(await storage.load(LEGACY_KEY)).toEqual(legacy);
    });

    it('clears the overrides on reset and keeps the host defaults', async () => {
      const autoSaveService = await createService(HOST_DEFAULTS);
      await autoSaveService.updateSettings({
        atomColoring: false,
        showValenceWarnings: true,
      });

      const settings = await autoSaveService.resetToDefaults();

      expect(settings).toEqual({ ...getDefaultSettings(), ...HOST_DEFAULTS });
      expect(await storage.load(OVERRIDES_KEY)).toEqual({
        version: 1,
        overrides: {},
      });
    });

    it('records no override for a submit with no change', async () => {
      const autoSaveService = await createService(HOST_DEFAULTS);
      await autoSaveService.updateSettings({ atomColoring: false });

      await autoSaveService.updateSettings(autoSaveService.getSettings());

      expect(await storage.load(OVERRIDES_KEY)).toEqual({
        version: 1,
        overrides: { atomColoring: false },
      });
    });

    it('inherits a field again when the submitted value equals the inherited value', async () => {
      const autoSaveService = await createService(HOST_DEFAULTS);
      await autoSaveService.updateSettings({ showValenceWarnings: true });

      await autoSaveService.updateSettings({ showValenceWarnings: false });

      expect(await storage.load(OVERRIDES_KEY)).toEqual({
        version: 1,
        overrides: {},
      });
    });

    it('rebases the effective settings on a host default change and keeps the overrides', async () => {
      const autoSaveService = await createService();
      await autoSaveService.updateSettings({ atomColoring: false });
      const listener = jest.fn();
      autoSaveService.subscribe(listener);

      autoSaveService.setHostDefaults(HOST_DEFAULTS);

      expect(autoSaveService.getSettings()).toEqual({
        ...getDefaultSettings(),
        ...HOST_DEFAULTS,
        atomColoring: false,
      });
      expect(listener).toHaveBeenCalledTimes(1);
      expect(await storage.load(OVERRIDES_KEY)).toEqual({
        version: 1,
        overrides: { atomColoring: false },
      });
    });

    it('keeps an override of one host default set when a submit under another set does not change it', async () => {
      const firstService = await createService(HOST_DEFAULTS);
      await firstService.updateSettings({ showValenceWarnings: true });

      const secondService = await createService({});
      await secondService.updateSettings({
        ...secondService.getSettings(),
        atomColoring: false,
      });

      expect(await storage.load(OVERRIDES_KEY)).toEqual({
        version: 1,
        overrides: { showValenceWarnings: true, atomColoring: false },
      });
    });

    it('shares the overrides key across host default sets without persisting host defaults', async () => {
      const firstService = await createService(HOST_DEFAULTS);
      await firstService.updateSettings({ atomColoring: false });

      const secondService = await createService({});

      expect(secondService.getSettings()).toEqual({
        ...getDefaultSettings(),
        atomColoring: false,
      });
      expect(await storage.load(OVERRIDES_KEY)).toEqual({
        version: 1,
        overrides: { atomColoring: false },
      });
    });
  });
});
