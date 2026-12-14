import type { Struct } from 'domain/entities/struct';
import { Vec2 } from 'domain/entities/vec2';
import { getOrThrow } from '../../utilities';
import defaultOptions from './options';
import { Render } from './raphaelRender';
import { getRenderCacheKey, RENDER_CACHE_VERSION } from './renderCacheKey';
import {
  PersistentRenderCache,
  type PersistentRenderCacheEntry,
} from './persistentRenderCache';
import type {
  HydrateCacheRequest,
  HydrateCacheResult,
  RenderBatchRequest,
  RenderBatchResult,
} from './renderStruct.types';
import type { RenderOptions } from './render.types';
import type ReAtom from './restruct/reatom';
import { Coordinates } from 'application/editor/shared/coordinates';
import {
  enableBatchedTextMetrics,
  measureUncachedTextSpecs,
  type TextMetricSpec,
} from './batchedTextMetrics';
import { collectStructTextSpecs } from './collectStructTextSpecs';

/**
 * Is used to improve search and opening tab performance in Template Dialog
 * Rendering a lot of structures causes great delay
 */
export type RenderStructOptions = Partial<RenderOptions> & {
  cachePrefix?: string;
  needCache?: boolean;
  wrapperDimensions?: Pick<DOMRectReadOnly, 'width' | 'height'>;
};

type WrapperDimensions = Pick<DOMRectReadOnly, 'width' | 'height'>;

interface RenderSettings {
  cacheKey: string | undefined;
  extendedOptions: Partial<RenderOptions>;
  wrapperDimensions?: WrapperDimensions;
}

interface PreparedRender {
  struct: Struct;
  drawOptions: Partial<RenderOptions>;
}

const RENDER_CACHE_LIMIT = 2000;
const MIN_ATTACHMENT_POINT_SIZE = 8;
const attachmentPointRegExp = /^R[1-8]$/;

class RenderCache {
  private readonly entries = new Map<string, string>();

  get(key: string): string | undefined {
    const value = this.entries.get(key);
    if (value === undefined) {
      return undefined;
    }

    this.entries.delete(key);
    this.entries.set(key, value);
    return value;
  }

  set(key: string, value: string): void {
    this.entries.delete(key);
    this.entries.set(key, value);

    if (this.entries.size > RENDER_CACHE_LIMIT) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey !== undefined) {
        this.entries.delete(oldestKey);
      }
    }
  }
}

const renderCache = new RenderCache();
let persistentRenderCache: PersistentRenderCache | undefined;

function getPersistentRenderCache(): PersistentRenderCache {
  persistentRenderCache ??= new PersistentRenderCache({
    factory: globalThis.indexedDB,
    version: RENDER_CACHE_VERSION,
  });
  return persistentRenderCache;
}

export class RenderStruct {
  /**
   * for S-Groups we want to show expanded structure
   * without brackets
   */
  static prepareStruct(struct: Struct) {
    if (struct.sgroups.size > 0) {
      const newStruct = struct.clone();
      convertAllSGroupAttachmentPointsToRGroupAttachmentPoints(newStruct);
      if (!newStruct.sgroups.get(0)?.isSuperatomWithoutLabel) {
        newStruct.sgroups.delete(0);
      }
      return newStruct;
    }
    return struct;
  }

  static removeSmallAttachmentPointLabelsInModal(
    render: Render,
    options: RenderStructOptions = {},
  ) {
    if (!options.labelInMonomerConnectionsModal) {
      return;
    }

    render.ctab.atoms.forEach((atom: ReAtom) => {
      if (!atom.label) {
        return;
      }
      const isAttachmentPointAtom = attachmentPointRegExp.test(atom.label.text);

      if (!isAttachmentPointAtom) {
        return;
      }

      const isSmall =
        atom.label.path.node.getBoundingClientRect().width <
        MIN_ATTACHMENT_POINT_SIZE;

      if (isSmall) {
        atom.label.path.node.remove();
      }
    });
  }

  static render(
    wrapperElement: HTMLElement | null,
    struct: Struct | null,
    options: RenderStructOptions = {},
  ) {
    if (wrapperElement && struct) {
      const settings = this.getRenderSettings(struct, options);
      const cachedSvg =
        settings.cacheKey === undefined
          ? undefined
          : renderCache.get(settings.cacheKey);

      if (cachedSvg !== undefined) {
        wrapperElement.innerHTML = cachedSvg;
        return;
      }

      // Use pre-calculated wrapper dimensions if provided to avoid forced reflow
      // This is critical for batch rendering scenarios (e.g., template tables)
      // where getBoundingClientRect() would be called multiple times per frame
      const wrapperElementBoundingRect = settings.wrapperDimensions || {
        width: wrapperElement.getBoundingClientRect().width,
        height: wrapperElement.getBoundingClientRect().height,
      };
      const prepared = this.prepareRender(
        struct,
        settings.extendedOptions,
        wrapperElementBoundingRect,
      );
      this.drawPreparedRender(
        wrapperElement,
        prepared,
        settings.cacheKey,
        options,
        false,
      );
    }
  }

  static async renderBatch(
    request: RenderBatchRequest,
  ): Promise<RenderBatchResult> {
    const { structs, options, chunkSize, signal, onChunk } = request;
    if (!Number.isInteger(chunkSize) || chunkSize < 1) {
      throw new RangeError(`Invalid render batch chunk size: ${chunkSize}`);
    }
    if (signal.aborted) {
      return { kind: 'aborted', readyCount: 0 };
    }

    const settingsList = structs.map((struct) =>
      this.getRenderSettings(struct, options),
    );
    const preparedByIndex = new Map<number, PreparedRender>();
    const preparedKeys = new Set<string>();
    settingsList.forEach(({ cacheKey, extendedOptions }, index) => {
      if (cacheKey !== undefined) {
        if (
          preparedKeys.has(cacheKey) ||
          renderCache.get(cacheKey) !== undefined
        ) {
          return;
        }
        preparedKeys.add(cacheKey);
      }
      const prepared = this.prepareRender(
        structs[index],
        extendedOptions,
        options.wrapperDimensions,
      );
      prepared.drawOptions.width ??= options.wrapperDimensions.width;
      prepared.drawOptions.height ??= options.wrapperDimensions.height;
      preparedByIndex.set(index, prepared);
    });

    if (preparedByIndex.size > 0) {
      const specs: TextMetricSpec[] = [];
      preparedByIndex.forEach(({ struct, drawOptions }) => {
        specs.push(
          ...collectStructTextSpecs(struct, defaultOptions(drawOptions)),
        );
      });
      measureUncachedTextSpecs(specs);
    }

    let readyCount = 0;
    while (readyCount < structs.length) {
      if (readyCount > 0) {
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      if (signal.aborted) {
        return { kind: 'aborted', readyCount };
      }
      const chunkEnd = Math.min(readyCount + chunkSize, structs.length);
      const chunkEntries: PersistentRenderCacheEntry[] = [];
      for (let index = readyCount; index < chunkEnd; index += 1) {
        const prepared = preparedByIndex.get(index);
        const { cacheKey } = settingsList[index];
        if (
          prepared === undefined ||
          (cacheKey !== undefined && renderCache.get(cacheKey) !== undefined)
        ) {
          continue;
        }
        const svg = this.drawPreparedRender(
          document.createElement('div'),
          prepared,
          cacheKey,
          options,
          true,
        );
        if (cacheKey !== undefined) {
          chunkEntries.push({ key: cacheKey, svg });
        }
      }
      if (chunkEntries.length > 0) {
        void getPersistentRenderCache().putMany(chunkEntries);
      }
      readyCount = chunkEnd;
      onChunk({ readyCount });
    }

    return { kind: 'completed', readyCount };
  }

  static async hydrateCache(
    request: HydrateCacheRequest,
  ): Promise<HydrateCacheResult> {
    const { structs, options, signal } = request;
    if (signal.aborted) {
      return { kind: 'aborted' };
    }

    const missingKeys = new Set<string>();
    structs.forEach((struct) => {
      const { cacheKey } = this.getRenderSettings(struct, options);
      if (cacheKey !== undefined && renderCache.get(cacheKey) === undefined) {
        missingKeys.add(cacheKey);
      }
    });
    if (missingKeys.size === 0) {
      return { kind: 'hydrated', hitCount: 0, missCount: 0 };
    }

    const persistentCache = getPersistentRenderCache();
    let onAbort: () => void = () => undefined;
    const aborted = new Promise<{ kind: 'aborted' }>((resolve) => {
      onAbort = () => resolve({ kind: 'aborted' });
      signal.addEventListener('abort', onAbort, { once: true });
    });
    const result = await Promise.race([
      persistentCache.getMany([...missingKeys]),
      aborted,
    ]);
    signal.removeEventListener('abort', onAbort);

    if (result.kind === 'aborted' || signal.aborted) {
      return { kind: 'aborted' };
    }
    if (result.kind === 'disabled') {
      return { kind: 'persistence-disabled', reason: result.reason };
    }

    const hits = result.value;
    hits.forEach((svg, key) => renderCache.set(key, svg));
    if (hits.size > 0) {
      void persistentCache.touchMany([...hits.keys()]);
    }
    return {
      kind: 'hydrated',
      hitCount: hits.size,
      missCount: missingKeys.size - hits.size,
    };
  }

  private static getRenderSettings(
    struct: Struct,
    options: RenderStructOptions,
  ): RenderSettings {
    const {
      cachePrefix = '',
      needCache: shouldCache = true,
      wrapperDimensions,
      ...renderOptions
    } = options;

    const extendedOptions: Partial<RenderOptions> = {
      autoScale: true,
      ...renderOptions,
      ...(!globalThis.isPolymerEditorTurnedOn && wrapperDimensions
        ? {
            width: wrapperDimensions.width,
            height: wrapperDimensions.height,
          }
        : {}),
    };
    const cacheKey = shouldCache
      ? getRenderCacheKey(struct, cachePrefix, defaultOptions(extendedOptions))
      : undefined;

    return { cacheKey, extendedOptions, wrapperDimensions };
  }

  private static prepareRender(
    struct: Struct,
    extendedOptions: Partial<RenderOptions>,
    wrapperElementBoundingRect: WrapperDimensions,
  ): PreparedRender {
    const preparedStruct = this.prepareStruct(struct.clone());
    preparedStruct.initHalfBonds();
    preparedStruct.initNeighbors();
    preparedStruct.setImplicitHydrogen();
    preparedStruct.markFragments();
    const structureSize = preparedStruct.getCoordBoundingBox();
    const structureSizeInPixels = Coordinates.modelToCanvas(
      new Vec2(
        structureSize.max.x - structureSize.min.x,
        structureSize.max.y - structureSize.min.y,
      ),
    );

    const isStructureLessThanWrapper =
      structureSizeInPixels.x < wrapperElementBoundingRect.width &&
      structureSizeInPixels.y < wrapperElementBoundingRect.height;
    const structureRectangleSize = Math.max(
      structureSizeInPixels.x,
      structureSizeInPixels.y,
    );
    const svgSize = isStructureLessThanWrapper
      ? Math.min(
          structureRectangleSize,
          wrapperElementBoundingRect.width,
          wrapperElementBoundingRect.height,
        )
      : undefined;
    const drawOptions: Partial<RenderOptions> = { ...extendedOptions };
    if (globalThis.isPolymerEditorTurnedOn) {
      drawOptions.fontsz = 30;
      drawOptions.fontszsub = 20;
      drawOptions.width = svgSize;
      drawOptions.height = svgSize;
    }

    return { struct: preparedStruct, drawOptions };
  }

  private static drawPreparedRender(
    wrapperElement: HTMLElement,
    { struct, drawOptions }: PreparedRender,
    cacheKey: string | undefined,
    options: RenderStructOptions,
    useBatchedTextMetrics: boolean,
  ): string {
    const rnd = new Render(wrapperElement, drawOptions);
    if (useBatchedTextMetrics) {
      enableBatchedTextMetrics(rnd.paper);
    }

    if (!globalThis.isPolymerEditorTurnedOn) {
      struct.rescale();
    }

    rnd.setMolecule(struct);

    if (globalThis.isPolymerEditorTurnedOn) {
      // Raphael sets overflow:hidden as an inline style on the SVG element,
      // which clips bond strokes at the bounding-box edge and makes them
      // appear thinner than bonds in the interior. Override it so strokes
      // can paint the few pixels beyond the viewBox that they need.
      (rnd.paper.canvas as SVGSVGElement).style.overflow = 'visible';
    }

    this.removeSmallAttachmentPointLabelsInModal(rnd, options);

    const svg = rnd.clientArea.innerHTML;
    if (cacheKey !== undefined) {
      renderCache.set(cacheKey, svg);
    }
    return svg;
  }
}

/**
 * Why?
 * We need somehow display sgroup attachment points (tooltips, preview, templates),
 * But due to current rendering approach for sgroups (ungrouping sgroups)
 * - we have to use RGroup attachment points on atoms for this purposes
 */
function convertAllSGroupAttachmentPointsToRGroupAttachmentPoints(
  struct: Struct,
) {
  struct.sgroups.forEach((sgroup) => {
    if (sgroup.isSuperatomWithoutLabel) {
      return;
    }

    sgroup.getAttachmentPoints().forEach((attachmentPoint) => {
      const attachmentPointAtom = getOrThrow(
        struct.atoms,
        attachmentPoint.atomId,
        `Atom with id ${attachmentPoint.atomId} not found in struct while converting sgroup attachment points`,
      );
      attachmentPointAtom.setRGAttachmentPointForDisplayPurpose();
      const rgroupAttachmentPoint =
        attachmentPoint.convertToRGroupAttachmentPointForDisplayPurpose(
          attachmentPoint.atomId,
        );
      struct.rgroupAttachmentPoints.add(rgroupAttachmentPoint);
    });
  });
}
