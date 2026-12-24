/**
 * Settings service implementation
 * Centralized settings management with validation, persistence, and reactive updates
 */

import { EventEmitter } from 'events';
import type { ISettingsService } from './ISettingsService';
import {
  SettingsValidationError,
  type Settings,
  type DeepPartial,
  type ValidationResult,
  type SettingsListener,
  type Unsubscribe,
  type SettingsServiceOptions,
  type ISettingsStorage,
  type ISettingsValidator,
} from './types';
import { PRESETS } from './schema';
import { LocalStorageAdapter } from './LocalStorageAdapter';
import { SchemaValidator } from './SchemaValidator';
import {
  applySubmittedSettings,
  buildEffectiveSettings,
  migrateLegacySettings,
  parseStoredSettingsOverrides,
  toStoredSettingsOverrides,
} from './settingsOverrides';
import {
  KETCHER_SAVED_OPTIONS_KEY,
  KETCHER_SETTINGS_OVERRIDES_KEY,
  KetcherLogger,
  SettingsManager,
} from 'utilities';

/**
 * Default storage key for the versioned user overrides
 */
const DEFAULT_STORAGE_KEY = KETCHER_SETTINGS_OVERRIDES_KEY;

/**
 * SettingsService implementation
 * Provides centralized, validated, and persistent settings management
 *
 * SINGLETON PATTERN - TEMPORARY WORKAROUND
 *
 * This class implements a singleton pattern to address the following issues:
 *
 * 1. React 18 Strict Mode in development causes components to mount → unmount → remount,
 *    which creates multiple Ketcher instances and multiple SettingsService instances.
 *    The second instance overwrites window.ketcher, causing settings sync issues.
 *
 * 2. Redux state in ketcher-react stores settings separately from SettingsService.
 *    When Settings dialog opens, it reads from Redux state which may be out of sync.
 *    The saveSettings() action uses window.ketcher.settingsService, but if multiple
 *    instances exist, they don't share subscribers or in-memory state.
 *
 * 3. Small molecules and macromolecules modes both access window.ketcher.settingsService,
 *    expecting them to be the same instance for settings to sync properly.
 *
 * WARNING: This singleton pattern prevents creating multiple independent SettingsService
 * instances with separate settings (e.g., for multi-editor scenarios). This should be
 * refactored in the future by:
 * - Fixing React component lifecycle to prevent double initialization
 * - Making Redux state fully synchronized with SettingsService via proper subscription
 * - Or removing Redux state dependency entirely and using SettingsService directly
 * - Supporting multiple SettingsService instances with isolated or shared settings as needed
 *
 * TODO: Remove this singleton and implement proper multi-instance support
 */
export class SettingsService implements ISettingsService {
  private static instance: SettingsService | null = null;

  private settings: Settings;
  private overrides: DeepPartial<Settings> = {};
  private readonly storage: ISettingsStorage;
  private readonly validator: ISettingsValidator;
  private readonly emitter: EventEmitter;
  private readonly storageKey: string;
  private readonly autoSave: boolean;
  private initialized = false;

  /**
   * Get the singleton instance of SettingsService.
   * Creates a new instance if one doesn't exist.
   *
   * @param options - Configuration options (only used when creating the first instance)
   * @returns The singleton SettingsService instance
   */
  static async getInstance(
    options: SettingsServiceOptions = {},
  ): Promise<SettingsService> {
    const instance = this.instance ?? new SettingsService(options);
    this.instance = instance;
    if (!instance.initialized) {
      await instance.init();
    }
    return instance;
  }

  /**
   * Reset the singleton instance.
   * This is primarily for testing purposes or when you need to force
   * recreation of the settings service (e.g., after logout, context switch).
   * Use with caution as this will affect all code using SettingsService.getInstance().
   */
  static resetInstance(): void {
    SettingsService.instance = null;
  }

  /**
   * Private constructor to enforce singleton pattern.
   * Use SettingsService.getInstance() instead.
   */
  private constructor(options: SettingsServiceOptions = {}) {
    this.storage = options.storage || new LocalStorageAdapter();
    this.validator = options.validator || new SchemaValidator();
    this.storageKey = options.storageKey || DEFAULT_STORAGE_KEY;
    this.autoSave = options.autoSave ?? true;
    this.emitter = new EventEmitter();

    if (options.defaults) {
      SettingsManager.setHostDefaultOptions(options.defaults);
    }

    // Initialize with defaults (will be overwritten by init())
    this.settings = buildEffectiveSettings(
      SettingsManager.getHostDefaultOptions(),
      {},
    );
  }

  /**
   * Initialize the service
   * Loads the user overrides from storage, migrates the legacy full settings
   * blob one time, and validates the effective settings
   */
  async init(): Promise<void> {
    if (this.initialized) {
      return;
    }

    try {
      const overrides = await this.loadOverrides();
      const merged = buildEffectiveSettings(
        SettingsManager.getHostDefaultOptions(),
        overrides,
      );

      const validation = this.validator.validate(merged);
      if (validation.valid) {
        this.overrides = overrides;
        this.settings = merged;
      } else {
        KetcherLogger.warn(
          'Invalid settings in storage, using defaults',
          validation.errors,
        );
        // Keep settings from constructor (includes host defaults if provided)
      }

      this.initialized = true;
      this.syncDomainLayerSettings();
    } catch (error) {
      KetcherLogger.error(
        '[SettingsService] Failed to initialize settings:',
        error,
      );
      // Keep settings from constructor (includes custom defaults if provided)
      this.initialized = true;
      this.syncDomainLayerSettings();
    }
  }

  /**
   * Get current settings (immutable)
   */
  getSettings(): Settings {
    this.assertInitialized();
    return this.freeze(this.settings);
  }

  /**
   * Update settings (deep merge, validates, persists, emits event)
   * Returns updated settings on success
   * Throws SettingsValidationError if validation fails
   */
  async updateSettings(partial: DeepPartial<Settings>): Promise<Settings> {
    this.assertInitialized();

    // 1. Validate partial
    const validation = this.validator.validatePartial(partial);
    if (!validation.valid) {
      throw new SettingsValidationError(validation.errors || []);
    }

    // 2. Record the changed fields as user overrides
    const hostDefaults = SettingsManager.getHostDefaultOptions();
    const overrides = applySubmittedSettings(
      this.overrides,
      hostDefaults,
      partial,
    );
    const updated = buildEffectiveSettings(hostDefaults, overrides);

    // 3. Validate complete settings
    const fullValidation = this.validator.validate(updated);
    if (!fullValidation.valid) {
      throw new SettingsValidationError(fullValidation.errors || []);
    }

    return this.applyOverrides(overrides);
  }

  /**
   * Reset to default settings: clear the user overrides, so the fork
   * defaults and the host defaults apply
   */
  async resetToDefaults(): Promise<Settings> {
    this.assertInitialized();
    return this.applyOverrides({});
  }

  /**
   * Replace the host defaults that sit between the fork defaults and the
   * user overrides. Host defaults are never persisted.
   * Throws SettingsValidationError if validation fails
   */
  setHostDefaults(defaults: DeepPartial<Settings>): void {
    const validation = this.validator.validatePartial(defaults);
    if (!validation.valid) {
      throw new SettingsValidationError(validation.errors || []);
    }

    SettingsManager.setHostDefaultOptions(defaults);
    this.settings = buildEffectiveSettings(defaults, this.overrides);
    this.syncDomainLayerSettings();
    this.emitter.emit('settings:changed', this.freeze(this.settings));
  }

  /**
   * Load a preset
   */
  async loadPreset(name: string): Promise<Settings> {
    this.assertInitialized();

    const preset = PRESETS[name];
    if (!preset) {
      throw new Error(`Unknown preset: ${name}`);
    }

    return this.updateSettings(preset);
  }

  /**
   * Get available preset names
   */
  getAvailablePresets(): string[] {
    return Object.keys(PRESETS);
  }

  /**
   * Validate settings without applying
   */
  validateSettings(settings: Partial<Settings>): ValidationResult {
    return this.validator.validate(settings);
  }

  /**
   * Export settings as JSON string
   */
  exportSettings(): string {
    this.assertInitialized();
    return JSON.stringify(this.settings, null, 2);
  }

  /**
   * Import settings from JSON string
   */
  async importSettings(json: string): Promise<Settings> {
    this.assertInitialized();

    try {
      const parsed = JSON.parse(json);
      return this.updateSettings(parsed);
    } catch (error) {
      throw new Error(
        `Failed to import settings: ${(error as Error).message}`,
        {
          cause: error,
        },
      );
    }
  }

  /**
   * Subscribe to settings changes
   * Returns unsubscribe function
   */
  subscribe(listener: SettingsListener): Unsubscribe {
    this.emitter.on('settings:changed', listener);
    return () => {
      this.emitter.off('settings:changed', listener);
    };
  }

  /**
   * Get the settings schema (for UI generation, documentation)
   */
  getSchema(): Record<string, DeepPartial<Settings>> {
    return PRESETS;
  }

  /**
   * Load the user overrides. When the overrides key is absent, migrate the
   * legacy full settings blob one time and leave the legacy key unchanged.
   */
  private async loadOverrides(): Promise<DeepPartial<Settings>> {
    const storedOverrides = parseStoredSettingsOverrides(
      await this.storage.load(this.storageKey),
    );
    if (storedOverrides) {
      return storedOverrides;
    }

    const migratedOverrides = migrateLegacySettings(
      await this.storage.load(KETCHER_SAVED_OPTIONS_KEY),
    );
    if (this.autoSave) {
      await this.storage.save(
        this.storageKey,
        toStoredSettingsOverrides(migratedOverrides),
      );
    }
    return migratedOverrides;
  }

  /**
   * Apply new user overrides, persist only the overrides, and emit the
   * effective settings
   */
  private async applyOverrides(
    overrides: DeepPartial<Settings>,
  ): Promise<Settings> {
    this.overrides = overrides;
    this.settings = buildEffectiveSettings(
      SettingsManager.getHostDefaultOptions(),
      overrides,
    );
    this.syncDomainLayerSettings();

    if (this.autoSave) {
      try {
        await this.storage.save(
          this.storageKey,
          toStoredSettingsOverrides(this.overrides),
        );
      } catch (error) {
        KetcherLogger.error(
          '[SettingsService] Failed to persist settings:',
          error,
        );
      }
    }

    this.emitter.emit('settings:changed', this.freeze(this.settings));

    return this.getSettings();
  }

  /**
   * Deep freeze object to make it immutable
   */
  private freeze<T>(obj: T): T {
    return globalThis.structuredClone(obj);
  }

  /**
   * Assert that service is initialized
   */
  private assertInitialized(): void {
    if (!this.initialized) {
      throw new Error('SettingsService not initialized. Call init() first.');
    }
  }

  /**
   * Mirror settings that are consumed directly by the domain layer
   * (`ketcher-core` entities that have no dependency on `SettingsService`)
   * into `SettingsManager`. Called whenever `this.settings` is (re)loaded
   * or updated, so e.g. `Atom.calcValence` can read the current
   * `valence-mode` synchronously without needing settings threaded through
   * every call site.
   */
  private syncDomainLayerSettings(): void {
    SettingsManager.valenceMode = this.settings['valence-mode'];
  }
}
