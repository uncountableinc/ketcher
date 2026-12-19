import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compareCoverage,
  unresolvedCoverage,
} from './check-unc-fork-coverage.mjs';

const manifest = {
  behaviours: [
    { files: ['packages/a/src/claimed.ts', 'packages/a/src/stale.ts'] },
  ],
};

test('reports unclaimed changed files and stale claims', () => {
  assert.deepEqual(
    unresolvedCoverage(manifest, [
      'packages/a/src/claimed.ts',
      'packages/a/src/new.ts',
    ]),
    {
      unclaimed: ['packages/a/src/new.ts'],
      stale: ['packages/a/src/stale.ts'],
    },
  );
});

test('treats results that the base already has as existing', () => {
  const base = { unclaimed: ['packages/a/src/old.ts'], stale: [] };
  const head = { unclaimed: ['packages/a/src/old.ts'], stale: [] };
  const result = compareCoverage(head, base);
  assert.deepEqual(result.unclaimed.added, []);
  assert.deepEqual(result.unclaimed.existing, ['packages/a/src/old.ts']);
});

test('reports results that the head adds', () => {
  const base = { unclaimed: ['packages/a/src/old.ts'], stale: [] };
  const head = {
    unclaimed: ['packages/a/src/old.ts', 'packages/a/src/new.ts'],
    stale: ['packages/a/src/gone.ts'],
  };
  const result = compareCoverage(head, base);
  assert.deepEqual(result.unclaimed.added, ['packages/a/src/new.ts']);
  assert.deepEqual(result.stale.added, ['packages/a/src/gone.ts']);
});

test('passes a repair that resolves the base failures', () => {
  const base = { unclaimed: ['packages/a/src/old.ts'], stale: [] };
  const head = { unclaimed: [], stale: [] };
  const result = compareCoverage(head, base);
  assert.deepEqual(result.unclaimed.added, []);
  assert.deepEqual(result.stale.added, []);
});
