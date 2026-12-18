import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import manifest from './manifest.cjs';

const {
  grepTitleRegExp,
  identityKey,
  normalizeTestFile,
  normalizeTitle,
  parseManifest,
  serializeRecord,
} = manifest;

const PROJECT = 'chromium';
const OWN_SPECS = 'specs/unc-regression/';
const EXECUTED_STATUSES = new Set(['passed', 'failed', 'timedOut']);

export function collectTests(report) {
  const tests = [];
  const visit = (suite, file, describePath) => {
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests ?? []) {
        tests.push({
          project: test.projectName,
          record: { file, describePath, title: normalizeTitle(spec.title) },
          test,
          tags: spec.tags ?? [],
        });
      }
    }
    for (const child of suite.suites ?? []) {
      visit(
        child,
        file,
        child.title
          ? [...describePath, normalizeTitle(child.title)]
          : describePath,
      );
    }
  };
  for (const fileSuite of report.suites ?? []) {
    visit(fileSuite, normalizeTestFile(fileSuite.file ?? fileSuite.title), []);
  }
  return tests;
}

export function finalResult(test) {
  const results = (test.results ?? []).filter(
    (result) => result.status !== 'interrupted',
  );
  return results.at(-1);
}

export function isExecuted(test) {
  const result = finalResult(test);
  if (!result) {
    return false;
  }
  if (EXECUTED_STATUSES.has(result.status)) {
    return true;
  }
  return result.status === 'skipped' && test.expectedStatus === 'skipped';
}

export function classifyFailure(result) {
  const errors = result.errors?.length ? result.errors : [result.error ?? {}];
  const text = errors.map((error) => error.message ?? '').join('\n');
  if (
    /toHaveScreenshot|screenshot comparison|Screenshot comparison failed/i.test(
      text,
    )
  ) {
    return 'screenshot';
  }
  if (/waiting for (locator|getBy)|locator\.\w+: Timeout/i.test(text)) {
    return 'locator-timeout';
  }
  if (/Test timeout of \d+ms exceeded/.test(text)) {
    return 'test-timeout';
  }
  if (/expect\(|Expected|Received/.test(text)) {
    return 'value';
  }
  return 'other';
}

export function readShards(shardDirectory, shardTotal) {
  const selected = new Map();
  const missing = [];
  for (let shard = 1; shard <= shardTotal; shard += 1) {
    const directory = path.join(shardDirectory, `pw-report-${shard}`);
    const marker = path.join(directory, `shard-${shard}-completed.marker`);
    const selection = path.join(directory, `shard-${shard}-selected.json`);
    if (!fs.existsSync(marker) || !fs.existsSync(selection)) {
      missing.push(shard);
      continue;
    }
    const list = JSON.parse(fs.readFileSync(selection, 'utf8'));
    for (const entry of collectTests(list)) {
      if (entry.project === PROJECT) {
        selected.set(identityKey(PROJECT, entry.record), { ...entry, shard });
      }
    }
  }
  if (missing.length) {
    throw new Error(
      `Incomplete shards (no completion marker or selection): ${missing.join(', ')}`,
    );
  }
  return selected;
}

export function checkCoverage(selected, reportTests) {
  const byIdentity = new Map();
  for (const entry of reportTests) {
    if (entry.project !== PROJECT) {
      continue;
    }
    const key = identityKey(PROJECT, entry.record);
    byIdentity.set(key, [...(byIdentity.get(key) ?? []), entry]);
  }
  const unexecuted = [];
  for (const [key, entry] of selected) {
    const matches = byIdentity.get(key) ?? [];
    if (matches.length !== 1 || !isExecuted(matches[0].test)) {
      unexecuted.push(`shard ${entry.shard}: ${describe(entry.record)}`);
    }
  }
  if (unexecuted.length) {
    throw new Error(
      `Selected tests did not execute:\n${unexecuted.join('\n')}`,
    );
  }
}

export function failingRecords(reportTests) {
  const records = [];
  for (const entry of reportTests) {
    if (
      entry.project !== PROJECT ||
      entry.record.file.startsWith(OWN_SPECS) ||
      entry.test.status !== 'unexpected'
    ) {
      continue;
    }
    records.push({
      ...entry.record,
      failureClass: classifyFailure(finalResult(entry.test) ?? {}),
    });
  }
  return records;
}

export function buildCandidate({ baseRecords, failures, mode }) {
  const merged = new Map();
  if (mode === 'on') {
    for (const record of baseRecords) {
      merged.set(identityKey(PROJECT, record), record);
    }
  }
  const added = [];
  for (const record of failures) {
    const key = identityKey(PROJECT, record);
    if (!merged.has(key)) {
      merged.set(key, record);
      if (!baseRecords.some((base) => identityKey(PROJECT, base) === key)) {
        added.push(record);
      }
    }
  }
  const lines = [...merged.values()]
    .filter((record) => !record.file.startsWith(OWN_SPECS))
    .map(serializeRecord)
    .sort();
  const kept = new Set(failures.map((record) => identityKey(PROJECT, record)));
  const removed =
    mode === 'off'
      ? baseRecords.filter((record) => !kept.has(identityKey(PROJECT, record)))
      : [];
  return { text: lines.length ? `${lines.join('\n')}\n` : '', added, removed };
}

export function validateList(baseRecords, listTests) {
  const titles = listTests
    .filter((entry) => entry.project === PROJECT)
    .map((entry) =>
      [
        PROJECT,
        entry.record.file,
        ...entry.record.describePath,
        entry.record.title,
      ].join(' '),
    );
  const problems = [];
  const hits = new Map();
  for (const record of baseRecords) {
    const pattern = grepTitleRegExp(PROJECT, record);
    const matched = titles.filter((title) => pattern.test(title));
    if (matched.length !== 1) {
      problems.push(`${matched.length} matches: ${describe(record)}`);
    }
    for (const title of matched) {
      hits.set(title, (hits.get(title) ?? 0) + 1);
    }
  }
  for (const [title, count] of hits) {
    if (count > 1) {
      problems.push(`test matches ${count} lines: ${title}`);
    }
  }
  if (problems.length) {
    throw new Error(
      `Manifest does not match the test list:\n${problems.join('\n')}`,
    );
  }
}

function describe(record) {
  return [record.file, ...record.describePath, record.title].join(' > ');
}

function summaryText({ mode, added, removed, total }) {
  const lines = [
    `## FullScale quarantine (${mode})`,
    '',
    `Candidate lines: ${total}`,
  ];
  const title =
    mode === 'on' ? 'New failures outside the manifest' : 'Added lines';
  lines.push(
    '',
    `### ${title} (${added.length})`,
    ...added.map((r) => `- ${describe(r)}`),
  );
  if (mode === 'off') {
    lines.push(
      '',
      `### Removed lines (${removed.length})`,
      ...removed.map((r) => `- ${describe(r)}`),
    );
  }
  return `${lines.join('\n')}\n`;
}

function main() {
  const { values } = parseArgs({
    options: {
      report: { type: 'string' },
      base: { type: 'string' },
      shards: { type: 'string' },
      'shard-total': { type: 'string', default: '10' },
      mode: { type: 'string' },
      output: { type: 'string' },
      summary: { type: 'string' },
      'validate-list': { type: 'string' },
    },
  });
  const baseRecords = parseManifest(fs.readFileSync(values.base, 'utf8'));
  if (values['validate-list']) {
    const list = JSON.parse(fs.readFileSync(values['validate-list'], 'utf8'));
    validateList(baseRecords, collectTests(list));
    return;
  }
  if (values.mode !== 'on' && values.mode !== 'off') {
    throw new Error('--mode must be on or off');
  }
  const selected = readShards(values.shards, Number(values['shard-total']));
  const reportTests = collectTests(
    JSON.parse(fs.readFileSync(values.report, 'utf8')),
  );
  checkCoverage(selected, reportTests);
  const candidate = buildCandidate({
    baseRecords,
    failures: failingRecords(reportTests),
    mode: values.mode,
  });
  fs.writeFileSync(values.output, candidate.text);
  const total = candidate.text.split('\n').filter(Boolean).length;
  fs.writeFileSync(
    values.summary,
    summaryText({ ...candidate, mode: values.mode, total }),
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
