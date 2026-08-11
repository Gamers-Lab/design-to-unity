#!/usr/bin/env node
/* Generates a package's documentation from its manifest.
 *
 *   node package.js <package-root> [--force]
 *
 * Writes two kinds of README:
 *   README.md               general, near-identical every export
 *   screens/<id>/README.md  specific: layer inventory, actions to implement,
 *                           baked runs, verification result, caveats
 *
 * No browser and no dependencies — this runs anywhere Node does, including
 * sandboxes with no network or graphics stack.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const argv = process.argv.slice(2);
const FORCE = argv.includes('--force');
const root = path.resolve(argv.find((a) => !a.startsWith('--')) || '.');
const manifestPath = path.join(root, 'manifest.json');

if (!fs.existsSync(manifestPath)) {
  console.error('No manifest.json in ' + root);
  process.exit(2);
}
const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

const pascal = (id) => id.split('_').filter(Boolean)
  .map((p) => p[0].toUpperCase() + p.slice(1)).join('');
const num = (n) => n.toLocaleString('en-US');

/* ------------------------------------------------------------------ *
 * General README — the same every time, filled in from the manifest
 * ------------------------------------------------------------------ */

function generalReadme() {
  const screens = m.screens.map((s) => {
    const layers = s.layers.length;
    const buttons = s.layers.filter((l) => l.interactable).length;
    const texts = s.layers.reduce((n, l) => n + l.texts.filter((t) => !t.baked).length, 0);
    return `| \`${s.id}\` | ${s.name} | ${layers} | ${buttons} | ${texts} |`;
  }).join('\n');

  const fonts = m.fonts.map((f) =>
    `| ${f.family} ${f.weight} | \`${f.file}\` | ${f.tmpAsset ? '`' + f.tmpAsset + '`' : '—'} | ${f.usage || ''} |`
  ).join('\n');

  const si = (m.unitySetup && m.unitySetup.spriteImport) || {};
  const cs = (m.unitySetup && m.unitySetup.canvasScaler) || {};

  return `# ${m.project.name} — UI package

A \`ui-export\` **${m.formatVersion}** package: sliced artwork plus a manifest
describing position, text, typography, interactivity and gamepad navigation for
every element.

Designed at **${m.designResolution.width}x${m.designResolution.height}**, sprites exported at **${m.spriteScale}x**.

## Screens

| id | name | layers | buttons | text runs |
|---|---|---|---|---|
${screens}

Each screen has its own README with the layer inventory and the actions you need
to implement.

## Building it in Unity

This package contains **no code**. The builder is installed once per project,
separately, so packages stay pure data and the tool can be updated on its own.

1. Install the **UI Builder** tool as \`Assets/UIBuilder/\` (see its own README).
2. Drop this folder anywhere under \`Assets/\`.
3. **Tools → UI Builder**, pick this package and a screen.
4. **Validate**, read what it says, then **Build**.

Leave *Target* empty to create a canvas configured from this manifest, or point
it at an existing canvas to build into that instead.

Canvas settings this package expects:

| | |
|---|---|
| Reference resolution | ${cs.referenceResolution ? cs.referenceResolution.join(' x ') : m.designResolution.width + ' x ' + m.designResolution.height} |
| UI scale mode | ${cs.uiScaleMode || 'ScaleWithScreenSize'} |
| Screen match mode | ${cs.screenMatchMode || 'Expand'}${cs.screenMatchMode === 'Expand' ? ' — letterboxes rather than cropping' : ''} |
| Sprite pixels per unit | ${si.pixelsPerUnit || m.spriteScale * 100} |
| Max texture size | ${si.maxTextureSize || 4096} |
| Compression | ${si.compression || 'Uncompressed'} |

## Fonts

| Face | File | TMP asset | Used for |
|---|---|---|---|
${fonts}

The builder can create the TextMeshPro assets from these TTFs for you. Do not let
TMP fake a weight from another one — every weight used has its real file here.

Licences, where included, are in \`fonts/licenses/\` and must ship with the game.

## Text is not baked into the sprites

Sprites carry chrome and art only. Every string lives in the manifest with its
font, size, weight, letter-spacing, colour and baseline, and TextMeshPro renders
it at build time — so type stays crisp at any resolution and remains
localisable. Each run carries a stable \`key\` for exactly that.

Where an effect could not survive re-rendering, that run is marked \`"baked": true\`
and is already painted into the sprite; the builder skips it so it is never drawn
twice. Any such run is listed in its screen's README.

## Two conversions worth knowing

**Letter spacing** is in pixels here; TextMeshPro wants em/100 of the font size:

    tmpCharacterSpacing = letterSpacing / fontSize * 100

**Vertical text placement** uses \`baselineY\`, not the rect top. Renderers disagree
about where a line box sits inside its leading but agree on the baseline. With
TMP's \`Baseline\` vertical alignment, centre the rect on \`baselineY\`.

## Coordinates

Design pixels, origin top-left, y increasing **downward**. Unity's y axis points
up, which is why every \`unity.anchoredPosition\` has a negative y.

A sprite's \`rect\` may differ slightly from its layer's \`rect\` — whole-pixel
expansion, and padding for glows that spill outside the element. Always position
sprites by the sprite rect.

---

Generated by \`design-to-unity\`. Do not hand-edit: re-running the packager
overwrites this file.
`;
}

/* ------------------------------------------------------------------ *
 * Per-screen README
 * ------------------------------------------------------------------ */

function screenReadme(s) {
  const buttons = s.layers.filter((l) => l.interactable);
  const liveTexts = s.layers.reduce((n, l) => n + l.texts.filter((t) => !t.baked).length, 0);
  const bakedRuns = [];
  s.layers.forEach((l) => l.texts.filter((t) => t.baked).forEach((t) => bakedRuns.push({ layer: l, run: t })));

  const rows = s.layers.map((l) => {
    const r = l.rect;
    const sprite = l.sprite
      ? '`' + path.basename(l.sprite.file) + '`' + (l.sprite.nineSlice ? ' *(9-slice)*' : '')
      : '—';
    const texts = l.texts.filter((t) => !t.baked).length || '—';
    // "button **·button**" would be silly; only mark interactivity the type does not imply
    const kind = l.type + (l.interactable && l.type !== 'button' ? ' **·interactive**' : '');
    return `| \`${l.id}\` | ${kind} | ${r.x}, ${r.y} | ${r.width} x ${r.height} | ${sprite} | ${texts} |`;
  }).join('\n');

  const actionRows = buttons.map((l) =>
    `| \`${l.action}()\` | \`${l.id}\` | ${l.texts.length ? '"' + l.texts[0].content + '"' : ''} |`).join('\n');

  const stateRows = s.layers
    .filter((l) => l.interaction && l.interaction.states)
    .map((l) => {
      const names = Object.keys(l.interaction.states);
      const recol = names.filter((n) => l.interaction.states[n].texts);
      return `| \`${l.id}\` | ${names.join(', ')} | ${recol.length ? recol.join(', ') : '—'} |`;
    }).join('\n');

  const notes = s.layers.filter((l) => l.note)
    .map((l) => `- **\`${l.id}\`** — ${l.note}`).join('\n');

  const fontsUsed = [...new Set(s.layers.flatMap((l) =>
    l.texts.filter((t) => !t.baked).map((t) => t.font.family + ' ' + t.font.weight)))].sort();

  const navCount = s.layers.filter((l) => l.navigation).length;

  let verification = '';
  if (s.verification && s.verification.totalPixels) {
    const v = s.verification;
    const pct = (100 * v.structuralPixels / v.totalPixels).toFixed(4);
    verification =
`## Verified

This screen was rebuilt **from the manifest alone** — sprites at their recorded
rects, text from the recorded copy, fonts, colours and baselines — and pixel-diffed
against a render of the source design:

> **${num(v.structuralPixels)} of ${num(v.totalPixels)} pixels differ (${pct}%)**${v.antialiasPixels ? `, plus ${num(v.antialiasPixels)} pixels of antialiasing noise` : ''}

That is the same job the Unity builder does, so it is evidence the manifest is
sufficient rather than merely plausible.

`;
  }

  return `# ${s.name}

${s.description ? s.description + '\n\n' : ''}\`${s.layers.length}\` layers · \`${buttons.length}\` interactable · \`${liveTexts}\` live text runs${bakedRuns.length ? ` · \`${bakedRuns.length}\` baked` : ''}${navCount ? ` · explicit navigation on \`${navCount}\`` : ''}

${verification}## Actions to implement

${buttons.length === 0 ? 'Nothing interactable in this screen.' :
`The builder generates \`${pascal(s.id)}Actions.cs\` with one empty method per row
below, then wires the buttons to it. The file is written once and never
overwritten, so your implementations survive re-exporting this package.

| Method | Layer | Label |
|---|---|---|
${actionRows}`}

## Layers

In draw order, back to front. Positions are design pixels from the top-left.

| id | type | x, y | size | sprite | texts |
|---|---|---|---|---|---|
${rows}

${stateRows ? `## Interaction states

These buttons carry artwork per state. Where a state also recolours its label,
Unity's built-in SpriteSwap cannot apply it — build with **Rich sprite swap**
enabled so \`UIBuilderButton\` handles the colour and rect as well.

| Layer | States | Recolours text |
|---|---|---|
${stateRows}

` : ''}${bakedRuns.length ? `## Baked text

These strings are painted into their sprite because the effect could not survive
re-rendering. They are recorded in the manifest for reference but the builder
does not draw them, so editing the text means re-exporting the design.

${bakedRuns.map((b) => `- **\`${b.layer.id}\`** — "${b.run.content}"`).join('\n')}

` : ''}${fontsUsed.length ? `## Fonts used here

${fontsUsed.map((f) => '- ' + f).join('\n')}

` : ''}${notes ? `## Notes

${notes}
` : ''}
---

Generated by \`design-to-unity\`. Do not hand-edit: re-running the packager
overwrites this file.
`;
}

/* ------------------------------------------------------------------ */

function write(file, contents) {
  const exists = fs.existsSync(file);
  if (exists && !FORCE) {
    const current = fs.readFileSync(file, 'utf8');
    if (!current.includes('Generated by `design-to-unity`')) {
      console.log('  skipped (hand-written, use --force): ' + path.relative(root, file));
      return;
    }
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, contents);
  console.log('  ' + (exists ? 'updated' : 'wrote  ') + ' ' + path.relative(root, file));
}

console.log('documenting ' + m.project.name);
write(path.join(root, 'README.md'), generalReadme());
for (const s of m.screens) {
  write(path.join(root, 'screens', s.id, 'README.md'), screenReadme(s));
}
console.log('done');
