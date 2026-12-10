jest.mock('application/render/raphaelRender', () => ({
  Render: jest.fn().mockImplementation(() => ({
    clientArea: { innerHTML: '<svg />' },
    ctab: { atoms: { forEach: jest.fn() } },
    paper: { canvas: { style: {} } },
    setMolecule: jest.fn(),
  })),
}));

const getManyMock = jest.fn();
const touchManyMock = jest.fn();

jest.mock('application/render/persistentRenderCache', () => ({
  PersistentRenderCache: jest.fn().mockImplementation(() => ({
    getMany: getManyMock,
    touchMany: touchManyMock,
  })),
}));

import fs from 'fs';
import path from 'path';
import { Struct } from 'domain/entities/struct';
import { KetSerializer } from 'domain/serializers';
import { RenderStruct } from 'application/render/renderStruct';
import { Render } from 'application/render/raphaelRender';

const renderMock = jest.mocked(Render);
const connectedMonomersKet = fs.readFileSync(
  path.join(
    __dirname,
    '../../../../../ketcher-autotests/tests/test-data/KET/two-monomers-connected-with-each-other.ket',
  ),
  'utf8',
);

describe('RenderStruct', () => {
  const originalPolymerMode = globalThis.isPolymerEditorTurnedOn;

  beforeEach(() => {
    renderMock.mockClear();
    globalThis.isPolymerEditorTurnedOn = false;
  });

  afterAll(() => {
    globalThis.isPolymerEditorTurnedOn = originalPolymerMode;
  });

  it('passes wrapper dimensions into micro-mode renders', () => {
    RenderStruct.render(document.createElement('div'), new Struct(), {
      cachePrefix: 'wrapper-dimensions',
      wrapperDimensions: { width: 98, height: 98 },
    });

    expect(renderMock.mock.calls[0][1]).toMatchObject({
      width: 98,
      height: 98,
    });
  });

  it('renders and caches two connected monomers loaded from KET', () => {
    const struct = new KetSerializer().deserialize(connectedMonomersKet);
    const firstWrapper = document.createElement('div');
    const secondWrapper = document.createElement('div');

    RenderStruct.render(firstWrapper, struct, {
      cachePrefix: 'connected-monomers',
    });
    RenderStruct.render(secondWrapper, struct, {
      cachePrefix: 'connected-monomers',
    });

    expect(renderMock).toHaveBeenCalledTimes(1);
    expect(renderMock.mock.results[0].value.setMolecule).toHaveBeenCalledTimes(
      1,
    );
    expect(secondWrapper.innerHTML).toBe('<svg></svg>');
  });

  it('keeps cache entries isolated by options and polymer mode', () => {
    const struct = new Struct();
    const cachePrefix = 'options-and-polymer';

    RenderStruct.render(document.createElement('div'), struct, {
      cachePrefix,
      autoScaleMargin: 1,
    });
    RenderStruct.render(document.createElement('div'), struct, {
      cachePrefix,
      autoScaleMargin: 2,
    });
    globalThis.isPolymerEditorTurnedOn = true;
    RenderStruct.render(document.createElement('div'), struct, { cachePrefix });

    expect(renderMock).toHaveBeenCalledTimes(3);
  });

  it('reuses a cached render after a structure rename', () => {
    const struct = new Struct();
    const cachePrefix = 'rename';

    struct.name = 'first';
    RenderStruct.render(document.createElement('div'), struct, { cachePrefix });
    struct.name = 'second';
    RenderStruct.render(document.createElement('div'), struct, { cachePrefix });

    expect(renderMock).toHaveBeenCalledTimes(1);
  });

  it('does not read or write the cache when needCache is false', () => {
    const struct = new Struct();
    const cachePrefix = 'need-cache';

    RenderStruct.render(document.createElement('div'), struct, {
      cachePrefix,
      needCache: false,
    });
    RenderStruct.render(document.createElement('div'), struct, {
      cachePrefix,
      needCache: false,
    });
    RenderStruct.render(document.createElement('div'), struct, { cachePrefix });
    RenderStruct.render(document.createElement('div'), struct, { cachePrefix });

    expect(renderMock).toHaveBeenCalledTimes(3);
  });

  it('evicts the oldest entry after 2,000 entries and promotes hits', () => {
    const struct = new Struct();

    for (let index = 0; index < 2000; index += 1) {
      RenderStruct.render(document.createElement('div'), struct, {
        cachePrefix: `eviction-${index}`,
      });
    }

    RenderStruct.render(document.createElement('div'), struct, {
      cachePrefix: 'eviction-0',
    });
    RenderStruct.render(document.createElement('div'), struct, {
      cachePrefix: 'eviction-2000',
    });
    RenderStruct.render(document.createElement('div'), struct, {
      cachePrefix: 'eviction-1',
    });

    expect(renderMock).toHaveBeenCalledTimes(2002);
  });

  describe('hydrateCache', () => {
    const options = {
      cachePrefix: 'hydrate',
      wrapperDimensions: { width: 98, height: 98 },
    };

    beforeEach(() => {
      getManyMock.mockReset();
      touchManyMock.mockReset();
    });

    it('reads missing keys once, fills memory, and touches the hits', async () => {
      getManyMock.mockImplementation(async (keys: string[]) => ({
        kind: 'ok',
        value: new Map([[keys[0], '<svg>stored</svg>']]),
      }));
      const struct = new Struct();
      const wrapper = document.createElement('div');

      const result = await RenderStruct.hydrateCache({
        structs: [struct, struct],
        options: { ...options, cachePrefix: 'hydrate-hit' },
        signal: new AbortController().signal,
      });
      RenderStruct.render(wrapper, struct, {
        ...options,
        cachePrefix: 'hydrate-hit',
      });

      expect(result).toEqual({ kind: 'hydrated', hitCount: 1, missCount: 0 });
      expect(getManyMock).toHaveBeenCalledTimes(1);
      expect(getManyMock.mock.calls[0][0]).toHaveLength(1);
      expect(touchManyMock).toHaveBeenCalledWith(getManyMock.mock.calls[0][0]);
      expect(wrapper.innerHTML).toBe('<svg>stored</svg>');
      expect(renderMock).not.toHaveBeenCalled();
    });

    it('reports disabled persistence without touching', async () => {
      getManyMock.mockResolvedValue({ kind: 'disabled', reason: 'timeout' });

      const result = await RenderStruct.hydrateCache({
        structs: [new Struct()],
        options: { ...options, cachePrefix: 'hydrate-disabled' },
        signal: new AbortController().signal,
      });

      expect(result).toEqual({
        kind: 'persistence-disabled',
        reason: 'timeout',
      });
      expect(touchManyMock).not.toHaveBeenCalled();
    });

    it('drops a late read after an abort', async () => {
      let finishRead: (value: unknown) => void = () => undefined;
      getManyMock.mockReturnValue(
        new Promise((resolve) => {
          finishRead = resolve;
        }),
      );
      const controller = new AbortController();
      const struct = new Struct();

      const pending = RenderStruct.hydrateCache({
        structs: [struct],
        options: { ...options, cachePrefix: 'hydrate-abort' },
        signal: controller.signal,
      });
      controller.abort();
      await expect(pending).resolves.toEqual({ kind: 'aborted' });
      finishRead({ kind: 'ok', value: new Map([['late', '<svg />']]) });
      RenderStruct.render(document.createElement('div'), struct, {
        ...options,
        cachePrefix: 'hydrate-abort',
      });

      expect(touchManyMock).not.toHaveBeenCalled();
      expect(renderMock).toHaveBeenCalledTimes(1);
    });
  });
});
