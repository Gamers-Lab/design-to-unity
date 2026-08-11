#!/usr/bin/env node
/* Validates a ui-export package.
 *
 *   node validate.js <package-root|manifest.json> [--quiet]
 *
 * Two passes:
 *   1. structural — interprets references/schema.json directly, so the schema
 *      stays the single source of truth and cannot drift from this checker
 *   2. semantic   — the SPEC rules a schema cannot express: uniqueness,
 *      referential integrity, file existence, group contiguity, no nulls
 *
 * No dependencies. Exit code 1 if any error is found.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const SCHEMA_PATH = path.join(__dirname, '..', 'references', 'schema.json');

/* ------------------------------------------------------------------ *
 * Minimal JSON Schema interpreter — supports exactly the constructs
 * schema.json uses. Anything unrecognised is reported rather than
 * silently skipped, so the schema can never quietly stop being checked.
 * ------------------------------------------------------------------ */

const KNOWN = new Set([
  '$schema', '$id', 'title', 'description', '$defs',
  'type', 'const', 'enum', 'required', 'properties', 'additionalProperties',
  'items', 'minItems', 'maxItems', 'minLength', 'minimum', 'maximum', 'pattern', '$ref',
]);

function typeOf(v) {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  return typeof v;
}

function checkSchema(value, schema, at, root, errors) {
  for (const kw of Object.keys(schema)) {
    if (!KNOWN.has(kw)) errors.push(`${at}: schema uses unsupported keyword "${kw}" — validator needs updating`);
  }

  if (schema.$ref) {
    const target = schema.$ref.replace(/^#\//, '').split('/')
      .reduce((o, k) => (o ? o[k] : undefined), root);
    if (!target) { errors.push(`${at}: unresolvable $ref ${schema.$ref}`); return; }
    return checkSchema(value, target, at, root, errors);
  }

  if (schema.const !== undefined && value !== schema.const) {
    errors.push(`${at}: expected ${JSON.stringify(schema.const)}, got ${JSON.stringify(value)}`);
    return;
  }

  if (schema.enum && !schema.enum.includes(value)) {
    errors.push(`${at}: ${JSON.stringify(value)} is not one of ${schema.enum.join(' | ')}`);
    return;
  }

  if (schema.type) {
    const t = typeOf(value);
    const ok = schema.type === 'integer'
      ? (t === 'number' && Number.isInteger(value))
      : t === schema.type;
    if (!ok) { errors.push(`${at}: expected ${schema.type}, got ${t}`); return; }
    if (t === 'number' && !Number.isFinite(value)) { errors.push(`${at}: number must be finite`); return; }
  }

  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) errors.push(`${at}: ${value} < minimum ${schema.minimum}`);
    if (schema.maximum !== undefined && value > schema.maximum) errors.push(`${at}: ${value} > maximum ${schema.maximum}`);
  }

  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) errors.push(`${at}: string shorter than ${schema.minLength}`);
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) {
      errors.push(`${at}: ${JSON.stringify(value)} does not match ${schema.pattern}`);
    }
  }

  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) errors.push(`${at}: needs at least ${schema.minItems} item(s)`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push(`${at}: allows at most ${schema.maxItems} item(s)`);
    if (schema.items) value.forEach((v, i) => checkSchema(v, schema.items, `${at}[${i}]`, root, errors));
  }

  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const key of schema.required || []) {
      if (!(key in value)) errors.push(`${at}: missing required field "${key}"`);
    }
    const props = schema.properties || {};
    for (const [key, sub] of Object.entries(value)) {
      if (props[key]) checkSchema(sub, props[key], `${at}.${key}`, root, errors);
      else if (schema.additionalProperties === false) errors.push(`${at}: unexpected field "${key}"`);
    }
  }
}

/* ------------------------------------------------------------------ *
 * Semantic pass — SPEC §6
 * ------------------------------------------------------------------ */

function findNulls(value, at, errors) {
  if (value === null) { errors.push(`${at}: null is not allowed anywhere (SPEC §6.1)`); return; }
  if (Array.isArray(value)) value.forEach((v, i) => findNulls(v, `${at}[${i}]`, errors));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) findNulls(v, `${at}.${k}`, errors);
  }
}

function semantic(m, root, errors, warnings) {
  const fontKey = (f) => `${f.family}|${f.weight}|${f.style || 'normal'}`;

  const fonts = new Set();
  (m.fonts || []).forEach((f, i) => {
    const k = fontKey(f);
    if (fonts.has(k)) errors.push(`fonts[${i}]: duplicate (family, weight, style) "${k}"`);
    fonts.add(k);
    if (root && f.file && !fs.existsSync(path.join(root, f.file))) {
      errors.push(`fonts[${i}]: file not found — ${f.file}`);
    }
    if (f.file && f.file.includes('..')) errors.push(`fonts[${i}]: path must not contain ".."`);
    if (!f.tmpAsset) warnings.push(`fonts[${i}]: no tmpAsset; consumers must invent a font asset name`);
  });

  const screenIds = new Set();
  for (const [si, screen] of (m.screens || []).entries()) {
    const S = `screens[${si}](${screen.id})`;
    if (screenIds.has(screen.id)) errors.push(`${S}: duplicate screen id`);
    screenIds.add(screen.id);

    const layerIds = new Set();
    const textKeys = new Set();
    const navRefs = [];
    const groupRuns = [];

    for (const [li, layer] of (screen.layers || []).entries()) {
      const L = `${S}.layers[${li}](${layer.id})`;

      if (layerIds.has(layer.id)) errors.push(`${L}: duplicate layer id within screen`);
      layerIds.add(layer.id);

      if (layer.interactable && !layer.action) errors.push(`${L}: interactable layer needs an "action"`);
      if (!layer.interactable && layer.action) warnings.push(`${L}: has "action" but is not interactable`);
      if (!layer.interactable && layer.interaction) warnings.push(`${L}: has "interaction" but is not interactable`);

      const it = layer.interaction;
      if (it) {
        if (it.transition === 'colorTint' && !it.tint) errors.push(`${L}: transition "colorTint" requires "tint"`);
        if (it.transition === 'spriteSwap' && (!it.states || Object.keys(it.states).length === 0)) {
          errors.push(`${L}: transition "spriteSwap" requires at least one entry in "states"`);
        }
      }

      // group runs must be contiguous
      const last = groupRuns[groupRuns.length - 1];
      if (!last || last.g !== layer.group) groupRuns.push({ g: layer.group, at: L });

      if (layer.navigation) {
        for (const [dir, target] of Object.entries(layer.navigation)) {
          if (target) navRefs.push({ at: `${L}.navigation.${dir}`, target });
        }
      }

      const sprites = [layer.sprite, ...Object.values((it && it.states) || {})].filter(Boolean);
      for (const sp of sprites) {
        if (sp.file.includes('..')) errors.push(`${L}: sprite path must not contain ".."`);
        if (root && !fs.existsSync(path.join(root, sp.file))) errors.push(`${L}: sprite not found — ${sp.file}`);
        if (m.spriteScale && sp.scale !== m.spriteScale) {
          warnings.push(`${L}: sprite scale ${sp.scale} differs from manifest spriteScale ${m.spriteScale}`);
        }
        if (sp.nineSlice && !sp.nineSliceSpritePx) {
          warnings.push(`${L}: has nineSlice but no nineSliceSpritePx; consumers must convert it themselves`);
        }
        if (sp.nineSliceSpritePx && sp.nineSlice) {
          for (const side of ['left', 'right', 'top', 'bottom']) {
            const expected = sp.nineSlice[side] * sp.scale;
            if (Math.abs(sp.nineSliceSpritePx[side] - expected) > 0.001) {
              errors.push(`${L}: nineSliceSpritePx.${side} (${sp.nineSliceSpritePx[side]}) != nineSlice.${side} x scale (${expected})`);
            }
          }
        }
      }

      // F-8: Unity's built-in SpriteSwap keeps the RectTransform, so a state
      // sprite whose rect differs from the base is silently squashed. Our own
      // builder repositions and resizes, but only in rich mode — worth naming.
      if (it && it.states && layer.sprite) {
        for (const [name, st] of Object.entries(it.states)) {
          const a = layer.sprite.rect, b = st.rect;
          const drift = Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y),
                                 Math.abs(a.width - b.width), Math.abs(a.height - b.height));
          if (drift > 0.5) {
            warnings.push(`${L}: state "${name}" rect differs from the base sprite by ${drift.toFixed(2)}px — ` +
                          `consumers using built-in sprite swap will squash it; requires a rect-aware consumer`);
          }
          const keys = new Set((layer.texts || []).map((x) => x.key));
          for (const st2 of st.texts || []) {
            if (!keys.has(st2.key)) {
              errors.push(`${L}: state "${name}" recolours "${st2.key}", which is not a text run on this layer`);
            }
          }
        }
      }

      for (const [ti, t] of (layer.texts || []).entries()) {
        const T = `${L}.texts[${ti}]`;
        if (textKeys.has(t.key)) errors.push(`${T}: duplicate text key "${t.key}" within screen`);
        textKeys.add(t.key);

        const k = fontKey({ family: t.font.family, weight: t.font.weight, style: t.font.style });
        if (!fonts.has(k)) errors.push(`${T}: font "${k}" is not declared in fonts[]`);

        if (t.baked && !layer.sprite) errors.push(`${T}: marked baked but the layer has no sprite to be baked into`);
        if (t.content.trim() !== t.content) errors.push(`${T}: content has untrimmed whitespace (SPEC §5.5)`);
        if (/\s{2,}|\n/.test(t.content)) errors.push(`${T}: content must be a single line with collapsed whitespace`);
        if (t.rect.height > 0 && (t.baselineY < t.rect.y || t.baselineY > t.rect.y + t.rect.height)) {
          warnings.push(`${T}: baselineY ${t.baselineY} falls outside the run's rect`);
        }
      }
    }

    for (const { at, target } of navRefs) {
      if (!layerIds.has(target)) errors.push(`${at}: navigation target "${target}" is not a layer in this screen`);
    }

    const seenGroups = new Set();
    for (const run of groupRuns) {
      if (run.g === undefined) continue;
      if (seenGroups.has(run.g)) errors.push(`${run.at}: group "${run.g}" is not contiguous (SPEC §5.1)`);
      seenGroups.add(run.g);
    }
  }
}

/* ------------------------------------------------------------------ */

function main() {
  const args = process.argv.slice(2);
  const quiet = args.includes('--quiet');
  const target = args.find((a) => !a.startsWith('--'));
  if (!target) {
    console.error('usage: node validate.js <package-root|manifest.json> [--quiet]');
    process.exit(2);
  }

  const stat = fs.existsSync(target) ? fs.statSync(target) : null;
  if (!stat) { console.error(`not found: ${target}`); process.exit(2); }
  const manifestPath = stat.isDirectory() ? path.join(target, 'manifest.json') : target;
  const root = path.dirname(manifestPath);

  if (!fs.existsSync(manifestPath)) { console.error(`no manifest.json in ${target}`); process.exit(2); }

  const raw = fs.readFileSync(manifestPath, 'utf8');
  let manifest;
  try { manifest = JSON.parse(raw); }
  catch (e) { console.error(`manifest is not valid JSON: ${e.message}`); process.exit(1); }

  const schema = JSON.parse(fs.readFileSync(SCHEMA_PATH, 'utf8'));

  const errors = [];
  const warnings = [];

  findNulls(manifest, 'manifest', errors);
  checkSchema(manifest, schema, 'manifest', schema, errors);
  if (manifest.screens) semantic(manifest, root, errors, warnings);

  // version handshake, reported rather than assumed
  const specMajor = 1;
  const major = Number(String(manifest.formatVersion || '').split('.')[0]);
  if (Number.isFinite(major) && major !== specMajor) {
    errors.push(`manifest.formatVersion: major version ${major} — this validator implements ${specMajor}.x`);
  }

  const name = manifest.project ? manifest.project.name : path.basename(root);
  if (!quiet) {
    console.log(`ui-export validation — ${name}`);
    console.log(`  manifest: ${manifestPath}`);
    if (manifest.screens) {
      const layers = manifest.screens.reduce((n, s) => n + (s.layers || []).length, 0);
      const texts = manifest.screens.reduce((n, s) => n + (s.layers || []).reduce((m, l) => m + (l.texts || []).length, 0), 0);
      console.log(`  ${manifest.screens.length} screen(s), ${layers} layer(s), ${texts} text run(s)`);
    }
  }

  for (const w of warnings) console.log(`  warn  ${w}`);
  for (const e of errors) console.log(`  ERROR ${e}`);

  if (errors.length) {
    console.log(`\nINVALID — ${errors.length} error(s), ${warnings.length} warning(s)`);
    process.exit(1);
  }
  console.log(`\nVALID — 0 errors, ${warnings.length} warning(s)`);
}

main();
