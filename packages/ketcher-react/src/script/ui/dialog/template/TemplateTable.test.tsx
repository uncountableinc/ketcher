import { act, fireEvent, render, screen } from '@testing-library/react';
import { Struct, Vec2 } from 'ketcher-core';
import TemplateTable, { type Template } from './TemplateTable';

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

const originalRequestIdleCallback = globalThis.requestIdleCallback;
const originalCancelIdleCallback = globalThis.cancelIdleCallback;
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

const getPreviewStates = () =>
  screen
    .getAllByTestId('template-item')
    .map((item) => item.getAttribute('data-preview'));

describe('TemplateTable', () => {
  let idleCallbacks: Array<{ id: number; callback: () => void }>;
  let requestIdleCallback: jest.Mock;
  let cancelIdleCallback: jest.Mock;
  let nextIdleCallbackId: number;

  beforeEach(() => {
    idleCallbacks = [];
    nextIdleCallbackId = 0;
    requestIdleCallback = jest.fn((callback: () => void) => {
      const id = ++nextIdleCallbackId;
      idleCallbacks.push({ id, callback });
      return id;
    });
    cancelIdleCallback = jest.fn((id: number) => {
      idleCallbacks = idleCallbacks.filter((entry) => entry.id !== id);
    });

    Object.defineProperty(globalThis, 'requestIdleCallback', {
      configurable: true,
      value: requestIdleCallback,
    });
    Object.defineProperty(globalThis, 'cancelIdleCallback', {
      configurable: true,
      value: cancelIdleCallback,
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (originalRequestIdleCallback) {
      Object.defineProperty(globalThis, 'requestIdleCallback', {
        configurable: true,
        value: originalRequestIdleCallback,
      });
    } else {
      Reflect.deleteProperty(globalThis, 'requestIdleCallback');
    }

    if (originalCancelIdleCallback) {
      Object.defineProperty(globalThis, 'cancelIdleCallback', {
        configurable: true,
        value: originalCancelIdleCallback,
      });
    } else {
      Reflect.deleteProperty(globalThis, 'cancelIdleCallback');
    }

    if (originalResizeObserver) {
      Object.defineProperty(globalThis, 'ResizeObserver', {
        configurable: true,
        value: originalResizeObserver,
      });
    } else {
      Reflect.deleteProperty(globalThis, 'ResizeObserver');
    }
  });

  it('renders one mounted preview per idle tick', () => {
    const templates = createTemplates(4);
    render(
      <div data-template-scroll-root="true">
        <TemplateTable
          templates={templates}
          selected={null}
          onSelect={jest.fn()}
        />
      </div>,
    );

    expect(getPreviewStates()).toEqual(Array(4).fill('false'));
    expect(requestIdleCallback).toHaveBeenCalledWith(expect.any(Function));

    act(() => {
      idleCallbacks.shift()?.callback();
    });

    expect(getPreviewStates().slice(0, 2)).toEqual(['true', 'false']);
    expect(idleCallbacks).toHaveLength(1);

    act(() => {
      idleCallbacks.shift()?.callback();
    });

    expect(getPreviewStates().slice(0, 3)).toEqual(['true', 'true', 'false']);
    expect(idleCallbacks).toHaveLength(1);
  });

  it('resets preview scheduling when the template collection changes', () => {
    const initialTemplates = createTemplates(4);
    const nextTemplates = createTemplates(4);
    const view = render(
      <TemplateTable
        templates={initialTemplates}
        selected={null}
        onSelect={jest.fn()}
      />,
    );

    act(() => {
      idleCallbacks.shift()?.callback();
    });
    expect(getPreviewStates()).toEqual(['true', 'false', 'false', 'false']);

    idleCallbacks.length = 0;
    view.rerender(
      <TemplateTable
        templates={nextTemplates}
        selected={null}
        onSelect={jest.fn()}
      />,
    );

    expect(getPreviewStates()).toEqual(['false', 'false', 'false', 'false']);
    expect(requestIdleCallback).toHaveBeenCalled();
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

  it('mounts every row without a scroll root', () => {
    render(
      <TemplateTable
        templates={createTemplates(9)}
        selected={null}
        onSelect={jest.fn()}
      />,
    );

    expect(screen.getAllByTestId('template-item')).toHaveLength(9);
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
