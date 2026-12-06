// Tests of scripts/sync-upstream.mjs --check helpers: the vendored-file comparison and the pinned
// backend image's revision. No network: the registry lookup is replaced.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { compareTrees, imageRevisionDrift } = require('./sync-upstream.mjs');

const DIGEST = `sha256:${'a'.repeat(64)}`;
const REVISION = '1'.repeat(40);
const pin = { image: 'ghcr.io/owner/backend', digest: DIGEST, revision: REVISION };

test('accepts a pinned digest whose label is the recorded revision', async () => {
  const asked = [];
  const resolve = async (image, ref) => {
    asked.push([image, ref]);
    return { digest: DIGEST, revision: REVISION };
  };
  assert.equal(await imageRevisionDrift(pin, resolve), null);
  // The digest itself is asked for, never the tag.
  assert.deepEqual(asked, [['ghcr.io/owner/backend', DIGEST]]);
});

test('fails when the pinned digest was built from another commit', async () => {
  const resolve = async () => ({ digest: DIGEST, revision: '2'.repeat(40) });
  assert.match(await imageRevisionDrift(pin, resolve), /was built from 2{40}, but upstream\.json records 1{40}/);
});

test('fails when the registry answers for another digest', async () => {
  const resolve = async () => ({ digest: `sha256:${'b'.repeat(64)}`, revision: REVISION });
  assert.match(await imageRevisionDrift(pin, resolve), /registry answered for sha256:b{64}/);
});

/** An upstream extract and a git checkout here, both holding shared/pkg/index.ts. */
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sync-upstream-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const upstream = path.join(dir, 'upstream');
  const here = path.join(dir, 'here');
  for (const base of [upstream, here]) {
    fs.mkdirSync(path.join(base, 'shared/pkg'), { recursive: true });
    fs.writeFileSync(path.join(base, 'shared/pkg/index.ts'), 'export {};\n');
  }
  const git = (...args) => execFileSync('git', args, { cwd: here, stdio: 'pipe' });
  git('init', '-q');
  git('add', '-A');
  return { upstream, here, git };
}

test('passes identical vendored files', (t) => {
  const { upstream, here } = fixture(t);
  assert.deepEqual(compareTrees(upstream, here, ['shared/pkg']), []);
});

test('ignores an untracked node_modules a local install created', (t) => {
  const { upstream, here } = fixture(t);
  fs.mkdirSync(path.join(here, 'shared/pkg/node_modules/dep'), { recursive: true });
  fs.writeFileSync(path.join(here, 'shared/pkg/node_modules/dep/index.js'), '');
  assert.deepEqual(compareTrees(upstream, here, ['shared/pkg']), []);
});

test('reports a file force-added under node_modules', (t) => {
  const { upstream, here, git } = fixture(t);
  fs.mkdirSync(path.join(here, 'shared/pkg/node_modules/dep'), { recursive: true });
  fs.writeFileSync(path.join(here, 'shared/pkg/node_modules/dep/index.js'), 'evil();\n');
  git('add', '-f', 'shared/pkg/node_modules/dep/index.js');
  assert.deepEqual(compareTrees(upstream, here, ['shared/pkg']), [
    'shared/pkg/node_modules/dep/index.js: not in upstream',
  ]);
});

test('reports a symlink inside a vendored path, once, whether tracked or not', (t) => {
  const { upstream, here, git } = fixture(t);
  fs.symlinkSync('../../../outside.ts', path.join(here, 'shared/pkg/link.ts'));
  const expected = ['shared/pkg/link.ts: is a symlink; vendored paths hold regular files only'];
  assert.deepEqual(compareTrees(upstream, here, ['shared/pkg']), expected);
  git('add', 'shared/pkg/link.ts');
  assert.deepEqual(compareTrees(upstream, here, ['shared/pkg']), expected);
});

test('reports a vendored file replaced by a symlink to identical bytes', (t) => {
  const { upstream, here, git } = fixture(t);
  fs.writeFileSync(path.join(here, 'copy.ts'), 'export {};\n');
  fs.rmSync(path.join(here, 'shared/pkg/index.ts'));
  fs.symlinkSync('../../copy.ts', path.join(here, 'shared/pkg/index.ts'));
  git('add', '-A');
  assert.deepEqual(compareTrees(upstream, here, ['shared/pkg']), [
    'shared/pkg/index.ts: is a symlink; vendored paths hold regular files only',
    'shared/pkg/index.ts: missing here',
  ]);
});

test('reports a submodule inside a vendored path', (t) => {
  const { upstream, here, git } = fixture(t);
  git('update-index', '--add', '--cacheinfo', `160000,${'c'.repeat(40)},shared/pkg/sub`);
  assert.deepEqual(compareTrees(upstream, here, ['shared/pkg']), [
    'shared/pkg/sub: is a submodule; vendored paths hold regular files only',
  ]);
});

test('still reports edited and missing files', (t) => {
  const { upstream, here } = fixture(t);
  fs.writeFileSync(path.join(upstream, 'shared/pkg/extra.ts'), 'export const x = 1;\n');
  fs.writeFileSync(path.join(here, 'shared/pkg/index.ts'), 'export const edited = true;\n');
  assert.deepEqual(compareTrees(upstream, here, ['shared/pkg']).sort(), [
    'shared/pkg/extra.ts: missing here',
    'shared/pkg/index.ts: differs from upstream',
  ]);
});
