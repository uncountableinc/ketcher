import type { RenderBatchOptions, RenderStructOptions } from 'ketcher-core';

const TEMPLATE_TILE_DIMENSIONS = { width: 98, height: 98 };

export function getTemplateRenderOptions(
  renderOptions?: RenderStructOptions,
): RenderBatchOptions {
  const {
    offset: _offset,
    externalZoomScale: _externalZoomScale,
    ...stableRenderOptions
  } = renderOptions ?? {};

  return {
    ...stableRenderOptions,
    autoScaleMargin: 10,
    cachePrefix: 'templates',
    downScale: true,
    wrapperDimensions: TEMPLATE_TILE_DIMENSIONS,
    zoom: 1,
  };
}
