import {
  PERSISTENT_RENDER_CACHE_LIMITS,
  PersistentRenderCache,
  PersistentRenderCacheLimits,
} from 'application/render/persistentRenderCache';

type FakeRecord = { [field: string]: unknown; lastAccessed?: number };
type FakeRequest = { result: unknown; onsuccess: (() => void) | null };
type FakeStore = { keyPath: string; records: Map<unknown, FakeRecord> };

function createFakeFactory({
  failTransactions = false,
  hangOpen = false,
  openDelayMs = 0,
  hangTransactionMode = '',
} = {}) {
  const stores = new Map<string, FakeStore>();
  const log = { opens: 0, transactions: [] as string[] };

  function createTransaction(mode: string) {
    log.transactions.push(mode);
    let pending = 0;
    const transaction = {
      oncomplete: null as (() => void) | null,
      onerror: null as (() => void) | null,
      onabort: null as (() => void) | null,
      objectStore: (name: string) => storeApi(stores.get(name) as FakeStore),
    };
    const settle = (request: FakeRequest, run: () => unknown) => {
      pending += 1;
      queueMicrotask(() => {
        request.result = run();
        request.onsuccess?.();
        pending -= 1;
        if (pending === 0) queueMicrotask(() => pending || finish());
      });
      return request;
    };
    const finish = () => {
      if (mode === hangTransactionMode) return;
      if (failTransactions) transaction.onerror?.();
      else transaction.oncomplete?.();
    };
    const request = (run: () => unknown) =>
      settle({ result: undefined, onsuccess: null }, run);
    const storeApi = ({ keyPath, records }: FakeStore) => ({
      get: (key: string) => request(() => records.get(key)),
      put: (value: FakeRecord) =>
        request(() => records.set(value[keyPath], value)),
      clear: () => request(() => records.clear()),
      index: () => ({
        openCursor: () => {
          const ordered = [...records.values()].sort(
            (a, b) => (a.lastAccessed ?? 0) - (b.lastAccessed ?? 0),
          );
          let position = 0;
          const cursorRequest: FakeRequest = { result: null, onsuccess: null };
          const cursorAt = () =>
            position < ordered.length
              ? {
                  value: ordered[position],
                  delete: () => records.delete(ordered[position][keyPath]),
                  continue: () => {
                    position += 1;
                    settle(cursorRequest, cursorAt);
                  },
                }
              : null;
          return settle(cursorRequest, cursorAt);
        },
      }),
    });
    queueMicrotask(() => pending || finish());
    return transaction;
  }

  const database = {
    createObjectStore: (name: string, { keyPath }: { keyPath: string }) => {
      stores.set(name, { keyPath, records: new Map() });
      return { createIndex: () => undefined };
    },
    transaction: (_names: string[], mode: string) => createTransaction(mode),
  };
  const factory = {
    open: () => {
      log.opens += 1;
      const openRequest = {
        result: database,
        onupgradeneeded: null as (() => void) | null,
        onsuccess: null as (() => void) | null,
      };
      const succeed = () => {
        if (stores.size === 0) openRequest.onupgradeneeded?.();
        openRequest.onsuccess?.();
      };
      if (hangOpen) return openRequest;
      if (openDelayMs > 0) setTimeout(succeed, openDelayMs);
      else queueMicrotask(succeed);
      return openRequest;
    },
  };
  return { factory: factory as unknown as IDBFactory, stores, log };
}

function createCache(
  factory: IDBFactory | undefined,
  {
    version = 'v1',
    maxEntries = 2000,
    timeouts = {},
  }: {
    version?: string;
    maxEntries?: number;
    timeouts?: Partial<PersistentRenderCacheLimits>;
  } = {},
) {
  let clock = 0;
  return new PersistentRenderCache({
    factory,
    version,
    now: () => (clock += 1),
    limits: { ...PERSISTENT_RENDER_CACHE_LIMITS, maxEntries, ...timeouts },
  });
}

function seedPreview(stores: Map<string, FakeStore>, key: string) {
  stores.get('svg_previews')?.records.set(key, {
    key,
    svg: `<svg>${key}</svg>`,
    byteSize: 24,
    lastAccessed: 0,
  });
}

const entry = (key: string) => ({ key, svg: `<svg>${key}</svg>` });

describe('PersistentRenderCache', () => {
  it('disables the session when indexedDB is missing', async () => {
    const cache = createCache(undefined);

    await expect(cache.getMany(['a'])).resolves.toEqual({
      kind: 'disabled',
      reason: 'unavailable',
    });
  });

  it('reads hits and touches only existing records', async () => {
    const { factory, stores, log } = createFakeFactory();
    const cache = createCache(factory);
    await cache.getMany([]);
    seedPreview(stores, 'a');
    seedPreview(stores, 'b');

    const hits = await cache.getMany(['a', 'b', 'c', 'a']);
    await cache.touchMany(['a', 'missing']);

    expect(hits).toEqual({
      kind: 'ok',
      value: new Map([
        ['a', '<svg>a</svg>'],
        ['b', '<svg>b</svg>'],
      ]),
    });
    const previews = stores.get('svg_previews')?.records;
    expect(previews?.get('a')?.lastAccessed).toBe(1);
    expect(previews?.has('missing')).toBe(false);
    expect(log.transactions).toEqual([
      'readwrite',
      'readonly',
      'readonly',
      'readwrite',
    ]);
  });

  it('clears both stores when the cache version changes', async () => {
    const { factory, stores } = createFakeFactory();
    await createCache(factory, { version: 'v1' }).getMany([]);
    seedPreview(stores, 'a');

    const hits = await createCache(factory, { version: 'v2' }).getMany(['a']);

    expect(hits).toEqual({ kind: 'ok', value: new Map() });
    expect(stores.get('meta')?.records.get('meta')).toEqual({
      id: 'meta',
      version: 'v2',
      entryCount: 0,
      totalBytes: 0,
    });
  });

  it('disables the session after an open timeout without opening again', async () => {
    jest.useFakeTimers();
    const { factory, log } = createFakeFactory({ hangOpen: true });
    const cache = createCache(factory);

    const pending = cache.getMany(['a']);
    jest.advanceTimersByTime(PERSISTENT_RENDER_CACHE_LIMITS.openTimeoutMs);
    await expect(pending).resolves.toEqual({
      kind: 'disabled',
      reason: 'timeout',
    });
    await expect(cache.touchMany(['a'])).resolves.toEqual({
      kind: 'disabled',
      reason: 'timeout',
    });
    expect(log.opens).toBe(1);
    jest.useRealTimers();
  });

  it('keeps the session enabled when the open outlasts the transaction timeout', async () => {
    const { factory } = createFakeFactory({ openDelayMs: 20 });
    const cache = createCache(factory, {
      timeouts: { transactionTimeoutMs: 5 },
    });

    await expect(cache.getMany(['a'])).resolves.toEqual({
      kind: 'ok',
      value: new Map(),
    });
    await expect(cache.touchMany(['a'])).resolves.toEqual({
      kind: 'ok',
      value: undefined,
    });
  });

  it('keeps the session enabled after a transaction timeout', async () => {
    const { factory, log } = createFakeFactory({
      hangTransactionMode: 'readonly',
    });
    const cache = createCache(factory, {
      timeouts: { transactionTimeoutMs: 5 },
    });

    await expect(cache.getMany(['a'])).resolves.toEqual({
      kind: 'disabled',
      reason: 'timeout',
    });
    await expect(cache.touchMany(['a'])).resolves.toEqual({
      kind: 'ok',
      value: undefined,
    });
    expect(log.transactions).toEqual(['readwrite', 'readonly', 'readwrite']);
  });

  it('disables the session after a transaction error', async () => {
    const { factory, log } = createFakeFactory({ failTransactions: true });
    const cache = createCache(factory);

    await expect(cache.getMany(['a'])).resolves.toEqual({
      kind: 'disabled',
      reason: 'operational-error',
    });
    await cache.touchMany(['a']);

    expect(log.transactions).toEqual(['readwrite']);
  });
  it('replaces entries and keeps meta in step with the records', async () => {
    const { factory, stores, log } = createFakeFactory();
    const cache = createCache(factory);

    await cache.putMany([entry('a'), entry('b'), entry('a')]);
    await cache.putMany([entry('a')]);

    expect(stores.get('meta')?.records.get('meta')).toMatchObject({
      entryCount: 2,
      totalBytes: 2 * entry('a').svg.length * 2,
    });
    expect(log.transactions).toEqual(['readwrite', 'readwrite', 'readwrite']);
  });

  it('evicts the least recently accessed records over the entry cap', async () => {
    const { factory, stores } = createFakeFactory();
    const cache = createCache(factory, { maxEntries: 2 });

    await cache.putMany([entry('a'), entry('b')]);
    await cache.touchMany(['a']);
    await cache.putMany([entry('c')]);

    expect([...(stores.get('svg_previews')?.records.keys() ?? [])]).toEqual([
      'a',
      'c',
    ]);
    expect(stores.get('meta')?.records.get('meta')).toMatchObject({
      entryCount: 2,
    });
  });

  it('skips entries over the single entry size cap', async () => {
    const { factory, stores } = createFakeFactory();
    const cache = createCache(factory);
    const maxLength = PERSISTENT_RENDER_CACHE_LIMITS.maxEntryBytes / 2;

    await cache.putMany([{ key: 'large', svg: 'x'.repeat(maxLength + 1) }]);

    expect(stores.get('svg_previews')?.records.size).toBe(0);
  });
});
