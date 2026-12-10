import { act, render, screen } from '@testing-library/react';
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
  let idleCallbacks: Array<() => void>;
  let requestIdleCallback: jest.Mock;

  beforeEach(() => {
    idleCallbacks = [];
    requestIdleCallback = jest.fn((callback: () => void) => {
      idleCallbacks.push(callback);
      return idleCallbacks.length;
    });

    Object.defineProperty(globalThis, 'requestIdleCallback', {
      configurable: true,
      value: requestIdleCallback,
    });
    Object.defineProperty(globalThis, 'cancelIdleCallback', {
      configurable: true,
      value: jest.fn(),
    });
  });

  afterEach(() => {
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
  });

  it('renders one mounted preview per idle tick', () => {
    render(
      <TemplateTable
        templates={createTemplates(10)}
        selected={null}
        onSelect={jest.fn()}
      />,
    );

    expect(getPreviewStates()).toEqual(Array(10).fill('false'));
    expect(requestIdleCallback).toHaveBeenCalledWith(expect.any(Function));

    act(() => {
      idleCallbacks.shift()?.();
      expect(idleCallbacks).toHaveLength(0);
    });

    expect(getPreviewStates().slice(0, 2)).toEqual(['true', 'false']);
    expect(requestIdleCallback).toHaveBeenCalledTimes(2);

    act(() => {
      idleCallbacks.shift()?.();
    });

    expect(getPreviewStates().slice(0, 3)).toEqual(['true', 'true', 'false']);
    expect(requestIdleCallback).toHaveBeenCalledTimes(3);
  });

  it('mounts rows within the scroll window', () => {
    render(
      <div data-template-scroll-root="true">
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
