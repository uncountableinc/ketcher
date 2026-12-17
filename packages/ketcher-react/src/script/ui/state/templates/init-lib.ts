/****************************************************************************
 * Copyright 2021 EPAM Systems
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *    https://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 ***************************************************************************/

import {
  type SdfItem,
  type StructAssociatedData,
  KetcherLogger,
  KetSerializer,
  SdfSerializer,
  SettingsManager,
} from 'ketcher-core';

import { appUpdate } from '../options/actions';
import { storage } from '../../storage-ext';
import { registerLibraryPreviewIdentities } from '../../dialog/template/libraryPreviews';
import templatesRawData from '../../../../templates/library.sdf';
import ketTemplatesData from '../../../../templates/library-ket.json';
import type { AnyAction, Dispatch } from 'redux';

let cachedInitData: [Dispatch<AnyAction>, string, Element];
let shouldReinitializeTemplateLibrary = false;
const USER_TEMPLATE_BATCH_SIZE = 32;
const USER_TEMPLATE_YIELD_TIMEOUT_MS = 100;

interface KetLibraryTemplate {
  props: { group: string; abbreviation?: string };
  struct: unknown;
}

// MOL records in library.sdf cannot hold haptic bonds or attachment groups,
// so the templates that need them are bundled as KET.
const ketLibraryTemplates: readonly KetLibraryTemplate[] = ketTemplatesData;

interface TemplateLibrary {
  type: string;
  data: { lib: SdfItem[] };
}

export function initLib(lib: SdfItem[]): TemplateLibrary {
  return {
    type: 'TMPL_INIT',
    data: { lib },
  };
}

function deserializeKetTemplates(): SdfItem[] {
  const ketSerializer = new KetSerializer();
  return ketLibraryTemplates.map(
    ({ props: { group, abbreviation }, struct }) => {
      const props: StructAssociatedData = { group };
      if (abbreviation !== undefined) props.abbreviation = abbreviation;
      return {
        struct: ketSerializer.deserialize(JSON.stringify(struct)),
        props,
      };
    },
  );
}

const deserializeBundledTemplates = (
  baseUrl: string,
  cacheEl: Element,
  _fileName: string,
): Promise<SdfItem[]> => {
  const options = {
    ignoreChiralFlag: SettingsManager.ignoreChiralFlag,
  };

  const sdfSerializer = new SdfSerializer(options);
  const tmpls = [
    ...sdfSerializer.deserialize(templatesRawData),
    ...deserializeKetTemplates(),
  ];
  if (!options.ignoreChiralFlag) {
    registerLibraryPreviewIdentities(tmpls, 'templateLibrary');
  }
  const prefetch = prefetchRender(tmpls, baseUrl + '/templates/', cacheEl);

  return prefetch.then((cachedFiles) =>
    tmpls.map((tmpl) => {
      const pr = prefetchSplit(tmpl);
      if (pr.file)
        tmpl.props.prerender = cachedFiles.includes(pr.file) ? `#${pr.id}` : '';

      return tmpl;
    }),
  );
};

export default async function initTmplLib(
  dispatch: Dispatch<AnyAction>,
  baseUrl: string,
  cacheEl: Element,
): Promise<void> {
  cachedInitData = [dispatch, baseUrl, cacheEl];

  const fileName = 'library.sdf';

  return deserializeBundledTemplates(baseUrl, cacheEl, fileName).then(
    async (res) => {
      const lib = [...res, ...(await userTmpls())];
      dispatch(initLib(lib));
      dispatch(appUpdate({ templates: true }) as unknown as AnyAction);
      if (shouldReinitializeTemplateLibrary) {
        reinitializeTemplateLibrary();
        shouldReinitializeTemplateLibrary = false;
      }
    },
  );
}

export function reinitializeTemplateLibrary(): void {
  if (!cachedInitData) {
    shouldReinitializeTemplateLibrary = true;
    return;
  }

  initTmplLib(...cachedInitData);
}

async function userTmpls(): Promise<SdfItem[]> {
  const userLib = storage.getItem('ketcher-tmpls');
  if (!Array.isArray(userLib) || userLib.length === 0) return [];
  const ketSerializer = new KetSerializer();
  const templates: SdfItem[] = [];

  for (
    let batchStart = 0;
    batchStart < userLib.length;
    batchStart += USER_TEMPLATE_BATCH_SIZE
  ) {
    const batchEnd = Math.min(
      batchStart + USER_TEMPLATE_BATCH_SIZE,
      userLib.length,
    );
    for (let index = batchStart; index < batchEnd; index += 1) {
      const tmpl = userLib[index];
      try {
        if (tmpl.props === '') tmpl.props = {};
        tmpl.props.group = 'User Templates';

        templates.push({
          struct: ketSerializer.deserialize(tmpl.struct),
          props: tmpl.props,
        });
      } catch (error) {
        KetcherLogger.error('init-lib.ts::userTmpls', error);
      }
    }
    if (batchEnd < userLib.length) {
      await yieldToBrowser();
    }
  }

  return templates;
}

function yieldToBrowser(): Promise<void> {
  if (typeof globalThis.requestIdleCallback === 'function') {
    return new Promise((resolve) => {
      globalThis.requestIdleCallback(() => resolve(), {
        timeout: USER_TEMPLATE_YIELD_TIMEOUT_MS,
      });
    });
  }

  return new Promise((resolve) => globalThis.setTimeout(resolve, 0));
}

export function prefetchStatic(url: string): Promise<string> {
  return fetch(url, { credentials: 'same-origin' }).then((resp) => {
    if (resp.ok) return resp.text();
    throw new Error('Could not fetch ' + url);
  });
}

function prefetchSplit(tmpl: SdfItem) {
  const pr = tmpl.props.prerender;
  const res = pr && `${pr}`.split('#', 2);

  return {
    file: pr && res[0],
    id: pr && res[1],
  };
}

function prefetchRender(
  tmpls: SdfItem[],
  baseUrl: string,
  cacheEl: Element,
): Promise<string[]> {
  const files = tmpls.reduce((res, tmpl) => {
    const file = prefetchSplit(tmpl).file;

    if (file && !res.includes(file)) res.push(file);

    return res;
  }, [] as string[]);
  const fetch = Promise.all(
    files.map((fn) =>
      prefetchStatic(baseUrl + fn).catch((error) => {
        KetcherLogger.error('init-lib.ts::prefetchRender', error);
      }),
    ),
  );

  return fetch.then((svgs) => {
    svgs.forEach((svgContent) => {
      if (svgContent) cacheEl.innerHTML += svgContent;
    });

    return files.filter((_, i) => !!svgs[i]);
  });
}
