import type { Struct } from 'domain/entities/struct';
import { Vec2 } from 'domain/entities/vec2';
import { getOrThrow } from '../../utilities';
import defaultOptions from './options';
import { Render } from './raphaelRender';
import { getRenderCacheKey } from './renderCacheKey';
import type { RenderOptions } from './render.types';
import type ReAtom from './restruct/reatom';
import { Coordinates } from 'application/editor/shared/coordinates';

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
      );
    }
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
  ) {
    const rnd = new Render(wrapperElement, drawOptions);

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

    if (cacheKey !== undefined) {
      renderCache.set(cacheKey, rnd.clientArea.innerHTML);
    }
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
