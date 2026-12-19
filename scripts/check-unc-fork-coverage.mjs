#!/usr/bin/env node
/*
 * Checks that every source file the Uncountable fork changed is accounted for
 * in unc-fork-coverage.json.
 *
 * The regression suite was built from a hand-written list of interesting
 * commits, and that list turned out to be incomplete: eleven fork behaviours
 * had no entry and therefore no test. A commit list cannot be checked, because
 * nothing says when it is missing an entry. The set of changed files can be,
 * so that is what this script compares.
 *
 * Run it whenever the fork gains a commit that touches package source, and
 * before starting an upstream merge.
 *
 * Usage:
 *   check-unc-fork-coverage.mjs [headRef]
 *     Fails when headRef has any unclaimed changed file or stale claim. CI runs
 *     this on each push, so master stays red until a repair lands.
 *   check-unc-fork-coverage.mjs <headRef> --base <baseRef>
 *     Fails only when headRef adds an unresolved file that baseRef does not
 *     already have. CI runs this on pull requests with the merge result as
 *     headRef and its first parent as baseRef, so a broken master does not
 *     fail an unrelated pull request. Each ref is evaluated with the manifest
 *     and merge base stored at that ref.
 *   check-unc-fork-coverage.mjs --print-merge-bases <ref>...
 *     Prints the upstream merge base of the manifest at each ref, one per
 *     line, so CI can fetch each one before the check.
 */

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const MAX_DIFF_BYTES = 256 * 1024 * 1024;
const MANIFEST_REPO_PATH = 'scripts/unc-fork-coverage.json';

const manifestPath = join(
  dirname(fileURLToPath(import.meta.url)),
  'unc-fork-coverage.json',
);

function git(args) {
  return execFileSync('git', args, {
    encoding: 'utf8',
    maxBuffer: MAX_DIFF_BYTES,
  });
}

function readManifestAt(ref) {
  return JSON.parse(git(['show', `${ref}:${MANIFEST_REPO_PATH}`]));
}

function changedSourceFiles(mergeBase, ref) {
  return git(['diff', '--name-only', mergeBase, ref])
    .split('\n')
    .filter((path) => /^packages\/[^/]+\/src\//.test(path));
}

/**
 * Returns the unresolved results of one ref: changed source files that no
 * behaviour claims, and claimed files that the fork no longer changes.
 */
export function unresolvedCoverage(manifest, changedFiles) {
  const claimed = new Set(
    manifest.behaviours.flatMap((behaviour) => behaviour.files),
  );
  const changed = new Set(changedFiles);
  return {
    unclaimed: changedFiles.filter((path) => !claimed.has(path)).sort(),
    stale: [...claimed].filter((path) => !changed.has(path)).sort(),
  };
}

/**
 * Splits the unresolved results of the head into the results that the base
 * already has and the results that the head adds.
 */
export function compareCoverage(head, base) {
  const split = (headPaths, basePaths) => {
    const inBase = new Set(basePaths);
    return {
      existing: headPaths.filter((path) => inBase.has(path)),
      added: headPaths.filter((path) => !inBase.has(path)),
    };
  };
  return {
    unclaimed: split(head.unclaimed, base.unclaimed),
    stale: split(head.stale, base.stale),
  };
}

function evaluate(manifest, ref) {
  const changedFiles = changedSourceFiles(manifest.mergeBase, ref);
  return {
    changedCount: changedFiles.length,
    ...unresolvedCoverage(manifest, changedFiles),
  };
}

function printList(heading, paths) {
  if (paths.length === 0) return;
  console.error(`\n${heading}:`);
  for (const path of paths) console.error(`  ${path}`);
}

function printFixHint() {
  console.error(
    '\nAdd each unclaimed file to a behaviour in unc-fork-coverage.json, with a',
  );
  console.error(
    'test or a written reason it needs none. Drop each stale claim from it.',
  );
}

function printSummary(manifest) {
  const untested = manifest.behaviours.filter((behaviour) =>
    behaviour.covered.startsWith('none:'),
  );
  console.log(
    `${manifest.behaviours.length - untested.length} behaviours have a test; ${untested.length} carry a written reason they need none:`,
  );
  for (const behaviour of untested) console.log(`  ${behaviour.key}`);
}

function checkAbsolute(manifest, headRef) {
  const head = evaluate(manifest, headRef);

  console.log(`merge base   ${manifest.mergeBase.slice(0, 9)}`);
  console.log(`fork ref     ${headRef}`);
  console.log(`behaviours   ${manifest.behaviours.length}`);
  console.log(`changed src  ${head.changedCount} files`);

  printList(
    `${head.unclaimed.length} changed file(s) no behaviour claims`,
    head.unclaimed,
  );
  printList(
    `${head.stale.length} claimed file(s) the fork no longer changes`,
    head.stale,
  );

  if (head.unclaimed.length > 0 || head.stale.length > 0) {
    printFixHint();
    return 1;
  }

  console.log(`\nAll changed source files are accounted for.`);
  printSummary(manifest);
  return 0;
}

function checkAgainstBase(headManifest, headRef, baseRef) {
  const baseManifest = readManifestAt(baseRef);
  const head = evaluate(headManifest, headRef);
  const base = evaluate(baseManifest, baseRef);
  const result = compareCoverage(head, base);

  console.log(
    `head ref     ${headRef} (merge base ${headManifest.mergeBase.slice(0, 9)}, ${head.changedCount} changed src files)`,
  );
  console.log(
    `base ref     ${baseRef} (merge base ${baseManifest.mergeBase.slice(0, 9)}, ${base.changedCount} changed src files)`,
  );
  console.log(`behaviours   ${headManifest.behaviours.length}`);

  const baseCount = base.unclaimed.length + base.stale.length;
  if (baseCount > 0) {
    console.error(
      `\nThe base ref already fails this check with ${baseCount} unresolved file(s). These pre-date this change:`,
    );
    printList('Base unclaimed files', base.unclaimed);
    printList('Base stale claims', base.stale);
  }

  printList(
    `${result.unclaimed.added.length} unclaimed file(s) this change adds`,
    result.unclaimed.added,
  );
  printList(
    `${result.stale.added.length} stale claim(s) this change adds`,
    result.stale.added,
  );

  const headCount = head.unclaimed.length + head.stale.length;
  if (headCount > 0) {
    console.error(`\nAll unresolved results of the head (${headCount}):`);
    printList('Head unclaimed files', head.unclaimed);
    printList('Head stale claims', head.stale);
  }

  const addedCount = result.unclaimed.added.length + result.stale.added.length;
  if (addedCount > 0) {
    printFixHint();
    return 1;
  }

  if (headCount > 0) {
    console.log(
      '\nThis change adds no unresolved file. The base failures above remain until a repair lands.',
    );
  } else {
    console.log(`\nAll changed source files are accounted for.`);
  }
  printSummary(headManifest);
  return 0;
}

function parseArgs(argv) {
  if (argv[0] === '--print-merge-bases') {
    return { printMergeBases: argv.slice(1) };
  }
  const options = { headRef: undefined, baseRef: undefined };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--base') {
      options.baseRef = argv[i + 1];
      i += 1;
    } else {
      options.headRef = argv[i];
    }
  }
  if (options.baseRef === undefined && argv.includes('--base')) {
    throw new Error('--base needs a ref');
  }
  return options;
}

function main(argv) {
  const options = parseArgs(argv);
  if (options.printMergeBases) {
    const mergeBases = options.printMergeBases.map(
      (ref) => readManifestAt(ref).mergeBase,
    );
    for (const mergeBase of new Set(mergeBases)) console.log(mergeBase);
    return 0;
  }

  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const headRef = options.headRef ?? manifest.forkRef;
  if (options.baseRef === undefined) return checkAbsolute(manifest, headRef);
  return checkAgainstBase(readManifestAt(headRef), headRef, options.baseRef);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main(process.argv.slice(2)));
}
