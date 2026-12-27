import { Struct, Vec2, type SdfItem } from 'ketcher-core';
import {
  getLibraryPreviewSource,
  getLoadedLibraryPreviews,
  loadLibraryPreviews,
  registerLibraryPreviewIdentities,
} from './libraryPreviews';

jest.mock('../../../../templates/generated-library-previews', () => ({
  generatedLibraryPreviews: {
    templateLibrary: ['template-0', 'template-1'],
    functionalGroups: ['functional-group-0'],
    saltsAndSolvents: ['salt-0', 'salt-1'],
  },
  generatedLibraryPreviewMetadata: {
    renderSignature: {
      bondLength: 40,
      showAtomIds: false,
      autoScaleMargin: 10,
      downScale: true,
      disableQueryElements: null,
    },
  },
}));

const canonicalRenderOptions = {
  bondLength: 40,
  showAtomIds: false,
};

const createItems = (count: number): SdfItem[] =>
  Array.from({ length: count }, () => ({ struct: new Struct(), props: {} }));

describe('libraryPreviews', () => {
  it('starts one preview module load and exposes the loaded module', async () => {
    expect(getLoadedLibraryPreviews()).toBeUndefined();

    const firstRequest = loadLibraryPreviews();
    const secondRequest = loadLibraryPreviews();

    expect(secondRequest).toBe(firstRequest);
    const libraryPreviews = await firstRequest;
    expect(libraryPreviews.generatedLibraryPreviews.saltsAndSolvents).toEqual([
      'salt-0',
      'salt-1',
    ]);
    expect(getLoadedLibraryPreviews()).toBe(libraryPreviews);
  });

  it('returns the generated preview of a registered item when the render signature matches', async () => {
    const libraryPreviews = await loadLibraryPreviews();
    const items = createItems(2);
    registerLibraryPreviewIdentities(items, 'saltsAndSolvents');

    expect(
      getLibraryPreviewSource(
        libraryPreviews,
        items[1],
        canonicalRenderOptions,
      ),
    ).toBe('salt-1');
  });

  it('keeps the generated preview at another zoom, offset, and external zoom scale', async () => {
    const libraryPreviews = await loadLibraryPreviews();
    const items = createItems(1);
    registerLibraryPreviewIdentities(items, 'functionalGroups');

    expect(
      getLibraryPreviewSource(libraryPreviews, items[0], {
        ...canonicalRenderOptions,
        zoom: 0.12,
        offset: new Vec2(35, -20),
        externalZoomScale: 0.5,
      }),
    ).toBe('functional-group-0');
  });

  it('returns no preview when a visual render option differs', async () => {
    const libraryPreviews = await loadLibraryPreviews();
    const items = createItems(1);
    registerLibraryPreviewIdentities(items, 'templateLibrary');

    expect(
      getLibraryPreviewSource(libraryPreviews, items[0], {
        ...canonicalRenderOptions,
        bondLength: 50,
      }),
    ).toBeUndefined();
  });

  it('returns no preview for an item that no library registered', async () => {
    const libraryPreviews = await loadLibraryPreviews();
    const [savedUserTemplate] = createItems(1);

    expect(
      getLibraryPreviewSource(
        libraryPreviews,
        savedUserTemplate,
        canonicalRenderOptions,
      ),
    ).toBeUndefined();
  });

  it('resolves the items of a reinitialized library by source ordinal', async () => {
    const libraryPreviews = await loadLibraryPreviews();
    registerLibraryPreviewIdentities(createItems(2), 'templateLibrary');
    const reinitializedItems = createItems(2);
    registerLibraryPreviewIdentities(reinitializedItems, 'templateLibrary');

    expect(
      reinitializedItems.map((item) =>
        getLibraryPreviewSource(libraryPreviews, item, canonicalRenderOptions),
      ),
    ).toEqual(['template-0', 'template-1']);
  });
});
