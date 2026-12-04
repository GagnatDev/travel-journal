#!/usr/bin/env node
// Fails if the production client build contains React development code (jsxDEV /
// the development JSX runtime) or the debug build of the Workbox service worker.
// Guards against regressions like issue #166: a build shell with
// NODE_ENV=development or NODE_ENV=test makes `vite build` emit dev code.
//
// Usage: node scripts/check-production-bundle.mjs [distDir]   (default: dist)

import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const clientRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.resolve(clientRoot, process.argv[2] ?? 'dist');

/** Markers that only exist in development builds. */
const checks = [
  {
    label: 'React dev JSX runtime (jsxDEV)',
    pattern: /\bjsxDEV\b/,
    scope: 'all',
  },
  {
    label: 'React development JSX runtime message',
    pattern:
      /Static children should always be an array\. You are likely explicitly calling React\.jsxs or React\.jsxDEV/,
    scope: 'all',
  },
  {
    label: 'Workbox debug runtime (__WB_DISABLE_DEV_LOGS)',
    pattern: /__WB_DISABLE_DEV_LOGS/,
    scope: 'sw',
  },
];

function listFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(full));
    else if (entry.isFile() && /\.(m?js)$/.test(entry.name)) out.push(full);
  }
  return out;
}

let files;
try {
  if (!statSync(distDir).isDirectory()) throw new Error('not a directory');
  files = listFiles(distDir);
} catch {
  console.error(`check-production-bundle: ${distDir} not found. Run the client build first.`);
  process.exit(1);
}

const swFile = path.join(distDir, 'sw.js');
if (!files.includes(swFile)) {
  console.error(
    `check-production-bundle: ${swFile} not found (service worker missing from build).`,
  );
  process.exit(1);
}
if (files.length < 2) {
  console.error(`check-production-bundle: no JS bundles found in ${distDir}.`);
  process.exit(1);
}

const failures = [];
for (const file of files) {
  const source = readFileSync(file, 'utf8');
  for (const check of checks) {
    if (check.scope === 'sw' && file !== swFile) continue;
    const matches = source.match(new RegExp(check.pattern.source, 'g'));
    if (matches) {
      failures.push(`${path.relative(distDir, file)}: ${check.label} (${matches.length}x)`);
    }
  }
}

if (failures.length > 0) {
  console.error('check-production-bundle: development code found in the production build:');
  for (const f of failures) console.error(`  - ${f}`);
  console.error(
    'Check that the build ran with NODE_ENV unset or "production", and that packages/client/vite.config.ts still pins process.env.NODE_ENV to "production" for builds.',
  );
  process.exit(1);
}

console.log(
  `check-production-bundle: OK (${files.length} JS files checked in ${path.relative(process.cwd(), distDir) || '.'}; no jsxDEV, no Workbox debug runtime).`,
);
