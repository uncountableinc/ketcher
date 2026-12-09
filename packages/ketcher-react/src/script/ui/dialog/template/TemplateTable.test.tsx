import { act, render, screen } from '@testing-library/react';
import { Struct, Vec2 } from 'ketcher-core';
import TemplateTable, { type Template } from './TemplateTable';

jest.mock('./TemplateItem', () => ({
  __esModule: true,
  default: ({
    shouldRenderPreview,
    renderOptions,
  }: {
    shouldRenderPreview: boolean;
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

  it('schedules the next preview batch after the current batch commits', () => {
    render(
      <TemplateTable
        templates={createTemplates(10)}
        selected={null}
        onSelect={jest.fn()}
      />,
    );

    expect(getPreviewStates()).toEqual([
      'true',
      'true',
      'true',
      'true',
      'false',
      'false',
      'false',
      'false',
      'false',
      'false',
    ]);
    expect(requestIdleCallback).toHaveBeenCalledWith(expect.any(Function), {
      timeout: 100,
    });

    act(() => {
      idleCallbacks.shift()?.();
      expect(idleCallbacks).toHaveLength(0);
    });

    expect(getPreviewStates().slice(0, 8)).toEqual([
      'true',
      'true',
      'true',
      'true',
      'true',
      'true',
      'true',
      'true',
    ]);
    expect(requestIdleCallback).toHaveBeenCalledTimes(2);

    act(() => {
      idleCallbacks.shift()?.();
    });

    expect(getPreviewStates()).toEqual(Array(10).fill('true'));
    expect(requestIdleCallback).toHaveBeenCalledTimes(2);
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
