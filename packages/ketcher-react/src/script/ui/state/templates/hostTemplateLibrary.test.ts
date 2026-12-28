import { mock } from 'jest-mock-extended';
import {
  type FormatterFactory,
  type SdfItem,
  type StructService,
  type TemplateLibraryTemplate,
  Ketcher,
  ketcherProvider,
} from 'ketcher-core';
import type { Root } from 'react-dom/client';
import {
  applyMiddleware,
  combineReducers,
  compose,
  legacy_createStore,
  type Dispatch,
} from 'redux';
import { thunk } from 'redux-thunk';
import type { Api } from 'src/script/api';
import createStore from '../index';
import type { DevToolsGlobal } from '../store.types';
import templatesReducer from './index';
import initTmplLib from './init-lib';
import { createTemplateLibraryController } from './hostTemplateLibrary';
import type { ModalOpenAction } from '../modal';
import {
  getLibraryPreviewSource,
  loadLibraryPreviews,
} from '../../dialog/template/libraryPreviews';
import { initApp } from '../../App/initApp';

jest.mock('../../../../templates/library.sdf', () =>
  [
    'Methane',
    '  Ketcher 12182600002D 1   1.00000     0.00000     0',
    '',
    '  1  0  0  0  0  0  0  0  0  0999 V2000',
    '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
    'M  END',
    '>  <group>',
    'Alkanes',
    '',
    '$$$$',
    '',
  ].join('\n'),
);

jest.mock('../../../../templates/generated-library-previews', () => ({
  generatedLibraryPreviews: {
    templateLibrary: ['bundled-preview-0'],
    functionalGroups: [],
    saltsAndSolvents: [],
  },
  generatedLibraryPreviewMetadata: {
    renderSignature: {},
  },
}));

const USER_TEMPLATES_KEY = 'ketcher-tmpls';

function ketMolecule(labels: readonly string[]): string {
  return JSON.stringify({
    root: { nodes: [{ $ref: 'mol0' }] },
    mol0: {
      type: 'molecule',
      atoms: labels.map((label, index) => ({
        label,
        location: [index, 0, 0],
      })),
      bonds: labels.slice(1).map((_, index) => ({
        type: 1,
        atoms: [index, index + 1],
      })),
    },
  });
}

const schemaTemplates: TemplateLibraryTemplate[] = [
  {
    name: 'Ethanol',
    group: 'Schema Alcohols',
    ket: ketMolecule(['C', 'C', 'O']),
  },
  { name: 'Hydrazine', group: 'Schema Amines', ket: ketMolecule(['N', 'N']) },
];

const createKetcher = () =>
  new Ketcher(mock<StructService>(), mock<FormatterFactory>());

const createTemplatesStore = () =>
  legacy_createStore(
    combineReducers({ templates: templatesReducer }),
    applyMiddleware(thunk),
  );

describe('Ketcher Template Library API', () => {
  let store: ReturnType<typeof createTemplatesStore>;
  let ketcher: Ketcher;

  const loadBundledLibrary = () =>
    initTmplLib(store.dispatch, '', document.createElement('div'));

  const templateLib = (): SdfItem[] => store.getState().templates.lib;

  const libraryContent = () =>
    templateLib().map(
      (template) => `${template.props.group}: ${template.struct.name}`,
    );

  beforeEach(() => {
    globalThis.localStorage.setItem(
      USER_TEMPLATES_KEY,
      JSON.stringify([{ struct: ketMolecule(['S', 'O']), props: {} }]),
    );
    store = createTemplatesStore();
    ketcher = createKetcher();
    ketcher.setTemplateLibraryController(
      createTemplateLibraryController(store.dispatch),
    );
  });

  afterEach(() => {
    globalThis.localStorage.clear();
  });

  it('replaces the bundled templates and keeps the user templates', async () => {
    await loadBundledLibrary();
    const [, userTemplate] = templateLib();
    expect(libraryContent()).toEqual([
      'Alkanes: Methane',
      `User Templates: ${userTemplate.struct.name}`,
    ]);

    await ketcher.replaceTemplateLibrary(schemaTemplates);

    expect(libraryContent()).toEqual([
      'Schema Alcohols: Ethanol',
      'Schema Amines: Hydrazine',
      `User Templates: ${userTemplate.struct.name}`,
    ]);
    expect(templateLib()[2]).toBe(userTemplate);
    expect(templateLib()[0].struct.atoms.size).toBe(3);
    expect(globalThis.localStorage.getItem(USER_TEMPLATES_KEY)).not.toContain(
      'Ethanol',
    );
  });

  it('restores the bundled templates and keeps the user templates', async () => {
    await loadBundledLibrary();
    const [bundledTemplate, userTemplate] = templateLib();
    await ketcher.replaceTemplateLibrary(schemaTemplates);

    await ketcher.restoreTemplateLibrary();

    expect(templateLib()).toEqual([bundledTemplate, userTemplate]);
    expect(templateLib()[0]).toBe(bundledTemplate);
  });

  it('opens the Template Library on User Templates and resolves on cancel', async () => {
    const dispatch = jest.fn(store.dispatch);
    ketcher.setTemplateLibraryController(
      createTemplateLibraryController(dispatch as unknown as Dispatch),
    );

    const openPromise = ketcher.openTemplateLibrary();

    expect(dispatch).toHaveBeenNthCalledWith(1, {
      type: 'TMPL_CHANGE_GROUP',
      data: { group: 'User Templates', selected: null },
    });
    const modalOpenAction = dispatch.mock.calls[1][0] as ModalOpenAction;
    expect(modalOpenAction).toMatchObject({
      type: 'MODAL_OPEN',
      data: { name: 'templates', prop: { tab: 0 } },
    });
    modalOpenAction.data.prop?.onCancel?.();

    await expect(openPromise).resolves.toBeUndefined();
  });

  it('rejects when opening the Template Library in macro mode', async () => {
    const originalMacroMode = globalThis.isPolymerEditorTurnedOn;
    globalThis.isPolymerEditorTurnedOn = true;

    try {
      await expect(ketcher.openTemplateLibrary()).rejects.toThrow(
        'Template Library is not available in macro mode',
      );
    } finally {
      globalThis.isPolymerEditorTurnedOn = originalMacroMode;
    }
  });

  it('keeps the host templates when the bundled library loads after the replace or loads again', async () => {
    await ketcher.replaceTemplateLibrary(schemaTemplates);
    await loadBundledLibrary();

    expect(libraryContent()).toEqual([
      'Schema Alcohols: Ethanol',
      'Schema Amines: Hydrazine',
      expect.stringMatching(/^User Templates: /),
    ]);

    // A settings change loads the bundled library again.
    await loadBundledLibrary();
    expect(libraryContent().slice(0, 2)).toEqual([
      'Schema Alcohols: Ethanol',
      'Schema Amines: Hydrazine',
    ]);

    await ketcher.restoreTemplateLibrary();
    expect(libraryContent()).toEqual([
      'Alkanes: Methane',
      expect.stringMatching(/^User Templates: /),
    ]);
  });

  it('gives the host templates no pre-rendered preview, like user templates', async () => {
    const libraryPreviews = await loadLibraryPreviews();
    await loadBundledLibrary();
    const [bundledTemplate] = templateLib();
    await ketcher.replaceTemplateLibrary(schemaTemplates);
    const [hostTemplate] = templateLib();

    expect(getLibraryPreviewSource(libraryPreviews, bundledTemplate)).toBe(
      'bundled-preview-0',
    );
    expect(
      getLibraryPreviewSource(libraryPreviews, hostTemplate),
    ).toBeUndefined();
    expect(hostTemplate.props).toEqual({ group: 'Schema Alcohols' });
  });

  it('rejects a template in the User Templates group and keeps the library', async () => {
    await loadBundledLibrary();
    const libraryBefore = templateLib();

    await expect(
      ketcher.replaceTemplateLibrary([
        { name: 'Thiol', group: 'User Templates', ket: ketMolecule(['S']) },
      ]),
    ).rejects.toThrow('cannot use the User Templates group');
    expect(templateLib()).toBe(libraryBefore);
  });

  it('rejects a template whose KET string cannot be read and keeps the library', async () => {
    await loadBundledLibrary();
    const libraryBefore = templateLib();

    await expect(
      ketcher.replaceTemplateLibrary([
        ...schemaTemplates,
        { name: 'Broken', group: 'Schema Alcohols', ket: 'not KET' },
      ]),
    ).rejects.toThrow('Template "Broken" has a KET string that cannot be read');
    expect(templateLib()).toBe(libraryBefore);
  });
});

describe('Template Library store', () => {
  afterEach(() => {
    delete (globalThis as DevToolsGlobal).__REDUX_DEVTOOLS_EXTENSION_COMPOSE__;
  });

  it('keeps the bundled and host templates out of the Redux DevTools state', () => {
    const devToolsCompose = jest.fn().mockReturnValue(compose);
    (globalThis as DevToolsGlobal).__REDUX_DEVTOOLS_EXTENSION_COMPOSE__ =
      devToolsCompose;
    createStore({}, mock<Api>(), jest.fn());
    const [{ stateSanitizer }] = devToolsCompose.mock.calls[0];

    expect(
      stateSanitizer({
        templates: { lib: [], bundledLib: [], hostLib: [], filter: 'ring' },
      }),
    ).toEqual({
      templates: {
        lib: '<not serialized>',
        bundledLib: '<not serialized>',
        hostLib: '<not serialized>',
        filter: 'ring',
      },
    });
  });
});

describe('Template Library registration', () => {
  it('rejects the calls while no editor UI is mounted', async () => {
    const ketcher = createKetcher();

    await expect(
      ketcher.replaceTemplateLibrary(schemaTemplates),
    ).rejects.toThrow('Template Library is not available');
    await expect(ketcher.restoreTemplateLibrary()).rejects.toThrow(
      'Template Library is not available',
    );
  });

  it('registers the Template Library while the editor UI is mounted', async () => {
    const ketcher = createKetcher();
    ketcherProvider.addKetcherInstance(ketcher);
    const cleanup = initApp(
      '',
      ketcher.id,
      document.createElement('div'),
      mock<Root>(),
      '',
      {
        buttons: {},
        errorHandler: null,
        version: '',
        buildDate: '',
        buildNumber: '',
        customButtons: [],
      },
      mock<Api>(),
      jest.fn(),
    );

    await expect(
      ketcher.replaceTemplateLibrary(schemaTemplates),
    ).resolves.toBeUndefined();

    cleanup();
    ketcherProvider.removeKetcherInstance(ketcher.id);
    await expect(ketcher.restoreTemplateLibrary()).rejects.toThrow(
      'Template Library is not available',
    );
  });
});
