import type { Struct } from 'domain/entities/struct';
import type { PersistenceDisabledReason } from './persistentRenderCache';
import type { RenderStructOptions } from './renderStruct';

export type RenderBatchOptions = RenderStructOptions & {
  wrapperDimensions: Pick<DOMRectReadOnly, 'width' | 'height'>;
};

export interface RenderBatchRequest {
  structs: readonly Struct[];
  options: RenderBatchOptions;
  chunkSize: number;
  signal: AbortSignal;
  onChunk: (progress: RenderBatchProgress) => void;
}

export interface RenderBatchProgress {
  readyCount: number;
}

export type RenderBatchResult =
  | { kind: 'completed'; readyCount: number }
  | { kind: 'aborted'; readyCount: number };

export interface HydrateCacheRequest {
  structs: readonly Struct[];
  options: RenderBatchOptions;
  signal: AbortSignal;
}

export type HydrateCacheResult =
  | { kind: 'hydrated'; hitCount: number; missCount: number }
  | { kind: 'persistence-disabled'; reason: PersistenceDisabledReason }
  | { kind: 'aborted' };
