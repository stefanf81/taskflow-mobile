#!/usr/bin/env node
'use strict';
// Markdown summary of `npm audit --json` for the weekly dependency-health audit
// (.github/workflows/dependency-health-audit.yml), which reports through its
// tracking issue and never fails.
//
// npm audit matches advisories by package name and version and ignores
// `resolved`, so it keeps listing a package this repository replaced with a
// patched tarball from vendor/ (vendor/README.md), and every package that
// depends on it. Those are reported as patched, not as findings: an advisory
// counts as open only while some installed copy of its package does not come
// from vendor/, and a dependent counts as open only while it reaches such a
// package. The regression suites in test/security/ are the evidence that the
// patches are installed.
//
// Usage: npm-audit-summary.cjs <npm-audit.json> [package-lock.json]
// Prints the section to stdout; exits 0 unless an argument is missing.

const fs = require('node:fs');

const VENDORED = /^file:vendor\//;

function advisoriesOf(entry) {
  return (entry.via || []).filter((via) => typeof via === 'object' && via !== null);
}

// Classify every package npm audit lists as open (still vulnerable) or patched.
function classify(audit, lock) {
  const vulnerabilities = audit.vulnerabilities || {};
  const packages = (lock && lock.packages) || {};
  const isVendored = (entry) =>
    (entry.nodes || []).length > 0 &&
    entry.nodes.every((node) => VENDORED.test((packages[node] || {}).resolved || ''));

  // A package is open when it carries an advisory and is not fully vendored, or
  // when it depends (through `via` names) on an open package.
  const memo = new Map();
  const isOpen = (name, seen = new Set()) => {
    if (memo.has(name)) return memo.get(name);
    const entry = vulnerabilities[name];
    if (!entry || seen.has(name)) return false;
    seen.add(name);
    let open = advisoriesOf(entry).length > 0 && !isVendored(entry);
    for (const via of entry.via || []) {
      if (typeof via === 'string' && isOpen(via, seen)) open = true;
    }
    memo.set(name, open);
    return open;
  };

  const open = [];
  const patched = [];
  for (const [name, entry] of Object.entries(vulnerabilities)) {
    (isOpen(name) ? open : patched).push({ name, entry });
  }
  const byName = (a, b) => a.name.localeCompare(b.name);
  return { open: open.sort(byName), patched: patched.sort(byName) };
}

function describe({ name, entry }) {
  const advisories = advisoriesOf(entry);
  if (advisories.length > 0) {
    const links = advisories.map((a) => `[${a.title}](${a.url})`).join('; ');
    return `- \`${name}\` (${entry.severity}): ${links}`;
  }
  const via = (entry.via || []).filter((v) => typeof v === 'string');
  return `- \`${name}\` (${entry.severity}): through ${via.map((v) => `\`${v}\``).join(', ')}`;
}

function summarize(audit, lock) {
  const lines = ['', '## npm audit', ''];
  if (!audit || typeof audit.vulnerabilities !== 'object' || audit.vulnerabilities === null) {
    const message = audit && audit.error ? `: ${audit.error.summary || audit.error.code}` : '';
    lines.push(`npm audit produced no vulnerability report${message}.`, '', 'Status: **ERROR**');
    return { status: 'ERROR', text: lines.join('\n') + '\n' };
  }

  const { open, patched } = classify(audit, lock);
  if (open.length === 0) {
    lines.push(patched.length === 0 ? 'No known vulnerabilities.' : 'No open vulnerabilities.');
  } else {
    lines.push(`${open.length} package(s) with open vulnerabilities:`, '', ...open.map(describe));
  }
  if (patched.length > 0) {
    lines.push(
      '',
      `${patched.length} package(s) npm audit still lists, patched in \`vendor/\` (see \`vendor/README.md\`; ` +
        'npm audit matches name and version and ignores the patched tarball):',
      '',
      ...patched.map(describe),
    );
  }
  const status = open.length === 0 ? 'PASS' : 'FINDINGS';
  lines.push('', `Status: **${status}**`);
  return { status, text: lines.join('\n') + '\n' };
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

if (require.main === module) {
  const [auditFile, lockFile = 'package-lock.json'] = process.argv.slice(2);
  if (!auditFile) {
    console.error('usage: npm-audit-summary.cjs <npm-audit.json> [package-lock.json]');
    process.exit(2);
  }
  process.stdout.write(summarize(readJson(auditFile), readJson(lockFile)).text);
}

module.exports = { classify, summarize };
