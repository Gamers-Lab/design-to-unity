/* Finds Playwright wherever it happens to live.
 *
 * The skill is usually installed outside the project it is working on (in
 * ~/.claude/skills/...), so a plain require('playwright') resolves against the
 * skill's own folder and misses a project-local install entirely. This tries,
 * in order: the working directory, this file's own resolution path, then the
 * usual global roots — and if none has it, says exactly what to run.
 */

'use strict';

const path = require('path');
const { createRequire } = require('module');
const { execFileSync } = require('child_process');

function globalRoots() {
  const roots = [];
  try {
    roots.push(execFileSync('npm', ['root', '-g'], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000,
    }).trim());
  } catch (e) { /* npm not on PATH; fall back to the well-known locations */ }

  roots.push(
    '/usr/local/lib/node_modules',
    '/usr/lib/node_modules',
    '/opt/node22/lib/node_modules',
    '/opt/homebrew/lib/node_modules',
  );
  if (process.env.APPDATA) roots.push(path.join(process.env.APPDATA, 'npm', 'node_modules'));
  return roots.filter(Boolean);
}

function resolve() {
  const attempts = [];
  const names = ['playwright', 'playwright-core'];

  if (process.env.PLAYWRIGHT_MODULE) names.unshift(process.env.PLAYWRIGHT_MODULE);

  // 1. from the working directory — where a project-local install lives
  const cwdRequire = createRequire(path.join(process.cwd(), 'package.json'));
  for (const name of names) {
    try { return { api: cwdRequire(name), from: 'project (' + name + ')' }; }
    catch (e) { attempts.push(process.cwd() + ' → ' + name); }
  }

  // 2. relative to this file
  for (const name of names) {
    try { return { api: require(name), from: 'skill (' + name + ')' }; }
    catch (e) { attempts.push(__dirname + ' → ' + name); }
  }

  // 3. global installs
  for (const root of globalRoots()) {
    for (const name of names) {
      const full = path.join(root, name);
      try { return { api: require(full), from: 'global (' + full + ')' }; }
      catch (e) { attempts.push(full); }
    }
  }

  throw new Error(
    'Playwright not found — this skill needs a headless browser to measure the design.\n\n' +
    'Install it once, shared across projects, rather than per project:\n\n' +
    '  npm install -g playwright\n' +
    '  npx playwright install chromium\n\n' +
    'Or set a shared browser location so Chromium is only downloaded once:\n\n' +
    '  export PLAYWRIGHT_BROWSERS_PATH="$HOME/.cache/ms-playwright"\n\n' +
    'If Playwright is somewhere unusual, point at it directly:\n\n' +
    '  PLAYWRIGHT_MODULE=/path/to/playwright node <script>\n\n' +
    'Looked in:\n  ' + attempts.join('\n  '));
}

const resolved = resolve();

module.exports = {
  chromium: resolved.api.chromium,
  playwright: resolved.api,
  resolvedFrom: resolved.from,
};
