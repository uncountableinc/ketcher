/**
 * Settings module exports
 * Centralized settings management for Ketcher
 */

// Types and interfaces
export type {
  Settings,
  ValenceMode,
  ValidationResult,
  ValidationError,
  SettingsListener,
  Unsubscribe,
  SettingsServiceOptions,
  ISettingsStorage,
  ISettingsValidator,
  DeepPartial,
} from './types';

export { SettingsValidationError } from './types';

export type { ISettingsService } from './ISettingsService';

// Main service
export { SettingsService } from './SettingsService';

// Storage adapters
export { LocalStorageAdapter } from './LocalStorageAdapter';
export { MemoryStorageAdapter } from './MemoryStorageAdapter';

// Validator
export { SchemaValidator } from './SchemaValidator';

// Migration
export { SettingsMigration } from './SettingsMigration';

// Schema and defaults
export { getDefaultSettings, PRESETS, SCHEMA } from './schema';

// User overrides
export {
  SETTINGS_OVERRIDES_VERSION,
  applySubmittedSettings,
  buildEffectiveSettings,
  buildInheritedSettings,
  migrateLegacySettings,
  parseStoredSettingsOverrides,
  toStoredSettingsOverrides,
} from './settingsOverrides';
export type {
  SettingsOverrides,
  StoredSettingsOverrides,
} from './settingsOverrides';

// Format adapters
export {
  normalizeSettingsForCore,
  normalizeSettingsForForm,
} from './settingsFormatters';
export type {
  SettingsFormValue,
  NormalizeSettingsFromCoreOptions,
} from './settingsFormatters';
