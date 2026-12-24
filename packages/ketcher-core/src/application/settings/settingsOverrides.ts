/**
 * Explicit user overrides of Ketcher settings.
 * Effective settings are the fork defaults, then the host defaults, then the
 * explicit user overrides. Only the overrides are persisted.
 */

import isEqual from 'lodash/isEqual';
import type { DeepPartial, Settings } from './types';
import { getDefaultSettings } from './schema';
import { SettingsMigration } from './SettingsMigration';

export const SETTINGS_OVERRIDES_VERSION = 1;

export type SettingsOverrides = DeepPartial<Settings>;

export interface StoredSettingsOverrides {
  readonly version: typeof SETTINGS_OVERRIDES_VERSION;
  readonly overrides: SettingsOverrides;
}

type SettingsRecord = Record<string, unknown>;

function isPlainObject(value: unknown): value is SettingsRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Deep merge settings objects. Arrays replace each other, and an undefined
 * source value keeps the target value.
 */
export function mergeSettings(
  target: SettingsRecord,
  source: SettingsRecord,
): SettingsRecord {
  const result = { ...target };

  for (const key of Object.keys(source)) {
    const sourceValue = source[key];
    const targetValue = result[key];

    if (sourceValue === undefined) {
      continue;
    }

    result[key] =
      isPlainObject(sourceValue) && isPlainObject(targetValue)
        ? mergeSettings(targetValue, sourceValue)
        : sourceValue;
  }

  return result;
}

/**
 * Fork defaults with the host defaults applied, before any user override
 */
export function buildInheritedSettings(
  hostDefaults: SettingsOverrides,
): Settings {
  return mergeSettings(
    getDefaultSettings() as unknown as SettingsRecord,
    hostDefaults as SettingsRecord,
  ) as unknown as Settings;
}

/**
 * Fork defaults, then host defaults, then explicit user overrides
 */
export function buildEffectiveSettings(
  hostDefaults: SettingsOverrides,
  overrides: SettingsOverrides,
): Settings {
  return mergeSettings(
    buildInheritedSettings(hostDefaults) as unknown as SettingsRecord,
    overrides as SettingsRecord,
  ) as unknown as Settings;
}

/**
 * Read the overrides of a stored versioned object.
 * Returns null when the value is not a versioned overrides object.
 */
export function parseStoredSettingsOverrides(
  stored: unknown,
): SettingsOverrides | null {
  if (
    !isPlainObject(stored) ||
    stored.version !== SETTINGS_OVERRIDES_VERSION ||
    !isPlainObject(stored.overrides)
  ) {
    return null;
  }

  return stored.overrides as SettingsOverrides;
}

export function toStoredSettingsOverrides(
  overrides: SettingsOverrides,
): StoredSettingsOverrides {
  return { version: SETTINGS_OVERRIDES_VERSION, overrides };
}

/**
 * Convert a legacy full settings blob to overrides.
 * Values equal to the fork defaults are inherited, so they are not kept.
 */
export function migrateLegacySettings(legacy: unknown): SettingsOverrides {
  const migrated = SettingsMigration.migrate(legacy) as SettingsRecord;
  const defaults = getDefaultSettings() as unknown as SettingsRecord;
  const overrides: SettingsRecord = {};

  for (const key of Object.keys(migrated)) {
    const value = migrated[key];
    if (value !== undefined && !isEqual(value, defaults[key])) {
      overrides[key] = value;
    }
  }

  // In 2.25 default bondLength was set to 2.1 by mistake.
  // Current code reset it to 40px
  if (overrides.bondLength === 2.1 && migrated.bondLengthUnit === 'px') {
    delete overrides.bondLength;
  }

  return overrides as SettingsOverrides;
}

/**
 * Apply submitted settings to the current overrides.
 * A field that equals the effective value keeps its current state, a changed
 * field that equals the inherited value inherits again, and any other field
 * becomes an override.
 */
export function applySubmittedSettings(
  overrides: SettingsOverrides,
  hostDefaults: SettingsOverrides,
  submitted: SettingsOverrides,
): SettingsOverrides {
  const inherited = buildInheritedSettings(
    hostDefaults,
  ) as unknown as SettingsRecord;
  const effective = buildEffectiveSettings(
    hostDefaults,
    overrides,
  ) as unknown as SettingsRecord;
  const result: SettingsRecord = { ...(overrides as SettingsRecord) };

  for (const key of Object.keys(submitted)) {
    const submittedValue = (submitted as SettingsRecord)[key];
    if (submittedValue === undefined) {
      continue;
    }

    const effectiveValue = effective[key];
    const nextValue =
      isPlainObject(submittedValue) && isPlainObject(effectiveValue)
        ? mergeSettings(effectiveValue, submittedValue)
        : submittedValue;

    if (isEqual(nextValue, effectiveValue)) {
      continue;
    }

    if (isEqual(nextValue, inherited[key])) {
      delete result[key];
    } else {
      result[key] = nextValue;
    }
  }

  return result as SettingsOverrides;
}
