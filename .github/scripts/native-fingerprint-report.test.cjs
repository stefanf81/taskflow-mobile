'use strict';
// .github/scripts/native-fingerprint-report.sh: the per-platform verdict the native build jobs
// read from $GITHUB_OUTPUT, with a fake `fingerprint` CLI for the source diff.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const script = path.join(__dirname, 'native-fingerprint-report.sh');

function run(base, head, t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fingerprint-report-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, hashes] of [['base', base], ['head', head]]) {
    fs.mkdirSync(path.join(dir, name));
    for (const [platform, hash] of Object.entries(hashes)) {
      fs.writeFileSync(path.join(dir, name, `${platform}.json`), JSON.stringify({ hash, sources: [] }));
    }
  }
  const cli = path.join(dir, 'fingerprint');
  fs.writeFileSync(
    cli,
    '#!/usr/bin/env bash\necho \'[{"op":"changed","source":{"type":"file","filePath":"plugins/x.js"}}]\'\n',
  );
  fs.chmodSync(cli, 0o755);
  const env = {
    ...process.env,
    FINGERPRINT_CLI: cli,
    GITHUB_OUTPUT: path.join(dir, 'output'),
    GITHUB_STEP_SUMMARY: path.join(dir, 'summary'),
  };
  const result = spawnSync('bash', [script, path.join(dir, 'base'), path.join(dir, 'head')], { env, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const outputs = Object.fromEntries(
    fs.readFileSync(env.GITHUB_OUTPUT, 'utf8').trim().split('\n').map((line) => line.split('=')),
  );
  return { outputs, summary: fs.readFileSync(env.GITHUB_STEP_SUMMARY, 'utf8') };
}

test('reports each platform on its own', (t) => {
  const { outputs, summary } = run({ android: 'a1', ios: 'i1' }, { android: 'a1', ios: 'i2' }, t);
  assert.deepEqual(outputs, { android: 'unchanged', ios: 'changed' });
  assert.match(summary, /\| ios \| `i1` \| `i2` \| \*\*changed\*\* \|/);
  assert.match(summary, /ios: changed fingerprint sources[\s\S]*changed plugins\/x\.js/);
  assert.doesNotMatch(summary, /android: changed fingerprint sources/);
});

test('unchanged on both platforms', (t) => {
  const { outputs, summary } = run({ android: 'a1', ios: 'i1' }, { android: 'a1', ios: 'i1' }, t);
  assert.deepEqual(outputs, { android: 'unchanged', ios: 'unchanged' });
  assert.match(summary, /native build inputs are \*\*unchanged\*\*/);
});

test('a missing fingerprint is unknown, which builds', (t) => {
  const { outputs, summary } = run({ android: 'a1', ios: 'i1' }, { android: 'a1' }, t);
  assert.deepEqual(outputs, { android: 'unchanged', ios: 'unknown' });
  assert.match(summary, /not computed, builds/);
});
