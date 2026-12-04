import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextReleaseVersion } from './release-version.mjs';

test('strips an advisory source suffix and starts at unc1', () => {
  assert.deepEqual(nextReleaseVersion('3.22.0-unc72', '3.22.0', []), {
    base: '3.22.0',
    candidate_tag: 'v3.22.0-unc1',
    version: '3.22.0-unc1',
  });
});

test('uses the highest suffix across every base version', () => {
  assert.deepEqual(
    nextReleaseVersion('3.22.0-unc72', '3.22.0-unc71', [
      'v3.7.0-unc55',
      'v3.10.0-unc58',
      'v3.18.0-unc68',
      'v3.22.0-unc72',
    ]),
    { base: '3.22.0', candidate_tag: 'v3.22.0-unc73', version: '3.22.0-unc73' },
  );
});

test('keeps suffix gaps unused and ignores tags outside the release grammar', () => {
  assert.deepEqual(
    nextReleaseVersion('4.0.0', '4.0.0', [
      'v3.22.0-unc72',
      'v3.22.0-unc74',
      'v3.22.0',
      'v3.22.0-rc.1',
      'release-unc999',
    ]),
    { base: '4.0.0', candidate_tag: 'v4.0.0-unc75', version: '4.0.0-unc75' },
  );
});

test('rejects a prerelease base', () => {
  assert.throws(
    () => nextReleaseVersion('3.22.0-rc.1', '3.22.0-rc.1', []),
    /ketcher-core must use X\.Y\.Z or X\.Y\.Z-uncN/,
  );
});

test('rejects mismatched package bases', () => {
  assert.throws(
    () => nextReleaseVersion('3.22.0', '3.23.0', []),
    /Package versions must share one base version/,
  );
});

test('rejects malformed package versions', () => {
  assert.throws(
    () => nextReleaseVersion('3.22', '3.22', []),
    /ketcher-core must use X\.Y\.Z or X\.Y\.Z-uncN/,
  );
});
