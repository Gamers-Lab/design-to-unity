#!/usr/bin/env node
/* Proves validate.js actually rejects things.
 *
 *   node test-validate.js <valid-package-root>
 *
 * Takes a package that validates clean, breaks it one way at a time, and checks
 * each break is caught with a message that names the right problem. A validator
 * nobody has tried to fool is not evidence of anything.
 */

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const VALIDATE = path.join(__dirname, 'validate.js');
const src = process.argv[2];
if (!src) { console.error('usage: node test-validate.js <valid-package-root>'); process.exit(2); }

const clone = (o) => JSON.parse(JSON.stringify(o));
const firstButton = (m) => m.screens[0].layers.find((l) => l.interactable);
const firstText = (m) => m.screens[0].layers.find((l) => l.texts.length).texts[0];

/* Each case: break the manifest, and the fragment we expect to see reported. */
const CASES = [
  ['null anywhere', (m) => { firstText(m).font.lineHeight = null; }, 'null is not allowed'],
  ['duplicate layer id', (m) => { m.screens[0].layers[1].id = m.screens[0].layers[0].id; }, 'duplicate layer id'],
  ['duplicate screen id', (m) => { m.screens.push(clone(m.screens[0])); }, 'duplicate screen id'],
  ['dangling navigation', (m) => { firstButton(m).navigation = { up: 'does_not_exist' }; }, 'navigation target'],
  ['interactable without action', (m) => { delete firstButton(m).action; }, 'needs an "action"'],
  ['colorTint without tint', (m) => {
      const b = firstButton(m);
      if (!b.interaction || b.interaction.transition !== 'colorTint') throw new Error('no colorTint button here');
      delete b.interaction.tint;
    }, 'requires "tint"'],
  ['spriteSwap without states', (m) => { const b = firstButton(m); b.interaction = { transition: 'spriteSwap' }; }, 'requires at least one entry'],
  ['undeclared font', (m) => { firstText(m).font.family = 'Comic Sans MS'; }, 'is not declared in fonts'],
  ['bad colour format', (m) => { firstText(m).color = 'rgb(1,2,3)'; }, 'does not match'],
  ['unknown field', (m) => { m.screens[0].layers[0].wobble = true; }, 'unexpected field'],
  ['missing required field', (m) => { delete m.screens[0].layers[0].rect; }, 'missing required field'],
  ['duplicate text key', (m) => {
      const ls = m.screens[0].layers.filter((l) => l.texts.length);
      ls[1].texts[0].key = ls[0].texts[0].key;
    }, 'duplicate text key'],
  ['9-slice inconsistency', (m) => {
      const l = m.screens[0].layers.find((x) => x.sprite && x.sprite.nineSliceSpritePx);
      l.sprite.nineSliceSpritePx.left += 7;
    }, 'nineSliceSpritePx.left'],
  ['untrimmed content', (m) => { firstText(m).content = '  padded  '; }, 'untrimmed whitespace'],
  ['multi-line content', (m) => { firstText(m).content = 'two\nlines'; }, 'single line'],
  ['missing sprite file', (m) => {
      const l = m.screens[0].layers.find((x) => x.sprite);
      l.sprite.file = 'screens/main_menu/sprites/nope.png';
    }, 'sprite not found'],
  ['missing font file', (m) => { m.fonts[0].file = 'fonts/nope.ttf'; }, 'file not found'],
  ['wrong major version', (m) => { m.formatVersion = '2.0.0'; }, 'major version 2'],
  ['bad id pattern', (m) => { m.screens[0].layers[0].id = 'NotSnakeCase'; }, 'does not match'],
  ['non-contiguous group', (m) => {
      const ls = m.screens[0].layers;
      const g = ls.find((l) => l.group);
      const other = ls.find((l) => !l.group && l.id !== g.id);
      // give a far-away layer the same group so the run is broken in two
      other.group = g.group;
      const gi = ls.indexOf(g), oi = ls.indexOf(other);
      if (Math.abs(gi - oi) < 2) throw new Error('test setup: layers too close');
    }, 'not contiguous'],
  ['baked text without sprite', (m) => {
      const l = m.screens[0].layers.find((x) => !x.sprite && x.texts.length);
      l.texts[0].baked = true;
    }, 'no sprite to be baked into'],
  ['bad text key shape', (m) => { firstText(m).key = 'nodots'; }, 'does not match'],
  ['state recolours unknown key', (m) => {
      const l = m.screens[0].layers.find((x) => x.interaction && x.interaction.states);
      if (!l) throw new Error('no spriteSwap states in this package');
      const st = Object.values(l.interaction.states)[0];
      st.texts = [{ key: 'nope.does.not_exist', color: '#ffffff' }];
    }, 'is not a text run on this layer'],
  ['negative dimension', (m) => { m.screens[0].layers[0].rect.width = -10; }, 'minimum'],
  ['non-finite number', (m) => { m.screens[0].layers[0].rect.x = 1e999; }, 'expected number'],
];

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'uiexport-test-'));
fs.cpSync(src, tmp, { recursive: true });
const manifestPath = path.join(tmp, 'manifest.json');
const pristine = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

function run() {
  try {
    execFileSync('node', [VALIDATE, tmp, '--quiet'], { encoding: 'utf8' });
    return { ok: true, out: '' };
  } catch (e) {
    return { ok: false, out: (e.stdout || '') + (e.stderr || '') };
  }
}

let pass = 0, fail = 0;

// the unbroken package must still validate, or every result below is meaningless
fs.writeFileSync(manifestPath, JSON.stringify(pristine, null, 2));
if (!run().ok) {
  console.log('CONTROL FAILED — the source package does not validate; fix that first');
  process.exit(1);
}
console.log('control: unmodified package validates\n');

for (const [name, breakIt, expect] of CASES) {
  const m = clone(pristine);
  try { breakIt(m); } catch (e) { console.log(`  SKIP  ${name} — ${e.message}`); continue; }
  fs.writeFileSync(manifestPath, JSON.stringify(m, null, 2));

  const res = run();
  if (res.ok) {
    console.log(`  MISS  ${name} — validator accepted it`);
    fail++;
  } else if (!res.out.includes(expect)) {
    console.log(`  WRONG ${name} — caught, but not for the expected reason`);
    console.log(`        wanted a message containing: ${expect}`);
    console.log(`        got: ${res.out.split('\n').filter((l) => l.includes('ERROR'))[0] || '(none)'}`);
    fail++;
  } else {
    console.log(`  ok    ${name}`);
    pass++;
  }
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass}/${pass + fail} breakages caught correctly`);
process.exit(fail ? 1 : 0);
