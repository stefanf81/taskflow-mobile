'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { summarize } = require('./npm-audit-summary.cjs');

const advisory = (title) => ({ title, url: `https://github.com/advisories/${title}`, severity: 'moderate' });
const vuln = (name, via) => ({ name, severity: 'moderate', via, nodes: [`node_modules/${name}`] });

// The shape npm audit reported on 2026-11-30: stream-json carries the advisories,
// detox and its chain are listed only because they depend on it.
const audit = {
  vulnerabilities: {
    'stream-json': vuln('stream-json', [advisory('GHSA-mjw6-4jj6-33hc')]),
    bunyamin: vuln('bunyamin', ['stream-json']),
    'jest-environment-emit': vuln('jest-environment-emit', ['bunyamin']),
    detox: vuln('detox', ['jest-environment-emit', 'stream-json']),
  },
};
const lock = (resolved) => ({
  packages: {
    'node_modules/stream-json': { version: '1.9.1', resolved },
    'node_modules/bunyamin': { resolved: 'https://registry.npmjs.org/bunyamin/-/bunyamin-1.6.3.tgz' },
    'node_modules/jest-environment-emit': { resolved: 'https://registry.npmjs.org/x.tgz' },
    'node_modules/detox': { resolved: 'https://registry.npmjs.org/detox.tgz' },
  },
});

test('a package patched in vendor/ and its dependents pass as patched, not findings', () => {
  const { status, text } = summarize(audit, lock('file:vendor/stream-json-1.9.1-patched.tgz'));
  assert.equal(status, 'PASS');
  assert.match(text, /No open vulnerabilities\./);
  assert.match(text, /4 package\(s\) npm audit still lists, patched in `vendor\/`/);
  assert.match(text, /`stream-json` \(moderate\): \[GHSA-mjw6-4jj6-33hc\]/);
  assert.match(text, /`detox` \(moderate\): through `jest-environment-emit`, `stream-json`/);
});

test('the same advisory from the registry tarball is an open finding, dependents included', () => {
  const { status, text } = summarize(audit, lock('https://registry.npmjs.org/stream-json/-/stream-json-1.9.1.tgz'));
  assert.equal(status, 'FINDINGS');
  assert.match(text, /4 package\(s\) with open vulnerabilities:/);
  assert.doesNotMatch(text, /patched in `vendor\/`/);
});

test('one unpatched copy beside a vendored one keeps the advisory open', () => {
  const nested = structuredClone(audit);
  nested.vulnerabilities['stream-json'].nodes.push('node_modules/detox/node_modules/stream-json');
  const packages = lock('file:vendor/stream-json-1.9.1-patched.tgz');
  packages.packages['node_modules/detox/node_modules/stream-json'] = {
    resolved: 'https://registry.npmjs.org/stream-json/-/stream-json-1.9.1.tgz',
  };
  assert.equal(summarize(nested, packages).status, 'FINDINGS');
});

test('a dependent that also reaches an unpatched package stays open', () => {
  const mixed = structuredClone(audit);
  mixed.vulnerabilities.other = vuln('other', [advisory('GHSA-open')]);
  mixed.vulnerabilities.detox.via.push('other');
  const { status, text } = summarize(mixed, lock('file:vendor/stream-json-1.9.1-patched.tgz'));
  assert.equal(status, 'FINDINGS');
  assert.match(text, /2 package\(s\) with open vulnerabilities:\n\n- `detox`[^\n]*\n- `other`/);
  assert.match(text, /3 package\(s\) npm audit still lists, patched/);
});

test('no vulnerabilities, and no report at all', () => {
  assert.equal(summarize({ vulnerabilities: {} }, lock('x')).status, 'PASS');
  assert.match(summarize({ vulnerabilities: {} }, lock('x')).text, /No known vulnerabilities\./);
  const failed = summarize({ error: { code: 'ENOAUDIT', summary: 'audit endpoint returned an error' } }, null);
  assert.equal(failed.status, 'ERROR');
  assert.match(failed.text, /no vulnerability report: audit endpoint returned an error/);
  assert.equal(summarize(null, null).status, 'ERROR');
});

test('every vendored tarball the overrides point at is recognised by its lockfile path', () => {
  const root = path.join(__dirname, '..', '..');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const lockfile = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
  const vendored = Object.entries(pkg.overrides).filter(([, v]) => typeof v === 'string' && v.startsWith('file:vendor/'));
  assert.ok(vendored.length > 0);
  for (const [name] of vendored) {
    const resolved = lockfile.packages[`node_modules/${name}`]?.resolved;
    assert.match(resolved ?? '', /^file:vendor\//, `${name} is not installed from vendor/`);
  }
});
