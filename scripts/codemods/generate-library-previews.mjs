#!/usr/bin/env node

import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const CORE_MODULE = join(
  REPO_ROOT,
  'packages/ketcher-core/dist/index.modern.js',
);
const PREVIEW_MODULE = join(
  REPO_ROOT,
  'packages/ketcher-react/src/templates/generated-library-previews.ts',
);
const PREVIEW_WIDTH = 100;
const PREVIEW_HEIGHT = 100;
const RAW_BYTE_LIMIT = 13_000_000;
const GZIP_BYTE_LIMIT = 700_000;
const EXPECTED_RECORD_COUNTS = {
  templateLibrary: 276,
  functionalGroups: 62,
  saltsAndSolvents: 135,
};
const SOURCES = [
  {
    key: 'templateLibrary',
    path: 'packages/ketcher-react/src/templates/library.sdf',
  },
  {
    key: 'functionalGroups',
    path: 'packages/ketcher-react/src/templates/fg.sdf',
  },
  {
    key: 'saltsAndSolvents',
    path: 'packages/ketcher-react/src/templates/salts-and-solvents.sdf',
  },
];
const RENDER_OPTIONS = {
  autoScaleMargin: 10,
  downScale: true,
  height: PREVIEW_HEIGHT,
  offset: { x: 0, y: 0, z: 0 },
  width: PREVIEW_WIDTH,
  wrapperDimensions: { width: PREVIEW_WIDTH, height: PREVIEW_HEIGHT },
  zoom: 1,
};
const require = createRequire(import.meta.url);
const RAPHAEL_MODULE = require.resolve('raphael');

function assertCondition(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

async function loadSources() {
  return Promise.all(
    SOURCES.map(async (source) => {
      const sourceBytes = await readFile(join(REPO_ROOT, source.path));
      return {
        ...source,
        raw: sourceBytes.toString('utf8'),
        sourceHash: createHash('sha256').update(sourceBytes).digest('hex'),
      };
    }),
  );
}

function createBrowserEntry(sources) {
  const browserSources = sources.map(({ key, raw }) => ({ key, raw }));
  return `import Raphael from 'raphael';
globalThis.require = () => Raphael;
const { RenderStruct, SdfSerializer } = await import('ketcher-core');
const sources = ${JSON.stringify(browserSources)};
const renderOptions = ${JSON.stringify(RENDER_OPTIONS)};
const normalizeSvg = (svg) => {
  const objectIds = new Map();
  return svg.replace(/-obj[a-z0-9]+/g, (objectId) => {
    if (!objectIds.has(objectId)) {
      objectIds.set(objectId, '-obj' + String(objectIds.size).padStart(6, '0'));
    }
    return objectIds.get(objectId);
  });
};

window.generateLibraryPreviews = async () => {
  await document.fonts.ready;
  const container = document.createElement('div');
  container.style.height = '${PREVIEW_HEIGHT}px';
  container.style.width = '${PREVIEW_WIDTH}px';
  document.body.append(container);
  const previews = {};
  for (const source of sources) {
    const items = new SdfSerializer().deserialize(source.raw);
    previews[source.key] = items.map((item, index) => {
      container.innerHTML = '';
      RenderStruct.render(container, item.struct, {
        ...renderOptions,
        cachePrefix: 'library-preview',
        needCache: false,
      });
      const svgElement = container.querySelector('svg');
      if (!svgElement) {
        throw new Error('No SVG preview for ' + source.key + ' record ' + index);
      }
      svgElement.querySelector('desc')?.remove();
      svgElement.querySelectorAll('rect[opacity="0"], rect[opacity="0.0"]').forEach((element) =>
        element.remove(),
      );
      const defs = svgElement.querySelector('defs');
      if (defs?.childElementCount === 0) {
        defs.remove();
      }
      return (
        'data:image/svg+xml;charset=utf-8,' +
        encodeURIComponent(normalizeSvg(svgElement.outerHTML))
      );
    });
  }
  container.remove();
  return previews;
};
`;
}

async function renderPreviews(sources) {
  const temporaryRoot = await mkdtemp(
    join(tmpdir(), 'ketcher-library-previews-'),
  );
  const entryPath = join(temporaryRoot, 'entry.js');
  const htmlPath = join(temporaryRoot, 'index.html');
  await writeFile(
    htmlPath,
    '<div id="root"></div><script type="module" src="/entry.js"></script>',
  );
  await writeFile(entryPath, createBrowserEntry(sources));

  let server;
  let browser;
  try {
    server = await createServer({
      root: temporaryRoot,
      resolve: {
        alias: {
          'ketcher-core': CORE_MODULE,
          raphael: RAPHAEL_MODULE,
        },
      },
      server: { port: 0 },
      fs: { allow: [REPO_ROOT, temporaryRoot] },
    });
    await server.listen();
    const address = server.httpServer?.address();
    assertCondition(
      address && typeof address !== 'string',
      'The preview generator could not start its browser server',
    );

    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    await page.goto(`http://localhost:${address.port}`);
    await page.waitForFunction(
      () => typeof window.generateLibraryPreviews === 'function',
      null,
      { timeout: 60_000 },
    );
    const firstPass = await page.evaluate(() =>
      window.generateLibraryPreviews(),
    );
    const secondPass = await page.evaluate(() =>
      window.generateLibraryPreviews(),
    );
    assertCondition(
      JSON.stringify(firstPass) === JSON.stringify(secondPass),
      'The preview generator produced different output on two passes',
    );
    return firstPass;
  } finally {
    await browser?.close();
    await server?.close();
    await rm(temporaryRoot, { force: true, recursive: true });
  }
}

function createMetadata(sources, previews, rawByteLength, gzipByteLength) {
  return {
    sourceHashes: Object.fromEntries(
      sources.map((source) => [source.key, source.sourceHash]),
    ),
    recordCounts: Object.fromEntries(
      sources.map((source) => [source.key, previews[source.key].length]),
    ),
    renderSignature: {
      height: PREVIEW_HEIGHT,
      offset: { x: 0, y: 0, z: 0 },
      width: PREVIEW_WIDTH,
      zoom: 1,
    },
    rawByteLength,
    gzipByteLength,
  };
}

function formatPreviewModule(previews, metadata) {
  return [
    "export const generatedLibraryPreviews: Readonly<Record<'templateLibrary' | 'functionalGroups' | 'saltsAndSolvents', readonly string[]>> = ",
    JSON.stringify(previews, null, 2),
    ';\n\nexport const generatedLibraryPreviewMetadata = ',
    JSON.stringify(metadata, null, 2),
    ' as const;\n',
  ].join('');
}

function createGeneratedModule(sources, previews) {
  let metadata = createMetadata(sources, previews, 0, 0);
  for (let iteration = 0; iteration < 5; iteration += 1) {
    const moduleText = formatPreviewModule(previews, metadata);
    const rawByteLength = Buffer.byteLength(moduleText);
    const gzipByteLength = gzipSync(moduleText).byteLength;
    const nextMetadata = createMetadata(
      sources,
      previews,
      rawByteLength,
      gzipByteLength,
    );
    if (
      nextMetadata.rawByteLength === metadata.rawByteLength &&
      nextMetadata.gzipByteLength === metadata.gzipByteLength
    ) {
      return { metadata, moduleText };
    }
    metadata = nextMetadata;
  }
  throw new Error('The preview module size metadata did not stabilize');
}

function readGeneratedMetadata(moduleText) {
  const marker = 'export const generatedLibraryPreviewMetadata = ';
  const start = moduleText.indexOf(marker);
  assertCondition(start !== -1, 'The generated preview module has no metadata');
  const jsonStart = start + marker.length;
  const jsonEnd = moduleText.indexOf(' as const;', jsonStart);
  assertCondition(jsonEnd !== -1, 'The generated preview metadata is invalid');
  return JSON.parse(moduleText.slice(jsonStart, jsonEnd));
}

function checkMetadata(sources, moduleText, metadata) {
  const actualRawByteLength = Buffer.byteLength(moduleText);
  const actualGzipByteLength = gzipSync(moduleText).byteLength;
  assertCondition(
    metadata.rawByteLength === actualRawByteLength,
    `The generated preview raw-byte count is ${metadata.rawByteLength}, expected ${actualRawByteLength}`,
  );
  assertCondition(
    metadata.gzipByteLength === actualGzipByteLength,
    `The generated preview gzip-byte count is ${metadata.gzipByteLength}, expected ${actualGzipByteLength}`,
  );
  assertCondition(
    actualRawByteLength <= RAW_BYTE_LIMIT,
    `The generated preview module exceeds the ${RAW_BYTE_LIMIT}-byte raw budget`,
  );
  assertCondition(
    actualGzipByteLength <= GZIP_BYTE_LIMIT,
    `The generated preview module exceeds the ${GZIP_BYTE_LIMIT}-byte gzip budget`,
  );
  for (const source of sources) {
    assertCondition(
      metadata.sourceHashes[source.key] === source.sourceHash,
      `The generated preview source hash for ${source.key} is stale`,
    );
    assertCondition(
      metadata.recordCounts[source.key] === EXPECTED_RECORD_COUNTS[source.key],
      `The generated preview record count for ${source.key} is not ${EXPECTED_RECORD_COUNTS[source.key]}`,
    );
  }
}

async function main() {
  const mode = process.argv[2] ?? '--write';
  assertCondition(
    mode === '--write' || mode === '--check',
    `Unsupported mode ${mode}. Use --write or --check.`,
  );
  const sources = await loadSources();
  const previews = await renderPreviews(sources);
  for (const source of sources) {
    assertCondition(
      previews[source.key].length === EXPECTED_RECORD_COUNTS[source.key],
      `${source.path} has ${previews[source.key].length} records, expected ${EXPECTED_RECORD_COUNTS[source.key]}`,
    );
  }
  const generated = createGeneratedModule(sources, previews);
  checkMetadata(sources, generated.moduleText, generated.metadata);

  if (mode === '--write') {
    await writeFile(PREVIEW_MODULE, generated.moduleText);
    console.log(
      `Generated ${Object.values(generated.metadata.recordCounts).reduce((total, count) => total + count, 0)} previews in ${PREVIEW_MODULE}`,
    );
    console.log(
      `Preview artifact size: ${generated.metadata.rawByteLength} raw bytes, ${generated.metadata.gzipByteLength} gzip bytes`,
    );
    return;
  }

  const existingModule = await readFile(PREVIEW_MODULE, 'utf8');
  const existingMetadata = readGeneratedMetadata(existingModule);
  checkMetadata(sources, existingModule, existingMetadata);
  assertCondition(
    existingModule === generated.moduleText,
    'The committed preview module differs from pinned-container regeneration',
  );
  console.log(
    'The committed preview module matches pinned-container regeneration',
  );
}

await main();
