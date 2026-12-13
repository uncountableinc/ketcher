import { render, screen } from '@testing-library/react';
import { Struct } from 'ketcher-core';
import TemplateItem from './TemplateItem';
import type { Template } from './TemplateTable';
import {
  type LibraryPreviews,
  type LibraryPreviewsState,
  loadLibraryPreviews,
  registerLibraryPreviewIdentities,
} from './libraryPreviews';

jest.mock('../../../../templates/generated-library-previews', () => ({
  generatedLibraryPreviews: {
    templateLibrary: [],
    functionalGroups: [],
    saltsAndSolvents: ['data:image/svg+xml;charset=utf-8,salt-0'],
  },
  generatedLibraryPreviewMetadata: {
    renderSignature: { bondLength: 40 },
  },
}));

jest.mock('components', () => ({
  Icon: () => null,
  MemoizedStructRender: () => <div data-testid="struct-render" />,
}));

const canonicalRenderOptions = { bondLength: 40 };

const createTemplate = (): Template => {
  const struct = new Struct();
  struct.name = 'Water';
  return {
    struct,
    props: {
      atomid: 0,
      bondid: 0,
      group: 'Salts and Solvents',
      name: 'water',
      abbreviation: 'H2O',
    },
  };
};

const renderTemplateItem = ({
  tmpl = createTemplate(),
  shouldRenderPreview = true,
  libraryPreviews,
  renderOptions = canonicalRenderOptions,
}: {
  tmpl?: Template;
  shouldRenderPreview?: boolean;
  libraryPreviews?: LibraryPreviewsState;
  renderOptions?: { bondLength: number };
}) =>
  render(
    <TemplateItem
      tmpl={tmpl}
      index={0}
      isSelected={false}
      shouldRenderPreview={shouldRenderPreview}
      renderOptions={renderOptions}
      libraryPreviews={libraryPreviews}
      onSelect={jest.fn()}
    />,
  );

const registeredTemplate = (): Template => {
  const tmpl = createTemplate();
  registerLibraryPreviewIdentities([tmpl], 'saltsAndSolvents');
  return tmpl;
};

describe('TemplateItem', () => {
  let libraryPreviews: LibraryPreviews;

  beforeAll(async () => {
    libraryPreviews = await loadLibraryPreviews();
  });

  it('shows the placeholder while the preview module loads', () => {
    const { container } = renderTemplateItem({
      tmpl: registeredTemplate(),
      libraryPreviews: { status: 'loading' },
    });

    expect(container.querySelector('.structPlaceholder')).not.toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(screen.queryByTestId('struct-render')).toBeNull();
  });

  it('shows the generated preview image when the render signature matches', () => {
    const { container } = renderTemplateItem({
      tmpl: registeredTemplate(),
      libraryPreviews: { status: 'loaded', libraryPreviews },
    });

    expect(container.querySelector('img')?.getAttribute('src')).toBe(
      'data:image/svg+xml;charset=utf-8,salt-0',
    );
    expect(screen.queryByTestId('struct-render')).toBeNull();
  });

  it('renders the structure when a visual render option differs', () => {
    const { container } = renderTemplateItem({
      tmpl: registeredTemplate(),
      libraryPreviews: { status: 'loaded', libraryPreviews },
      renderOptions: { bondLength: 50 },
    });

    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByTestId('struct-render')).toBeTruthy();
  });

  it('renders the structure of a saved user template', () => {
    const { container } = renderTemplateItem({
      libraryPreviews: { status: 'loaded', libraryPreviews },
    });

    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByTestId('struct-render')).toBeTruthy();
  });

  it.each<[string, LibraryPreviewsState | undefined]>([
    ['unavailable', { status: 'unavailable' }],
    ['absent', undefined],
  ])(
    'renders the structure when the preview module is %s',
    (_, previewState) => {
      const { container } = renderTemplateItem({
        tmpl: registeredTemplate(),
        libraryPreviews: previewState,
      });

      expect(container.querySelector('img')).toBeNull();
      expect(screen.getByTestId('struct-render')).toBeTruthy();
    },
  );

  it('shows the placeholder before the tile preview turn', () => {
    const { container } = renderTemplateItem({
      tmpl: registeredTemplate(),
      shouldRenderPreview: false,
      libraryPreviews: { status: 'loaded', libraryPreviews },
    });

    expect(container.querySelector('.structPlaceholder')).not.toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(screen.queryByTestId('struct-render')).toBeNull();
  });
});
