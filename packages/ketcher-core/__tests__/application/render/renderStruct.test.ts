jest.mock('application/render/raphaelRender', () => ({
  Render: jest.fn().mockImplementation(() => ({
    clientArea: { innerHTML: '<svg />' },
    ctab: { atoms: { forEach: jest.fn() } },
    paper: { canvas: { style: {} } },
    setMolecule: jest.fn(),
  })),
}));

jest.mock('application/render/batchedTextMetrics', () => ({
  ...jest.requireActual<typeof import('application/render/batchedTextMetrics')>(
    'application/render/batchedTextMetrics',
  ),
  enableBatchedTextMetrics: jest.fn(),
  measureUncachedTextSpecs: jest.fn(() => 0),
}));

import fs from 'fs';
import path from 'path';
import { Atom } from 'domain/entities/atom';
import { Struct } from 'domain/entities/struct';
import { Vec2 } from 'domain/entities/vec2';
import { KetSerializer } from 'domain/serializers';
import { RenderStruct } from 'application/render/renderStruct';
import { Render } from 'application/render/raphaelRender';
import {
  enableBatchedTextMetrics,
  measureUncachedTextSpecs,
} from 'application/render/batchedTextMetrics';
import type { RenderBatchRequest } from 'application/render/renderStruct.types';

const renderMock = jest.mocked(Render);
const enableBatchedTextMetricsMock = jest.mocked(enableBatchedTextMetrics);
const measureUncachedTextSpecsMock = jest.mocked(measureUncachedTextSpecs);

const createStructs = (count: number): Struct[] =>
  Array.from({ length: count }, (_, index) => {
    const struct = new Struct();
    struct.atoms.add(new Atom({ label: 'N', pp: new Vec2(index, 0) }));
    return struct;
  });

const createBatchRequest = (
  structs: Struct[],
  cachePrefix: string,
  overrides: Partial<RenderBatchRequest> = {},
): RenderBatchRequest => ({
  structs,
  options: { cachePrefix, wrapperDimensions: { width: 98, height: 98 } },
  chunkSize: 2,
  signal: new AbortController().signal,
  onChunk: jest.fn(),
  ...overrides,
});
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
    enableBatchedTextMetricsMock.mockClear();
    measureUncachedTextSpecsMock.mockClear();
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

  it('renders batch misses off-screen in ordered chunks after one metric pass', async () => {
    const request = createBatchRequest(createStructs(5), 'batch-chunks');

    await expect(RenderStruct.renderBatch(request)).resolves.toEqual({
      kind: 'completed',
      readyCount: 5,
    });

    expect(jest.mocked(request.onChunk).mock.calls).toEqual([
      [{ readyCount: 2 }],
      [{ readyCount: 4 }],
      [{ readyCount: 5 }],
    ]);
    expect(measureUncachedTextSpecsMock).toHaveBeenCalledTimes(1);
    expect(measureUncachedTextSpecsMock.mock.calls[0][0]).toEqual(
      expect.arrayContaining([expect.objectContaining({ text: 'N' })]),
    );
    expect(renderMock).toHaveBeenCalledTimes(5);
    renderMock.mock.calls.forEach(([wrapperElement, options]) => {
      expect(wrapperElement.isConnected).toBe(false);
      expect(options).toMatchObject({ width: 98, height: 98 });
    });
    expect(enableBatchedTextMetricsMock.mock.calls).toEqual(
      renderMock.mock.results.map(({ value }) => [value.paper]),
    );
  });

  it('serves batch output as cache hits to the batch and to render', async () => {
    const structs = createStructs(3);
    await RenderStruct.renderBatch(createBatchRequest(structs, 'batch-hits'));
    renderMock.mockClear();
    measureUncachedTextSpecsMock.mockClear();

    const request = createBatchRequest(structs, 'batch-hits');
    await RenderStruct.renderBatch(request);
    const wrapper = document.createElement('div');
    RenderStruct.render(wrapper, structs[0], request.options);

    expect(renderMock).not.toHaveBeenCalled();
    expect(measureUncachedTextSpecsMock).not.toHaveBeenCalled();
    expect(jest.mocked(request.onChunk)).toHaveBeenCalledTimes(2);
    expect(wrapper.innerHTML).toBe('<svg></svg>');
  });

  it('stops before the next chunk after an abort', async () => {
    const controller = new AbortController();
    const onChunk = jest.fn(() => controller.abort());
    const request = createBatchRequest(createStructs(5), 'batch-abort', {
      signal: controller.signal,
      onChunk,
    });

    await expect(RenderStruct.renderBatch(request)).resolves.toEqual({
      kind: 'aborted',
      readyCount: 2,
    });
    expect(onChunk).toHaveBeenCalledTimes(1);
    expect(renderMock).toHaveBeenCalledTimes(2);
  });

  it('does no work for a signal that is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const request = createBatchRequest(createStructs(2), 'batch-pre-abort', {
      signal: controller.signal,
    });

    await expect(RenderStruct.renderBatch(request)).resolves.toEqual({
      kind: 'aborted',
      readyCount: 0,
    });
    expect(measureUncachedTextSpecsMock).not.toHaveBeenCalled();
    expect(renderMock).not.toHaveBeenCalled();
    expect(request.onChunk).not.toHaveBeenCalled();
  });

  it('rejects with the error of a failed render', async () => {
    const error = new Error('render failed');
    renderMock.mockImplementationOnce(() => {
      throw error;
    });

    await expect(
      RenderStruct.renderBatch(
        createBatchRequest(createStructs(1), 'batch-error'),
      ),
    ).rejects.toBe(error);
  });
});
