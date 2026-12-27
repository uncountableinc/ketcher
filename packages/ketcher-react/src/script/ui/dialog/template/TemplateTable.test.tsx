import { act, fireEvent, render, screen } from '@testing-library/react';
import {
  KetcherLogger,
  RenderStruct,
  Struct,
  Vec2,
  type HydrateCacheRequest,
  type HydrateCacheResult,
  type RenderBatchRequest,
  type RenderBatchResult,
} from 'ketcher-core';
import TemplateTable, { type Template } from './TemplateTable';
import {
  getLibraryPreviewSource,
  type LibraryPreviews,
} from './libraryPreviews';
import { getTemplateRenderOptions } from './templateRenderOptions';

jest.mock('./libraryPreviews', () => ({
  ...jest.requireActual<typeof import('./libraryPreviews')>(
    './libraryPreviews',
  ),
  getLibraryPreviewSource: jest.fn(),
}));

jest.mock('./TemplateItem', () => ({
  __esModule: true,
  default: ({
    shouldRenderPreview,
    renderOptions,
    libraryPreviews,
  }: {
    shouldRenderPreview: boolean;
    libraryPreviews?: { status: string };
    renderOptions?: Parameters<
      typeof import('./templateRenderOptions').getTemplateRenderOptions
    >[0];
  }) => {
    const { getTemplateRenderOptions } = jest.requireActual<
      typeof import('./templateRenderOptions')
    >('./templateRenderOptions');

    return (
      <div
        data-testid="template-item"
        data-preview={shouldRenderPreview ? 'true' : 'false'}
        data-library-previews={libraryPreviews?.status}
        data-render-options={
          renderOptions
            ? JSON.stringify(getTemplateRenderOptions(renderOptions))
            : undefined
        }
      />
    );
  },
}));

const originalResizeObserver = globalThis.ResizeObserver;

const createTemplates = (count: number): Template[] =>
  Array.from({ length: count }, (_, index) => {
    const struct = new Struct();
    struct.name = `template-${index}`;

    return {
      struct,
      props: {
        atomid: 0,
        bondid: 0,
        group: 'User Templates',
        name: struct.name,
      },
    };
  });

const flushHydration = () => act(async () => undefined);

const getPreviewStates = () =>
  screen
    .getAllByTestId('template-item')
    .map((item) => item.getAttribute('data-preview'));

describe('TemplateTable', () => {
  let batchRequests: RenderBatchRequest[];
  let hydrateRequests: HydrateCacheRequest[];
  let resolveHydration: (result: HydrateCacheResult) => void;
  let holdHydration: boolean;
  let rejectBatch: (error: unknown) => void;

  beforeEach(() => {
    batchRequests = [];
    hydrateRequests = [];
    holdHydration = false;
    jest.spyOn(RenderStruct, 'hydrateCache').mockImplementation((request) => {
      hydrateRequests.push(request);
      return new Promise<HydrateCacheResult>((resolve) => {
        resolveHydration = resolve;
        if (!holdHydration) {
          resolve({ kind: 'hydrated', hitCount: 0, missCount: 0 });
        }
      });
    });
    jest.spyOn(RenderStruct, 'renderBatch').mockImplementation((request) => {
      batchRequests.push(request);
      return new Promise<RenderBatchResult>((_resolve, reject) => {
        rejectBatch = reject;
      });
    });
    jest.mocked(getLibraryPreviewSource).mockReturnValue(undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (originalResizeObserver) {
      Object.defineProperty(globalThis, 'ResizeObserver', {
        configurable: true,
        value: originalResizeObserver,
      });
    } else {
      Reflect.deleteProperty(globalThis, 'ResizeObserver');
    }
  });

  it('mounts previews only from the chunks that the batch reports ready', async () => {
    const templates = createTemplates(10);
    render(
      <TemplateTable
        templates={templates}
        selected={null}
        onSelect={jest.fn()}
      />,
    );
    await flushHydration();

    expect(getPreviewStates()).toEqual(Array(10).fill('false'));
    expect(batchRequests).toHaveLength(1);
    expect(batchRequests[0]).toMatchObject({
      chunkSize: 24,
      options: getTemplateRenderOptions(undefined),
      structs: templates.map((template) => template.struct),
    });

    act(() => batchRequests[0].onChunk({ readyCount: 4 }));

    expect(getPreviewStates()).toEqual([
      ...Array(4).fill('true'),
      ...Array(6).fill('false'),
    ]);
  });

  it('shows generated previews without sending them to hydration or the batch', async () => {
    const templates = createTemplates(3);
    jest
      .mocked(getLibraryPreviewSource)
      .mockImplementation((_libraryPreviews, item) =>
        item === templates[1] ? 'data:image/svg+xml,' : undefined,
      );

    render(
      <TemplateTable
        templates={templates}
        selected={null}
        onSelect={jest.fn()}
        libraryPreviews={{
          status: 'loaded',
          libraryPreviews: {} as LibraryPreviews,
        }}
      />,
    );
    await flushHydration();

    expect(getPreviewStates()).toEqual(['false', 'true', 'false']);
    expect(hydrateRequests[0].structs).toEqual([
      templates[0].struct,
      templates[2].struct,
    ]);
    expect(batchRequests[0].structs).toEqual([
      templates[0].struct,
      templates[2].struct,
    ]);
  });

  it('starts hydration and the batch for every template once the previews are unavailable', async () => {
    const templates = createTemplates(2);
    const view = render(
      <TemplateTable
        templates={templates}
        selected={null}
        onSelect={jest.fn()}
        libraryPreviews={{ status: 'loading' }}
      />,
    );
    await flushHydration();

    expect(batchRequests).toHaveLength(0);

    view.rerender(
      <TemplateTable
        templates={templates}
        selected={null}
        onSelect={jest.fn()}
        libraryPreviews={{ status: 'unavailable' }}
      />,
    );
    await flushHydration();

    expect(hydrateRequests).toHaveLength(1);
    expect(batchRequests).toHaveLength(1);
    expect(batchRequests[0].structs).toEqual(
      templates.map((template) => template.struct),
    );
  });

  it('aborts the batch when the templates change or the table unmounts', async () => {
    const view = render(
      <TemplateTable
        templates={createTemplates(2)}
        selected={null}
        onSelect={jest.fn()}
      />,
    );
    await flushHydration();
    view.rerender(
      <TemplateTable
        templates={createTemplates(3)}
        selected={null}
        onSelect={jest.fn()}
      />,
    );
    await flushHydration();

    expect(batchRequests[0].signal.aborted).toBe(true);
    act(() => batchRequests[0].onChunk({ readyCount: 2 }));
    expect(getPreviewStates()).toEqual(Array(3).fill('false'));

    view.unmount();

    expect(batchRequests[1].signal.aborted).toBe(true);
  });

  it('logs a batch render error and falls back to per-tile rendering', async () => {
    const logError = jest
      .spyOn(KetcherLogger, 'error')
      .mockImplementation(() => undefined);
    render(
      <TemplateTable
        templates={createTemplates(1)}
        selected={null}
        onSelect={jest.fn()}
      />,
    );
    await flushHydration();
    const renderError = new Error('render failed');

    await act(async () => rejectBatch(renderError));

    expect(logError).toHaveBeenCalledWith(
      'TemplateTable.tsx::renderBatch',
      renderError,
    );
    expect(getPreviewStates()).toEqual(['true']);
  });

  it('waits for hydration before it starts the batch', async () => {
    holdHydration = true;
    const templates = createTemplates(2);
    render(
      <TemplateTable
        templates={templates}
        selected={null}
        onSelect={jest.fn()}
      />,
    );
    await flushHydration();

    expect(hydrateRequests).toHaveLength(1);
    expect(hydrateRequests[0]).toMatchObject({
      options: getTemplateRenderOptions(undefined),
      structs: templates.map((template) => template.struct),
    });
    expect(batchRequests).toHaveLength(0);

    await act(async () =>
      resolveHydration({ kind: 'hydrated', hitCount: 1, missCount: 1 }),
    );

    expect(batchRequests).toHaveLength(1);
    expect(batchRequests[0].structs).toBe(hydrateRequests[0].structs);
    expect(batchRequests[0].signal).toBe(hydrateRequests[0].signal);
  });

  it('starts no batch when the table unmounts before hydration finishes', async () => {
    holdHydration = true;
    const view = render(
      <TemplateTable
        templates={createTemplates(2)}
        selected={null}
        onSelect={jest.fn()}
      />,
    );
    await flushHydration();
    view.unmount();

    expect(hydrateRequests[0].signal.aborted).toBe(true);
    await act(async () =>
      resolveHydration({ kind: 'hydrated', hitCount: 2, missCount: 0 }),
    );

    expect(batchRequests).toHaveLength(0);
  });

  it('mounts rows within the scroll window', () => {
    render(
      <div data-template-scroll-root="true" data-testid="template-scroll-root">
        <TemplateTable
          templates={createTemplates(100)}
          selected={null}
          onSelect={jest.fn()}
        />
      </div>,
    );

    expect(screen.getAllByTestId('template-item')).toHaveLength(12);
    expect(screen.getByTestId('templates-modal')).toHaveStyle({
      height: '3675px',
    });
  });

  it('mounts rows from the table offset within the scroll root', () => {
    render(
      <div data-template-scroll-root="true" data-testid="template-scroll-root">
        <TemplateTable
          templates={createTemplates(100)}
          selected={null}
          onSelect={jest.fn()}
        />
      </div>,
    );

    const scrollRoot = screen.getByTestId('template-scroll-root');
    const table = screen.getByTestId('templates-modal');
    Object.defineProperty(scrollRoot, 'scrollTop', {
      configurable: true,
      value: 1000,
    });
    Object.defineProperty(scrollRoot, 'clientHeight', {
      configurable: true,
      value: 300,
    });
    jest
      .spyOn(scrollRoot, 'getBoundingClientRect')
      .mockReturnValue({ top: 100 } as DOMRect);
    jest
      .spyOn(table, 'getBoundingClientRect')
      .mockReturnValue({ top: 200 } as DOMRect);

    act(() => {
      fireEvent.scroll(scrollRoot);
    });

    expect(screen.getAllByTestId('template-item')).toHaveLength(20);
  });

  it('updates mounted rows when the scroll-root content resizes', () => {
    const resizeCallbacks: ResizeObserverCallback[] = [];
    Object.defineProperty(globalThis, 'ResizeObserver', {
      configurable: true,
      value: jest
        .fn()
        .mockImplementation((callback: ResizeObserverCallback) => {
          resizeCallbacks.push(callback);
          return { disconnect: jest.fn(), observe: jest.fn() };
        }),
    });

    render(
      <div data-template-scroll-root="true" data-testid="template-scroll-root">
        <TemplateTable
          templates={createTemplates(100)}
          selected={null}
          onSelect={jest.fn()}
        />
      </div>,
    );

    const scrollRoot = screen.getByTestId('template-scroll-root');
    const table = screen.getByTestId('templates-modal');
    Object.defineProperty(scrollRoot, 'scrollTop', {
      configurable: true,
      value: 1000,
    });
    Object.defineProperty(scrollRoot, 'clientHeight', {
      configurable: true,
      value: 300,
    });
    jest
      .spyOn(scrollRoot, 'getBoundingClientRect')
      .mockReturnValue({ top: 100 } as DOMRect);
    const tableRect = jest
      .spyOn(table, 'getBoundingClientRect')
      .mockReturnValue({ top: 200 } as DOMRect);

    act(() => {
      fireEvent.scroll(scrollRoot);
    });
    expect(screen.getAllByTestId('template-item')).toHaveLength(20);
    expect(resizeCallbacks).toHaveLength(1);

    tableRect.mockReturnValue({ top: 900 } as DOMRect);
    act(() => {
      resizeCallbacks[0]?.([], {} as ResizeObserver);
    });

    expect(screen.queryAllByTestId('template-item')).toHaveLength(0);
  });

  it('passes the library preview state to each template item', () => {
    render(
      <TemplateTable
        templates={createTemplates(2)}
        selected={null}
        onSelect={jest.fn()}
        libraryPreviews={{ status: 'unavailable' }}
      />,
    );

    expect(
      screen
        .getAllByTestId('template-item')
        .map((item) => item.getAttribute('data-library-previews')),
    ).toEqual(['unavailable', 'unavailable']);
  });

  it('keeps the tile render contract stable when editor viewport options change', () => {
    const view = render(
      <TemplateTable
        templates={createTemplates(1)}
        selected={null}
        onSelect={jest.fn()}
        renderOptions={{
          externalZoomScale: 2,
          offset: new Vec2(1, 2),
          zoom: 2,
        }}
      />,
    );

    const getRenderOptions = () =>
      JSON.parse(
        screen
          .getByTestId('template-item')
          .getAttribute('data-render-options') ?? '',
      );

    const initialRenderOptions = getRenderOptions();
    expect(initialRenderOptions).toMatchObject({
      autoScaleMargin: 10,
      cachePrefix: 'templates',
      downScale: true,
      wrapperDimensions: { height: 98, width: 98 },
      zoom: 1,
    });
    expect(initialRenderOptions).not.toHaveProperty('offset');
    expect(initialRenderOptions).not.toHaveProperty('externalZoomScale');

    view.rerender(
      <TemplateTable
        templates={createTemplates(1)}
        selected={null}
        onSelect={jest.fn()}
        renderOptions={{
          externalZoomScale: 4,
          offset: new Vec2(3, 4),
          zoom: 4,
        }}
      />,
    );

    expect(getRenderOptions()).toEqual(initialRenderOptions);
  });
});
