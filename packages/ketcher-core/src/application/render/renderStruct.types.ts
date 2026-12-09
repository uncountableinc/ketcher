import type { Struct } from 'domain/entities/struct';
import type { RenderStructOptions } from './renderStruct';

export interface RenderBatchRequest {
  structs: readonly Struct[];
  options: RenderStructOptions;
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
