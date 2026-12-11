const DATABASE_NAME = 'ketcher-render-cache';
const DATABASE_VERSION = 1;
const PREVIEW_STORE = 'svg_previews';
const META_STORE = 'meta';
const LAST_ACCESSED_INDEX = 'by_last_accessed';
const META_ID = 'meta';

export const PERSISTENT_RENDER_CACHE_LIMITS = {
  maxEntries: 2000,
  maxTotalBytes: 16 * 1024 * 1024,
  maxEntryBytes: 256 * 1024,
  openTimeoutMs: 1000,
  transactionTimeoutMs: 150,
};

export type PersistentRenderCacheLimits = typeof PERSISTENT_RENDER_CACHE_LIMITS;

export type PersistenceDisabledReason =
  'unavailable' | 'timeout' | 'operational-error';

export type PersistentCacheResult<Value> =
  | { kind: 'ok'; value: Value }
  | { kind: 'disabled'; reason: PersistenceDisabledReason };

export interface PersistentRenderCacheEntry {
  key: string;
  svg: string;
}

export interface PersistentRenderCacheOptions {
  factory: IDBFactory | undefined;
  version: string;
  now?: () => number;
  limits?: PersistentRenderCacheLimits;
}

interface PreviewRecord {
  key: string;
  svg: string;
  byteSize: number;
  lastAccessed: number;
}

interface MetaRecord {
  id: typeof META_ID;
  version: string;
  entryCount: number;
  totalBytes: number;
}

type TransactionMode = 'readonly' | 'readwrite';

type TransactionBody<Value> = (transaction: IDBTransaction) => () => Value;

const ok = <Value>(value: Value): PersistentCacheResult<Value> => ({
  kind: 'ok',
  value,
});

const disabled = <Value>(
  reason: PersistenceDisabledReason,
): PersistentCacheResult<Value> => ({ kind: 'disabled', reason });

function runTransaction<Value>(
  database: IDBDatabase,
  storeNames: string[],
  mode: TransactionMode,
  body: TransactionBody<Value>,
): Promise<PersistentCacheResult<Value>> {
  return new Promise((resolve) => {
    try {
      const transaction = database.transaction(storeNames, mode);
      const read = body(transaction);
      transaction.oncomplete = () => resolve(ok(read()));
      transaction.onerror = () => resolve(disabled('operational-error'));
      transaction.onabort = () => resolve(disabled('operational-error'));
    } catch {
      resolve(disabled('operational-error'));
    }
  });
}

function withTimeout<Value>(
  operation: Promise<PersistentCacheResult<Value>>,
  timeoutMs: number,
): Promise<PersistentCacheResult<Value>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<PersistentCacheResult<Value>>((resolve) => {
    timer = setTimeout(() => resolve(disabled('timeout')), timeoutMs);
  });
  return Promise.race([operation, timeout]).finally(() => clearTimeout(timer));
}

function withinLimits(meta: MetaRecord, limits: PersistentRenderCacheLimits) {
  return (
    meta.entryCount <= limits.maxEntries &&
    meta.totalBytes <= limits.maxTotalBytes
  );
}

function evictOldest(
  previews: IDBObjectStore,
  meta: MetaRecord,
  limits: PersistentRenderCacheLimits,
  done: () => void,
) {
  if (withinLimits(meta, limits)) {
    done();
    return;
  }
  const cursorRequest = previews.index(LAST_ACCESSED_INDEX).openCursor();
  cursorRequest.onsuccess = () => {
    const cursor = cursorRequest.result;
    if (!cursor || withinLimits(meta, limits)) {
      done();
      return;
    }
    const record: PreviewRecord = cursor.value;
    cursor.delete();
    meta.entryCount -= 1;
    meta.totalBytes -= record.byteSize;
    cursor.continue();
  };
}

export class PersistentRenderCache {
  private database: Promise<PersistentCacheResult<IDBDatabase>> | undefined;
  private disabledReason: PersistenceDisabledReason | undefined;
  private readonly now: () => number;
  private readonly limits: PersistentRenderCacheLimits;

  constructor(private readonly options: PersistentRenderCacheOptions) {
    this.now = options.now ?? Date.now;
    this.limits = options.limits ?? PERSISTENT_RENDER_CACHE_LIMITS;
  }

  getMany(keys: string[]): Promise<PersistentCacheResult<Map<string, string>>> {
    return this.run([PREVIEW_STORE], 'readonly', (transaction) => {
      const previews = transaction.objectStore(PREVIEW_STORE);
      const hits = new Map<string, string>();
      new Set(keys).forEach((key) => {
        const request = previews.get(key);
        request.onsuccess = () => {
          const record: PreviewRecord | undefined = request.result;
          if (record) hits.set(key, record.svg);
        };
      });
      return () => hits;
    });
  }

  touchMany(keys: string[]): Promise<PersistentCacheResult<void>> {
    return this.run([PREVIEW_STORE], 'readwrite', (transaction) => {
      const previews = transaction.objectStore(PREVIEW_STORE);
      const touchedAt = this.now();
      new Set(keys).forEach((key) => {
        const request = previews.get(key);
        request.onsuccess = () => {
          const record: PreviewRecord | undefined = request.result;
          if (record) previews.put({ ...record, lastAccessed: touchedAt });
        };
      });
      return () => undefined;
    });
  }

  putMany(
    entries: PersistentRenderCacheEntry[],
  ): Promise<PersistentCacheResult<void>> {
    const writtenAt = this.now();
    const records = new Map<string, PreviewRecord>();
    entries.forEach(({ key, svg }) => {
      const byteSize = svg.length * 2;
      if (byteSize <= this.limits.maxEntryBytes) {
        records.set(key, { key, svg, byteSize, lastAccessed: writtenAt });
      }
    });
    return this.run([PREVIEW_STORE, META_STORE], 'readwrite', (transaction) => {
      const previews = transaction.objectStore(PREVIEW_STORE);
      const metaStore = transaction.objectStore(META_STORE);
      const metaRequest = metaStore.get(META_ID);
      metaRequest.onsuccess = () => {
        const meta: MetaRecord = metaRequest.result;
        let pending = records.size;
        records.forEach((record) => {
          const existing = previews.get(record.key);
          existing.onsuccess = () => {
            const previous: PreviewRecord | undefined = existing.result;
            if (previous) {
              meta.entryCount -= 1;
              meta.totalBytes -= previous.byteSize;
            }
            previews.put(record);
            meta.entryCount += 1;
            meta.totalBytes += record.byteSize;
            pending -= 1;
            if (pending === 0) {
              evictOldest(previews, meta, this.limits, () =>
                metaStore.put(meta),
              );
            }
          };
        });
      };
      return () => undefined;
    });
  }

  private async run<Value>(
    storeNames: string[],
    mode: TransactionMode,
    body: TransactionBody<Value>,
  ): Promise<PersistentCacheResult<Value>> {
    if (this.disabledReason) return disabled(this.disabledReason);
    const database = await this.openDatabase();
    if (database.kind === 'disabled') {
      this.disabledReason = database.reason;
      return disabled(database.reason);
    }
    const result = await withTimeout(
      runTransaction(database.value, storeNames, mode, body),
      this.limits.transactionTimeoutMs,
    );
    if (result.kind === 'disabled' && result.reason !== 'timeout') {
      this.disabledReason = result.reason;
    }
    return result;
  }

  private openDatabase(): Promise<PersistentCacheResult<IDBDatabase>> {
    this.database ??= withTimeout(
      this.requestDatabase().then((database) =>
        database.kind === 'ok'
          ? this.clearOnVersionChange(database.value)
          : database,
      ),
      this.limits.openTimeoutMs,
    );
    return this.database;
  }

  private requestDatabase(): Promise<PersistentCacheResult<IDBDatabase>> {
    const factory = this.options.factory;
    if (!factory) return Promise.resolve(disabled('unavailable'));
    return new Promise((resolve) => {
      try {
        const request = factory.open(DATABASE_NAME, DATABASE_VERSION);
        request.onupgradeneeded = () => {
          const database = request.result;
          database
            .createObjectStore(PREVIEW_STORE, { keyPath: 'key' })
            .createIndex(LAST_ACCESSED_INDEX, 'lastAccessed');
          database.createObjectStore(META_STORE, { keyPath: 'id' });
        };
        request.onsuccess = () => resolve(ok(request.result));
        request.onerror = () => resolve(disabled('operational-error'));
        request.onblocked = () => resolve(disabled('operational-error'));
      } catch {
        resolve(disabled('unavailable'));
      }
    });
  }

  private clearOnVersionChange(
    database: IDBDatabase,
  ): Promise<PersistentCacheResult<IDBDatabase>> {
    const version = this.options.version;
    const stores = [PREVIEW_STORE, META_STORE];
    return runTransaction(database, stores, 'readwrite', (transaction) => {
      const metaStore = transaction.objectStore(META_STORE);
      const metaRequest = metaStore.get(META_ID);
      metaRequest.onsuccess = () => {
        const meta: MetaRecord | undefined = metaRequest.result;
        if (meta?.version === version) return;
        transaction.objectStore(PREVIEW_STORE).clear();
        const freshMeta: MetaRecord = {
          id: META_ID,
          version,
          entryCount: 0,
          totalBytes: 0,
        };
        metaStore.put(freshMeta);
      };
      return () => database;
    });
  }
}
