import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const COMMAND = 'next';
const FIRST_SUFFIX = 1;
const NO_RELEASE_SUFFIX = 0;
const PACKAGE_VERSION_PATTERN = /^(\d+\.\d+\.\d+)(?:-unc\d+)?$/;
const RELEASE_TAG_PATTERN = /^v\d+\.\d+\.\d+-unc(\d+)$/;

function parseBaseVersion(version, packageName) {
  const match = PACKAGE_VERSION_PATTERN.exec(version);
  if (!match) {
    throw new Error(
      `${packageName} must use X.Y.Z or X.Y.Z-uncN, got: ${version}`,
    );
  }
  return match[1];
}

export function nextReleaseVersion(coreVersion, reactVersion, releaseTags) {
  const base = parseBaseVersion(coreVersion, 'ketcher-core');
  if (parseBaseVersion(reactVersion, 'ketcher-react') !== base) {
    throw new Error(
      `Package versions must share one base version, got: ${coreVersion} and ${reactVersion}`,
    );
  }

  const highestSuffix = releaseTags.reduce((highest, releaseTag) => {
    const match = RELEASE_TAG_PATTERN.exec(releaseTag);
    return match ? Math.max(highest, Number(match[1])) : highest;
  }, NO_RELEASE_SUFFIX);
  const suffix = Math.max(highestSuffix + 1, FIRST_SUFFIX);
  const version = `${base}-unc${suffix}`;

  return { base, candidate_tag: `v${version}`, version };
}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1] ?? '')) {
  const [command, coreVersion, reactVersion] = process.argv.slice(2);
  if (command !== COMMAND || !coreVersion || !reactVersion) {
    throw new Error(
      'Usage: node scripts/release-version.mjs next <core-version> <react-version>',
    );
  }

  const releaseTags = readFileSync(0, 'utf8')
    .split(/\r?\n/)
    .filter((releaseTag) => releaseTag.length > 0);
  process.stdout.write(
    `${JSON.stringify(nextReleaseVersion(coreVersion, reactVersion, releaseTags))}\n`,
  );
}
