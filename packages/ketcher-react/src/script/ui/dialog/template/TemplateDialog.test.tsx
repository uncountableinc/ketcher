import { act, fireEvent, render, screen } from '@testing-library/react';
import { KetcherLogger, Struct } from 'ketcher-core';
import { TemplateDialog } from './TemplateDialog';

const mockSerialize = jest.fn();
const mockDispatch = jest.fn();
const mockLoadLibraryPreviews = jest.fn();
const mockGetLoadedLibraryPreviews = jest.fn();
const mockTemplateTableProps: Array<{ libraryPreviews?: unknown }> = [];

jest.mock('ketcher-core', () => ({
  ...jest.requireActual('ketcher-core'),
  SdfSerializer: jest.fn().mockImplementation(() => ({
    serialize: mockSerialize,
  })),
  KetcherLogger: {
    error: jest.fn(),
  },
}));

jest.mock('react-redux', () => ({
  ...jest.requireActual('react-redux'),
  useDispatch: () => mockDispatch,
}));

jest.mock('../../views/components', () => ({
  Dialog: ({ children, footerContent }) => (
    <div>
      {children}
      {footerContent}
    </div>
  ),
}));

jest.mock('../../component/view/savebutton', () => ({
  SaveButton: ({ children, getData, onError }) => (
    <button
      type="button"
      onClick={() => {
        try {
          getData();
        } catch (e) {
          onError(e);
        }
      }}
    >
      {children}
    </button>
  ),
}));

jest.mock('./TemplateTable', () => (props: { libraryPreviews?: unknown }) => {
  mockTemplateTableProps.push(props);
  return null;
});
jest.mock('./libraryPreviews', () => ({
  loadLibraryPreviews: () => mockLoadLibraryPreviews(),
  getLoadedLibraryPreviews: () => mockGetLoadedLibraryPreviews(),
}));
jest.mock('components', () => ({ Icon: () => null }));

const defaultProps = {
  filter: '',
  group: 'User Templates',
  lib: [],
  selected: null,
  tab: 0,
  saltsAndSolvents: [],
  functionalGroups: [],
  onAttach: jest.fn(),
  onCancel: jest.fn(),
  onChangeGroup: jest.fn(),
  onDelete: jest.fn(),
  onFilter: jest.fn(),
  onOk: jest.fn(),
  onSelect: jest.fn(),
  onTabChange: jest.fn(),
};

describe('TemplateDialog', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockTemplateTableProps.length = 0;
    mockGetLoadedLibraryPreviews.mockReturnValue(undefined);
    mockLoadLibraryPreviews.mockReturnValue(new Promise(() => undefined));
  });

  const createTemplate = (group = 'User Templates') => {
    const struct = new Struct();
    struct.name = 'User template';
    return {
      struct,
      props: {
        atomid: 0,
        bondid: 0,
        group,
        name: 'User template',
      },
    };
  };

  const getLastLibraryPreviews = () =>
    mockTemplateTableProps[mockTemplateTableProps.length - 1]?.libraryPreviews;

  it('does not load library previews for User Templates initially', () => {
    render(<TemplateDialog {...defaultProps} lib={[createTemplate()]} />);

    expect(mockLoadLibraryPreviews).not.toHaveBeenCalled();
    expect(getLastLibraryPreviews()).toEqual({ status: 'unavailable' });
  });

  it('loads the library previews once when a built-in group opens', async () => {
    const libraryPreviews = { generatedLibraryPreviews: {} };
    mockLoadLibraryPreviews.mockResolvedValue(libraryPreviews);

    render(
      <TemplateDialog
        {...defaultProps}
        group="Aromatics"
        lib={[createTemplate('Aromatics')]}
      />,
    );

    expect(getLastLibraryPreviews()).toEqual({ status: 'loading' });
    await act(async () => {
      await Promise.resolve();
    });

    expect(mockLoadLibraryPreviews).toHaveBeenCalledTimes(1);
    expect(getLastLibraryPreviews()).toEqual({
      status: 'loaded',
      libraryPreviews,
    });
  });

  it('keeps the library previews when a group is toggled during loading', async () => {
    let resolvePreviews: (value: unknown) => void = () => undefined;
    const libraryPreviewsPromise = new Promise((resolve) => {
      resolvePreviews = resolve;
    });
    mockLoadLibraryPreviews.mockReturnValue(libraryPreviewsPromise);

    render(
      <TemplateDialog {...defaultProps} lib={[createTemplate('Aromatics')]} />,
    );

    expect(mockLoadLibraryPreviews).not.toHaveBeenCalled();
    expect(getLastLibraryPreviews()).toEqual({ status: 'unavailable' });

    const accordionSummary = screen.getByText(/Aromatics/);
    fireEvent.click(accordionSummary);

    expect(mockLoadLibraryPreviews).toHaveBeenCalledTimes(1);
    expect(getLastLibraryPreviews()).toEqual({ status: 'loading' });

    fireEvent.click(accordionSummary);

    const libraryPreviews = { generatedLibraryPreviews: {} };
    await act(async () => {
      resolvePreviews(libraryPreviews);
      await Promise.resolve();
    });

    fireEvent.click(accordionSummary);

    expect(mockLoadLibraryPreviews).toHaveBeenCalledTimes(1);
    expect(getLastLibraryPreviews()).toEqual({
      status: 'loaded',
      libraryPreviews,
    });
  });

  it('falls back to structure rendering when the library previews fail to load', async () => {
    const loadError = new Error('Preview chunk failed');
    mockLoadLibraryPreviews.mockRejectedValue(loadError);

    render(
      <TemplateDialog
        {...defaultProps}
        group="Aromatics"
        lib={[createTemplate('Aromatics')]}
      />,
    );
    await act(async () => {
      await Promise.resolve();
    });

    expect(getLastLibraryPreviews()).toEqual({ status: 'unavailable' });
    expect(KetcherLogger.error).toHaveBeenCalledWith(
      'TemplateDialog.tsx::TemplateDialog::loadLibraryPreviews',
      loadError,
    );
  });

  it('starts with loaded library previews when an earlier dialog loaded them', () => {
    const libraryPreviews = { generatedLibraryPreviews: {} };
    mockGetLoadedLibraryPreviews.mockReturnValue(libraryPreviews);

    render(<TemplateDialog {...defaultProps} lib={[createTemplate()]} />);

    expect(mockLoadLibraryPreviews).not.toHaveBeenCalled();
    expect(mockTemplateTableProps[0]?.libraryPreviews).toEqual({
      status: 'loaded',
      libraryPreviews,
    });
  });

  it('does not serialize a reaction with an R-Group fragment when opened', () => {
    const struct = new Struct();
    struct.name = 'Reaction with R-Group fragment';
    const template = {
      struct,
      props: {
        atomid: 0,
        bondid: 0,
        group: 'User Templates',
        name: 'Reaction with R-Group fragment',
      },
    };
    mockSerialize.mockImplementation(() => {
      throw new Error(
        'Reactions with r-groups are not supported at the moment',
      );
    });

    expect(() =>
      render(<TemplateDialog {...defaultProps} lib={[template]} />),
    ).not.toThrow();
    expect(mockSerialize).not.toHaveBeenCalled();

    mockSerialize.mockReturnValue('serialized template');
    fireEvent.click(screen.getByRole('button', { name: 'Save to SDF' }));

    expect(mockSerialize).toHaveBeenCalledWith([template]);
  });

  it('dispatches a snackbar notification when serialization fails on Save to SDF', () => {
    const serializationError = new Error('Serialization failed');
    mockSerialize.mockImplementation(() => {
      throw serializationError;
    });

    render(<TemplateDialog {...defaultProps} />);

    fireEvent.click(screen.getByRole('button', { name: 'Save to SDF' }));

    expect(mockDispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'SHOW_SNACKBAR_NOTIFICATION',
        data: 'Some templates could not be exported.',
      }),
    );
  });
});
