/**
 * In-memory storage adapter for settings
 * Useful for testing and environments without localStorage
 */

import type { ISettingsStorage } from './types';

export class MemoryStorageAdapter implements ISettingsStorage {
  private readonly storage: Map<string, unknown> = new Map();

  /**
   * Load settings from memory
   */
  async load(key: string): Promise<unknown> {
    return this.storage.get(key) ?? null;
  }

  /**
   * Save settings to memory
   */
  async save(key: string, value: unknown): Promise<void> {
    this.storage.set(key, globalThis.structuredClone(value));
  }

  /**
   * Clear settings from memory
   */
  async clear(key: string): Promise<void> {
    this.storage.delete(key);
  }

  /**
   * Memory storage is always available
   */
  isAvailable(): boolean {
    return true;
  }

  /**
   * Clear all stored settings (useful for tests)
   */
  clearAll(): void {
    this.storage.clear();
  }
}
