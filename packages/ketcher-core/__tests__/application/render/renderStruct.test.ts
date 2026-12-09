jest.mock('application/render/raphaelRender', () => ({
  Render: jest.fn().mockImplementation(() => ({
    clientArea: { innerHTML: '<svg />' },
    ctab: { atoms: { forEach: jest.fn() } },
    paper: { canvas: { style: {} } },
    setMolecule: jest.fn(),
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
});
