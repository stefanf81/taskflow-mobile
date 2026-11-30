'use strict';
// .github/scripts/pod-install.sh against a fake `pod` that replays a scripted
// sequence of runs: prints the given output and exits with the given code.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const script = path.join(__dirname, 'pod-install.sh');

const PREBUILT = [
  '[ReactNativeDependencies] Building from source: false',
  '[ReactNativeCore] Building from source: false',
  '[Hermes] Using release tarball from URL: https://repo.reactnative.dev/maven2/hermes-ios.tar.gz',
].join('\n');
// What run 46484700598 logged, with Pod::UI's colours on the tags.
const FALLBACK = [
  '\x1b[32m[ReactNativeDependencies] \x1b[0mNo prebuilt artifacts found, reverting to building from source.',
  '\x1b[32m[ReactNativeDependencies] \x1b[0mBuilding from source: true',
  '\x1b[32m[ReactNativeCore] \x1b[0mBuilding from source: true',
  '\x1b[32m[Hermes] \x1b[0mUsing the latest commit from 250829098.0.0-stable.',
].join('\n');

function run(runs, env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pod-install-'));
  runs.forEach(({ output, code = 0 }, i) => {
    fs.writeFileSync(path.join(dir, `run${i + 1}.out`), output + '\n');
    fs.writeFileSync(path.join(dir, `run${i + 1}.code`), String(code));
  });
  const pod = path.join(dir, 'pod');
  fs.writeFileSync(
    pod,
    `#!/usr/bin/env bash
n=$(( $(cat "${dir}/count" 2>/dev/null || echo 0) + 1 ))
echo "$n" > "${dir}/count"
echo "args: $*"
cat "${dir}/run$n.out"
exit "$(cat "${dir}/run$n.code")"
`,
    { mode: 0o755 },
  );
  const result = spawnSync('bash', [script], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, POD_INSTALL_RETRY_DELAY: '0', ...env },
  });
  const calls = Number(fs.readFileSync(path.join(dir, 'count'), 'utf8'));
  fs.rmSync(dir, { recursive: true, force: true });
  return { ...result, calls };
}

test('prebuilt artifacts: one pod install, success', () => {
  const r = run([{ output: PREBUILT }]);
  assert.equal(r.status, 0);
  assert.equal(r.calls, 1);
  assert.match(r.stdout, /args: install --no-repo-update/);
  assert.doesNotMatch(r.stdout, /::warning::/);
});

test('a fallback followed by prebuilt artifacts retries once and succeeds', () => {
  const r = run([{ output: FALLBACK }, { output: PREBUILT }]);
  assert.equal(r.status, 0);
  assert.equal(r.calls, 2);
  assert.match(r.stdout, /::warning::pod install fell back to building React Native from source/);
});

test('two fallbacks fail with the reason instead of starting a source build', () => {
  const r = run([{ output: FALLBACK }, { output: FALLBACK }]);
  assert.equal(r.status, 1);
  assert.equal(r.calls, 2);
  assert.match(r.stdout, /::error::pod install fell back to building React Native from source twice/);
  assert.match(r.stdout, /Using the latest commit from/);
});

test('each marker alone counts as a fallback', () => {
  for (const line of [
    '[ReactNativeDependencies] Building from source: true',
    '[ReactNativeCore] Building from source: true',
    '[Hermes] Using the latest commit from main.',
  ]) {
    const r = run([{ output: `${PREBUILT}\n${line}` }, { output: PREBUILT }]);
    assert.equal(r.calls, 2, line);
    assert.equal(r.status, 0, line);
  }
});

test('POD_INSTALL_ALLOW_SOURCE_BUILD=1 accepts a source build without retrying', () => {
  const r = run([{ output: FALLBACK }], { POD_INSTALL_ALLOW_SOURCE_BUILD: '1' });
  assert.equal(r.status, 0);
  assert.equal(r.calls, 1);
});

test('a failing pod install fails the step at once', () => {
  const r = run([{ output: '[!] Unable to find a specification', code: 1 }]);
  assert.equal(r.status, 1);
  assert.equal(r.calls, 1);
});
