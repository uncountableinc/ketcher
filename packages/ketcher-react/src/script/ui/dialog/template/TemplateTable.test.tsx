import { act, render, screen } from '@testing-library/react';
import { Component, type ReactNode } from 'react';
import {
  RenderStruct,
  Struct,
  Vec2,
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

class TestErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed ? (
      <div data-testid="render-error" />
    ) : (
      this.props.children
    );
  }
}

describe('TemplateTable', () => {
  let batchRequests: RenderBatchRequest[];
  let rejectBatch: (error: unknown) => void;

  beforeEach(() => {
    batchRequests = [];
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
  });

  it('mounts previews only from the chunks that the batch reports ready', () => {
    const templates = createTemplates(10);
    render(
      <TemplateTable
        templates={templates}
        selected={null}
        onSelect={jest.fn()}
      />,
    );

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

  it('shows generated previews without sending them to the batch', () => {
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

    expect(getPreviewStates()).toEqual(['false', 'true', 'false']);
    expect(batchRequests[0].structs).toEqual([
      templates[0].struct,
      templates[2].struct,
    ]);
  });

  it('starts the batch for every template once the previews are unavailable', () => {
    const templates = createTemplates(2);
    const view = render(
      <TemplateTable
        templates={templates}
        selected={null}
        onSelect={jest.fn()}
        libraryPreviews={{ status: 'loading' }}
      />,
    );

    expect(batchRequests).toHaveLength(0);

    view.rerender(
      <TemplateTable
        templates={templates}
        selected={null}
        onSelect={jest.fn()}
        libraryPreviews={{ status: 'unavailable' }}
      />,
    );

    expect(batchRequests).toHaveLength(1);
    expect(batchRequests[0].structs).toEqual(
      templates.map((template) => template.struct),
    );
  });

  it('aborts the batch when the templates change or the table unmounts', () => {
    const view = render(
      <TemplateTable
        templates={createTemplates(2)}
        selected={null}
        onSelect={jest.fn()}
      />,
    );
    view.rerender(
      <TemplateTable
        templates={createTemplates(3)}
        selected={null}
        onSelect={jest.fn()}
      />,
    );

    expect(batchRequests[0].signal.aborted).toBe(true);
    act(() => batchRequests[0].onChunk({ readyCount: 2 }));
    expect(getPreviewStates()).toEqual(Array(3).fill('false'));

    view.unmount();

    expect(batchRequests[1].signal.aborted).toBe(true);
  });

  it('passes a batch render error to the error boundary', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    render(
      <TestErrorBoundary>
        <TemplateTable
          templates={createTemplates(1)}
          selected={null}
          onSelect={jest.fn()}
        />
      </TestErrorBoundary>,
    );

    await act(async () => rejectBatch(new Error('render failed')));

    expect(screen.getByTestId('render-error')).toBeInTheDocument();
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
