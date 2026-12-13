'use strict';

const fs = require('node:fs');

const FAILURE_CLASSES = [
  'screenshot',
  'locator-timeout',
  'test-timeout',
  'value',
  'other',
];
const TAG = '(?:\\s+@[\\w-]+)*';
// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}

function normalizeTitle(title) {
  return title.replace(/\s+/g, ' ');
}

function normalizeTestFile(file) {
  const posix = file.replace(/\\/g, '/');
  let relative = posix;
  if (posix.startsWith('/')) {
    const marker = '/ketcher-autotests/tests/';
    const at = posix.lastIndexOf(marker);
    if (at < 0) {
      throw new Error(`Test file outside ketcher-autotests/tests: ${file}`);
    }
    relative = posix.slice(at + marker.length);
  } else if (posix.startsWith('tests/')) {
    relative = posix.slice('tests/'.length);
  }
  if (!relative || relative.split('/').some((part) => part === '..')) {
    throw new Error(`Test file outside ketcher-autotests/tests: ${file}`);
  }
  return relative;
}

function checkText(value, label, lineNumber) {
  if (typeof value !== 'string' || value === '') {
    throw new Error(`Line ${lineNumber}: ${label} must be a non-empty string`);
  }
  if (CONTROL_CHARACTERS.test(value)) {
    throw new Error(
      `Line ${lineNumber}: ${label} contains a control character`,
    );
  }
}

function parseManifest(text) {
  const records = [];
  text.split('\n').forEach((line, index) => {
    const lineNumber = index + 1;
    if (line === '' || line.startsWith('#')) {
      return;
    }
    const fields = line.split('\t');
    if (fields.length !== 4) {
      throw new Error(`Line ${lineNumber}: expected 4 tab-separated fields`);
    }
    const [failureClass, file, describeJson, title] = fields;
    if (!FAILURE_CLASSES.includes(failureClass)) {
      throw new Error(
        `Line ${lineNumber}: unknown failure class ${failureClass}`,
      );
    }
    checkText(file, 'file', lineNumber);
    if (normalizeTestFile(file) !== file) {
      throw new Error(`Line ${lineNumber}: file must be relative to tests/`);
    }
    let describePath;
    try {
      describePath = JSON.parse(describeJson);
    } catch {
      throw new Error(`Line ${lineNumber}: describe path is not JSON`);
    }
    if (!Array.isArray(describePath)) {
      throw new Error(`Line ${lineNumber}: describe path must be a JSON array`);
    }
    describePath.forEach((part) =>
      checkText(part, 'describe title', lineNumber),
    );
    checkText(title, 'title', lineNumber);
    records.push({ failureClass, file, describePath, title });
  });
  return records;
}

function serializeRecord(record) {
  [record.file, record.title, ...record.describePath].forEach((value) =>
    checkText(value, 'field', 'output'),
  );
  return [
    record.failureClass,
    record.file,
    JSON.stringify(record.describePath),
    record.title,
  ].join('\t');
}

function identityKey(project, record) {
  return JSON.stringify([
    project,
    record.file,
    record.describePath,
    record.title,
  ]);
}

function grepTitleRegExp(project, record) {
  const parts = [project, record.file, ...record.describePath, record.title];
  return new RegExp(
    `^${parts
      .map((part) => `${escapeRegExp(part).replace(/ /g, '\\s+')}${TAG}`)
      .join('\\s+')}$`,
  );
}

function quarantineGrepInvert(manifestPath, project) {
  const records = parseManifest(fs.readFileSync(manifestPath, 'utf8'));
  if (records.length === 0) {
    return undefined;
  }
  return records.map((record) => grepTitleRegExp(project, record));
}

module.exports = {
  FAILURE_CLASSES,
  escapeRegExp,
  normalizeTitle,
  normalizeTestFile,
  parseManifest,
  serializeRecord,
  identityKey,
  grepTitleRegExp,
  quarantineGrepInvert,
};
