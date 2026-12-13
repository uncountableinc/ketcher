import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import manifest from './manifest.cjs';
import {
  buildCandidate,
  checkCoverage,
  classifyFailure,
  collectTests,
  failingRecords,
  isExecuted,
  readShards,
  validateList,
} from './update-quarantine.mjs';

const { grepTitleRegExp, normalizeTestFile, parseManifest, serializeRecord } =
  manifest;

const FILE = 'specs/API/api-set-get-molecule.spec.ts';

function result(status, message) {
  return { status, errors: message ? [{ message }] : [] };
}

function report(specs, file = FILE) {
  return {
    suites: [
      {
        title: file,
        file,
        specs: [],
        suites: [{ title: 'Molecule (#7043)', specs, suites: [] }],
      },
    ],
  };
}

function spec(title, results, status = 'expected', expectedStatus = 'passed') {
  return {
    title,
    tests: [{ projectName: 'chromium', status, expectedStatus, results }],
  };
}

test('parses and serializes each failure class', () => {
  for (const failureClass of manifest.FAILURE_CLASSES) {
    const line = `${failureClass}\t${FILE}\t["Molecule (#7043)"]\tShift+Up/Down .ket`;
    const [record] = parseManifest(line);
    assert.equal(serializeRecord(record), line);
  }
});

test('rejects malformed manifest lines', () => {
  assert.throws(
    () => parseManifest(`bad\t${FILE}\t[]\tt`),
    /unknown failure class/,
  );
  assert.throws(() => parseManifest(`value\t${FILE}\t{}\tt`), /JSON array/);
  assert.throws(() => parseManifest(`value\t${FILE}\t[]`), /4 tab-separated/);
  assert.throws(
    () => parseManifest(`value\ttests/${FILE}\t[]\tt`),
    /relative to tests/,
  );
  assert.throws(
    () => parseManifest(`value\t${FILE}\t["a\\u0007"]\tt`),
    /control character/,
  );
  assert.throws(() => parseManifest('value\t../x.spec.ts\t[]\tt'), /outside/);
});

test('normalizes report paths to tests-relative paths', () => {
  assert.equal(normalizeTestFile(`tests/${FILE}`), FILE);
  assert.equal(
    normalizeTestFile(`/__w/ketcher/ketcher/ketcher-autotests/tests/${FILE}`),
    FILE,
  );
  assert.equal(normalizeTestFile(FILE), FILE);
  assert.throws(() => normalizeTestFile('/tmp/other.spec.ts'), /outside/);
});

test('matches one exact escaped grep title with optional tags', () => {
  const record = {
    file: FILE,
    describePath: ['Molecule (#7043)'],
    title: 'Shift+Up/Down .ket',
  };
  const pattern = grepTitleRegExp('chromium', record);
  assert.ok(
    pattern.test(`chromium ${FILE} Molecule (#7043) Shift+Up/Down .ket`),
  );
  assert.ok(
    pattern.test(`chromium ${FILE} Molecule (#7043) Shift+Up/Down .ket @smoke`),
  );
  assert.ok(
    !pattern.test(`chromium ${FILE} Molecule (#7043) Shift+Up/Down .ket 2`),
  );
  assert.ok(
    !pattern.test(`chromium ${FILE} Molecule (#7043) xShift+Up/Down .ket`),
  );
  assert.ok(
    !pattern.test(` chromium ${FILE} Molecule (#7043) Shift+Up/Down .ket`),
  );
});

test('validates one manifest line to one listed test', () => {
  const list = collectTests(report([spec('a', []), spec('a b', [])]));
  const record = {
    failureClass: 'value',
    file: FILE,
    describePath: ['Molecule (#7043)'],
    title: 'a',
  };
  validateList([record], list);
  assert.throws(
    () => validateList([{ ...record, title: 'missing' }], list),
    /0 matches/,
  );
  assert.throws(() => validateList([record, record], list), /matches 2 lines/);
});

test('drops anonymous describe titles like the Playwright grep title', () => {
  const [entry] = collectTests({
    suites: [
      {
        title: FILE,
        file: FILE,
        specs: [],
        suites: [
          {
            title: '',
            specs: [],
            suites: [
              {
                title: 'Molecule (#7043)',
                specs: [spec('a', [])],
                suites: [],
              },
            ],
          },
        ],
      },
    ],
  });
  assert.deepEqual(entry.record.describePath, ['Molecule (#7043)']);
  const line = serializeRecord({ ...entry.record, failureClass: 'value' });
  assert.equal(line, `value\t${FILE}\t["Molecule (#7043)"]\ta`);
  assert.ok(
    grepTitleRegExp('chromium', entry.record).test(
      `chromium ${FILE} Molecule (#7043) a`,
    ),
  );
});

test('stores multi-line titles with single spaces', () => {
  const [entry] = collectTests(report([spec('below arrow \n  and write', [])]));
  assert.equal(entry.record.title, 'below arrow and write');
  const line = serializeRecord({ ...entry.record, failureClass: 'value' });
  assert.deepEqual(parseManifest(line)[0].title, 'below arrow and write');
  const pattern = grepTitleRegExp('chromium', entry.record);
  assert.ok(
    pattern.test(`chromium ${FILE} Molecule (#7043) below arrow \n  and write`),
  );
  assert.ok(
    !pattern.test(`chromium ${FILE} Molecule (#7043) below arrow and writes`),
  );
});

test('classifies each failure class in priority order', () => {
  assert.equal(
    classifyFailure(result('failed', 'expect(page).toHaveScreenshot failed')),
    'screenshot',
  );
  assert.equal(
    classifyFailure(result('failed', "waiting for locator('x')")),
    'locator-timeout',
  );
  assert.equal(
    classifyFailure(result('timedOut', 'Test timeout of 60000ms exceeded.')),
    'test-timeout',
  );
  assert.equal(
    classifyFailure(result('failed', 'expect(received).toBe(expected)')),
    'value',
  );
  assert.equal(classifyFailure(result('failed', 'boom')), 'other');
});

test('uses the final retry and skips flaky, passed, and own specs', () => {
  const tests = collectTests(
    report([
      spec(
        'fails',
        [result('failed', 'boom'), result('failed', 'expect(x)')],
        'unexpected',
      ),
      spec('flaky', [result('failed', 'boom'), result('passed')], 'flaky'),
      spec('passes', [result('passed')]),
    ]),
  ).concat(
    collectTests(
      report(
        [spec('own', [result('failed', 'boom')], 'unexpected')],
        'specs/unc-regression/a.spec.ts',
      ),
    ),
  );
  const failures = failingRecords(tests);
  assert.deepEqual(
    failures.map((r) => [r.title, r.failureClass]),
    [['fails', 'value']],
  );
});

test('unions in on mode and rebuilds in off mode', () => {
  const base = parseManifest(`value\t${FILE}\t["Molecule (#7043)"]\told`);
  const failures = [
    {
      failureClass: 'other',
      file: FILE,
      describePath: ['Molecule (#7043)'],
      title: 'new',
    },
  ];
  const on = buildCandidate({ baseRecords: base, failures, mode: 'on' });
  assert.equal(on.text.split('\n').filter(Boolean).length, 2);
  assert.deepEqual(
    on.added.map((r) => r.title),
    ['new'],
  );
  const off = buildCandidate({ baseRecords: base, failures, mode: 'off' });
  assert.deepEqual(
    off.text
      .split('\n')
      .filter(Boolean)
      .map((l) => l.split('\t')[3]),
    ['new'],
  );
  assert.deepEqual(
    off.removed.map((r) => r.title),
    ['old'],
  );
});

test('accepts executed and declared-skip tests', () => {
  assert.ok(
    isExecuted({ expectedStatus: 'passed', results: [result('failed')] }),
  );
  assert.ok(
    isExecuted({ expectedStatus: 'passed', results: [result('timedOut')] }),
  );
  assert.ok(
    isExecuted({ expectedStatus: 'skipped', results: [result('skipped')] }),
  );
  assert.ok(
    !isExecuted({ expectedStatus: 'passed', results: [result('skipped')] }),
  );
  assert.ok(!isExecuted({ expectedStatus: 'passed', results: [] }));
  assert.ok(
    !isExecuted({ expectedStatus: 'passed', results: [result('interrupted')] }),
  );
});

function shardDirectory(shards, { skipMarker } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'quarantine-'));
  shards.forEach((specs, index) => {
    const shard = index + 1;
    const directory = path.join(root, `pw-report-${shard}`);
    fs.mkdirSync(directory);
    fs.writeFileSync(
      path.join(directory, `shard-${shard}-selected.json`),
      JSON.stringify(report(specs)),
    );
    if (shard !== skipMarker) {
      fs.writeFileSync(
        path.join(directory, `shard-${shard}-completed.marker`),
        '',
      );
    }
  });
  return root;
}

test('rejects incomplete shards and unexecuted selected tests', () => {
  const selection = [[spec('a', [])], [spec('b', [])]];
  assert.throws(
    () => readShards(shardDirectory(selection, { skipMarker: 2 }), 2),
    /Incomplete shards[^\n]*2/,
  );
  const selected = readShards(shardDirectory(selection), 2);
  const complete = collectTests(
    report([
      spec('a', [result('passed')]),
      spec('b', [result('failed')], 'unexpected'),
    ]),
  );
  checkCoverage(selected, complete);
  const missing = collectTests(report([spec('a', [result('passed')])]));
  assert.throws(() => checkCoverage(selected, missing), /shard 2: .* b/);
  const crashed = collectTests(
    report([
      spec('a', [result('passed')]),
      spec('b', [result('skipped')], 'skipped'),
    ]),
  );
  assert.throws(() => checkCoverage(selected, crashed), /shard 2/);
});
