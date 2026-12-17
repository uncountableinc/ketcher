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
const DEFAULT_SETTINGS_MODULE = join(
  REPO_ROOT,
  'packages/ketcher-react/src/script/ui/data/schema/options-schema.ts',
);
const TEMPLATE_TILE_STYLES = join(
  REPO_ROOT,
  'packages/ketcher-react/src/script/ui/dialog/template/TemplateTable.module.less',
);
const RAW_BYTE_LIMIT = 13_000_000;
const GZIP_BYTE_LIMIT = 700_000;
const EXPECTED_RECORD_COUNTS = {
  templateLibrary: 317,
  functionalGroups: 62,
  saltsAndSolvents: 135,
};
const SOURCES = [
  {
    key: 'templateLibrary',
    path: 'packages/ketcher-react/src/templates/library.sdf',
    ketPath: 'packages/ketcher-react/src/templates/library-ket.json',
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
const RENDER_SIGNATURE_KEYS = [
  'bondSpacing',
  'bondLength',
  'bondLengthUnit',
  'stereoBondWidth',
  'stereoBondWidthUnit',
  'bondThickness',
  'bondThicknessUnit',
  'downScale',
  'rescaleAmount',
  'radiusScaleFactor',
  'showStereoFlags',
  'absFlagLabel',
  'andFlagLabel',
  'mixedFlagLabel',
  'orFlagLabel',
  'disableQueryElements',
  'showAtomIds',
  'showBondIds',
  'showHalfBondIds',
  'showLoopIds',
  'showValenceWarnings',
  'autoScale',
  'autoScaleMargin',
  'maxBondLength',
  'atomColoring',
  'hideImplicitHydrogen',
  'hideTerminalLabels',
  'carbonExplicitly',
  'showCharge',
  'showHydrogenLabels',
  'showValence',
  'aromaticCircle',
  'microModeScale',
  'macroModeScale',
  'lineWidth',
  'bondSpace',
  'stereoBond',
  'subFontSize',
  'font',
  'fontsz',
  'fontszUnit',
  'fontszsubUnit',
  'fontszsub',
  'fontRLabel',
  'fontRLogic',
  'hashSpacing',
  'hashSpacingUnit',
  'stereoLabelStyle',
  'colorStereogenicCenters',
  'colorOfAbsoluteCenters',
  'colorOfAndCenters',
  'colorOfOrCenters',
  'autoFadeOfStereoLabels',
  'previewOpacity',
  'labelInPreview',
];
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
      const sourceHash = createHash('sha256').update(sourceBytes);
      let ketTemplates = [];
      if (source.ketPath) {
        const ketBytes = await readFile(join(REPO_ROOT, source.ketPath));
        sourceHash.update(ketBytes);
        ketTemplates = JSON.parse(ketBytes.toString('utf8'));
      }
      return {
        ...source,
        raw: sourceBytes.toString('utf8'),
        ketTemplates,
        sourceHash: sourceHash.digest('hex'),
      };
    }),
  );
}

function createBrowserEntry(sources) {
  const browserSources = sources.map(({ key, raw, ketTemplates }) => ({
    key,
    raw,
    ketTemplates,
  }));
  return `import Raphael from 'raphael';
import templateTableClasses from ${JSON.stringify(`/@fs${TEMPLATE_TILE_STYLES}`)};
globalThis.require = () => Raphael;
const {
  KetSerializer,
  provideEditorSettings,
  Render,
  RenderStruct,
  SdfSerializer,
} = await import('ketcher-core');
const { getDefaultOptions } = await import(
  ${JSON.stringify(`/@fs${DEFAULT_SETTINGS_MODULE}`)}
);
const sources = ${JSON.stringify(browserSources)};
const renderSignatureKeys = ${JSON.stringify(RENDER_SIGNATURE_KEYS)};
const createTileRenderOptions = () => {
  const editorArea = document.createElement('div');
  document.body.append(editorArea);
  const editorRender = new Render(editorArea, {
    microModeScale: provideEditorSettings().microModeScale,
    ...getDefaultOptions(),
  });
  editorArea.remove();
  const { offset, externalZoomScale, ...editorOptions } = editorRender.options;
  return {
    ...editorOptions,
    autoScaleMargin: 10,
    downScale: true,
    zoom: 1,
  };
};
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
  container.className = templateTableClasses.struct;
  document.body.append(container);
  const tileClientSize = {
    width: container.clientWidth,
    height: container.clientHeight,
  };
  const tileRenderOptions = createTileRenderOptions();
  const renderSignature = Object.fromEntries(
    renderSignatureKeys.map((key) => [key, tileRenderOptions[key] ?? null]),
  );
  const previews = {};
  for (const source of sources) {
    // init-lib.ts appends the KET templates after the SDF records, so their
    // preview ordinals follow the SDF ordinals.
    const items = [
      ...new SdfSerializer().deserialize(source.raw),
      ...source.ketTemplates.map((template) => ({
        struct: new KetSerializer().deserialize(JSON.stringify(template.struct)),
        props: template.props,
      })),
    ];
    previews[source.key] = items.map((item, index) => {
      container.innerHTML = '';
      RenderStruct.render(container, item.struct, {
        ...tileRenderOptions,
        wrapperDimensions: tileClientSize,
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
  return { previews, renderSignature, tileClientSize };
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

function createMetadata(sources, rendered) {
  return {
    sourceHashes: Object.fromEntries(
      sources.map((source) => [source.key, source.sourceHash]),
    ),
    recordCounts: Object.fromEntries(
      sources.map((source) => [
        source.key,
        rendered.previews[source.key].length,
      ]),
    ),
    tileClientSize: rendered.tileClientSize,
    renderSignature: rendered.renderSignature,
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

function createGeneratedModule(sources, rendered) {
  const metadata = createMetadata(sources, rendered);
  const moduleText = formatPreviewModule(rendered.previews, metadata);
  return {
    metadata,
    moduleText,
    rawByteLength: Buffer.byteLength(moduleText),
    gzipByteLength: gzipSync(moduleText).byteLength,
  };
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
  const rendered = await renderPreviews(sources);
  for (const source of sources) {
    const recordCount = rendered.previews[source.key].length;
    assertCondition(
      recordCount === EXPECTED_RECORD_COUNTS[source.key],
      `${source.path} has ${recordCount} records, expected ${EXPECTED_RECORD_COUNTS[source.key]}`,
    );
  }
  const generated = createGeneratedModule(sources, rendered);
  checkMetadata(sources, generated.moduleText, generated.metadata);

  if (mode === '--write') {
    await writeFile(PREVIEW_MODULE, generated.moduleText);
    console.log(
      `Generated ${Object.values(generated.metadata.recordCounts).reduce((total, count) => total + count, 0)} previews in ${PREVIEW_MODULE}`,
    );
    console.log(
      `Preview artifact size: ${generated.rawByteLength} raw bytes, ${generated.gzipByteLength} gzip bytes`,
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
