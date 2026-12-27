import type { RenderStructOptions, SdfItem } from 'ketcher-core';
import type * as GeneratedLibraryPreviewsModule from '../../../../templates/generated-library-previews';
import { getTemplateRenderOptions } from './templateRenderOptions';

export type LibraryPreviews = typeof GeneratedLibraryPreviewsModule;

export type LibraryPreviewFamily =
  keyof LibraryPreviews['generatedLibraryPreviews'];

export type LibraryPreviewsState =
  | { status: 'loading' }
  | { status: 'loaded'; libraryPreviews: LibraryPreviews }
  | { status: 'unavailable' };

interface PreviewIdentity {
  family: LibraryPreviewFamily;
  sourceOrdinal: number;
}

const previewIdentities = new WeakMap<SdfItem, PreviewIdentity>();
let libraryPreviewsRequest: Promise<LibraryPreviews> | undefined;
let loadedLibraryPreviews: LibraryPreviews | undefined;

export function registerLibraryPreviewIdentities(
  items: readonly SdfItem[],
  family: LibraryPreviewFamily,
): void {
  items.forEach((item, sourceOrdinal) => {
    previewIdentities.set(item, { family, sourceOrdinal });
  });
}

export function loadLibraryPreviews(): Promise<LibraryPreviews> {
  libraryPreviewsRequest ??=
    import('../../../../templates/generated-library-previews').then(
      (libraryPreviews) => {
        loadedLibraryPreviews = libraryPreviews;
        return libraryPreviews;
      },
      (error: unknown) => {
        libraryPreviewsRequest = undefined;
        throw error;
      },
    );
  return libraryPreviewsRequest;
}

export function getLoadedLibraryPreviews(): LibraryPreviews | undefined {
  return loadedLibraryPreviews;
}

function matchesRenderSignature(
  renderSignature: LibraryPreviews['generatedLibraryPreviewMetadata']['renderSignature'],
  renderOptions?: RenderStructOptions,
): boolean {
  const tileRenderOptions = new Map<string, unknown>(
    Object.entries(getTemplateRenderOptions(renderOptions)),
  );
  return Object.entries(renderSignature).every(
    ([optionName, signatureValue]) =>
      (tileRenderOptions.get(optionName) ?? null) === signatureValue,
  );
}

export function getLibraryPreviewSource(
  libraryPreviews: LibraryPreviews,
  item: SdfItem,
  renderOptions?: RenderStructOptions,
): string | undefined {
  const identity = previewIdentities.get(item);
  if (
    !identity ||
    !matchesRenderSignature(
      libraryPreviews.generatedLibraryPreviewMetadata.renderSignature,
      renderOptions,
    )
  ) {
    return undefined;
  }
  return libraryPreviews.generatedLibraryPreviews[identity.family][
    identity.sourceOrdinal
  ];
}
