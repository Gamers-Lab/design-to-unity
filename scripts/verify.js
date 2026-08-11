#!/usr/bin/env node
/* Fidelity check for a ui-export package.
 *
 *   node verify.js <config.js> [--package <dir>] [--write]
 *
 * For every screen: rebuild it from the manifest ALONE — sprites at their
 * recorded rects, text from the recorded copy, fonts loaded from the package's
 * own TTFs — then pixel-diff against a fresh render of the source design.
 *
 * This is the same job the Unity consumer does, so a clean result means the
 * manifest is sufficient rather than merely plausible. --write records the
 * result into manifest.screens[].verification.
 *
 * Exit code 1 if any screen exceeds the structural-difference threshold.
 */

'use strict';

const { chromium } = require('./lib/browser');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf('--' + n); return i === -1 ? d : argv[i + 1]; };

const configPath = path.resolve(argv.find((a) => !a.startsWith('--')) || 'ui-export.config.js');
const config = require(configPath);
const PKG = path.resolve(arg('package', config.out || 'ui-export-package'));
const WRITE = argv.includes('--write');
const THRESHOLD = Number(arg('threshold', 0.001));   // 0.1% of pixels, SPEC §10


const manifest = JSON.parse(fs.readFileSync(path.join(PKG, 'manifest.json'), 'utf8'));
const { width: W, height: H } = manifest.designResolution;
const SPRITE_SCALE = manifest.spriteScale || 1;
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/* Fonts come from the package, which also proves the shipped TTFs are correct. */
// F-1: a bare filesystem path is not a URL. On Windows the backslashes are read
// as CSS escape sequences, every face 404s, and the diff blames the text.
const fontCss = manifest.fonts.map((f) =>
  `@font-face{font-family:'${f.family}';font-weight:${f.weight};font-style:${f.style};` +
  `src:url('${pathToFileURL(path.join(PKG, f.file)).href}') format('truetype');}`).join('\n');

function reconstruct(screen) {
  const parts = [];
  for (const layer of screen.layers) {
    if (layer.sprite) {
      const r = layer.sprite.rect;
      parts.push(`<img src="${layer.sprite.file}" style="position:absolute;left:${r.x}px;top:${r.y}px;` +
                 `width:${r.width}px;height:${r.height}px">`);
    }
    for (const t of layer.texts) {
      if (t.baked) continue;
      const f = t.font;
      // line-height set to the run's own inline-box height zeroes the half-leading,
      // so glyphs land on the recorded baseline
      parts.push(`<span style="position:absolute;left:${t.rect.x}px;top:${t.rect.y}px;` +
                 `line-height:${t.rect.height}px;white-space:pre;font-family:'${f.family}';` +
                 `font-size:${f.size}px;font-weight:${f.weight};font-style:${f.style || 'normal'};` +
                 `letter-spacing:${f.letterSpacing}px;color:${t.color}">${esc(t.content)}</span>`);
    }
  }
  return `<!doctype html><meta charset="utf-8"><style>${fontCss}
html,body{margin:0;background:#000}
.screen{position:relative;width:${W}px;height:${H}px;overflow:hidden}</style>
<div class="screen">${parts.join('\n')}</div>`;
}

const DIFF = async ([a, b, W, H]) => {
  const load = (d) => new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.src = 'data:image/png;base64,' + d; });
  const [ia, ib] = await Promise.all([load(a), load(b)]);
  const px = (img) => {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(img, 0, 0, W, H); return x.getImageData(0, 0, W, H).data;
  };
  const da = px(ia), db = px(ib);
  const out = document.createElement('canvas'); out.width = W; out.height = H;
  const octx = out.getContext('2d'); const img = octx.createImageData(W, H);
  let hard = 0, soft = 0; const tiles = {};
  for (let i = 0; i < da.length; i += 4) {
    const d = Math.max(Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]), Math.abs(da[i + 2] - db[i + 2]));
    if (d > 40) {
      hard++;
      const p = i / 4;
      const k = `${Math.floor(p / W / 64) * 64}:${Math.floor((p % W) / 64) * 64}`;
      tiles[k] = (tiles[k] || 0) + 1;
    } else if (d > 12) soft++;
    img.data[i] = d > 40 ? 255 : 0;
    img.data[i + 1] = d > 12 && d <= 40 ? 200 : 0;
    img.data[i + 3] = d > 12 ? 255 : 40;
  }
  octx.putImageData(img, 0, 0);
  const top = Object.entries(tiles).sort((p, q) => q[1] - p[1]).slice(0, 8)
    .map(([k, v]) => { const [y, x] = k.split(':'); return `y=${y} x=${x} (${v}px)`; });
  return { hard, soft, top, diffPng: out.toDataURL('image/png').split(',')[1] };
};

(async () => {
  const outDir = path.join(PKG, '_verify');
  fs.mkdirSync(outDir, { recursive: true });

  // F-2: same rasterisation on both sides — grayscale AA and a fixed colour
  // profile — or text alone shows up as structural difference.
  const browser = await chromium.launch({ args: ['--disable-lcd-text', '--force-color-profile=srgb'] });

  // F-4: the reconstruction places 2x sprites at 1x and the browser downsamples
  // them; the source renders at 1x with analytic AA. That asymmetry alone puts
  // thousands of hard differences on byte-correct hairline artwork. Rendering
  // both at sprite scale and pushing both through one identical downscale makes
  // the instrument symmetric. A 1-design-px error is still 2 device px going in,
  // so detection is unaffected.
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: Number(arg('dsf', 0)) || SPRITE_SCALE });

  let failed = 0;
  console.log(`fidelity check — ${manifest.project.name}\n`);

  for (const screen of manifest.screens) {
    const src = config.screens.find((s) => s.id === screen.id);
    if (!src) { console.log(`  ${screen.id}: no source screen in config — skipped`); continue; }

    const missing = [];
    page.removeAllListeners('requestfailed');
    page.on('requestfailed', (r) => missing.push(r.url()));

    const htmlPath = path.join(PKG, `_verify-${screen.id}.html`);
    fs.writeFileSync(htmlPath, reconstruct(screen));
    await page.goto('file://' + htmlPath);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(900);
    await page.screenshot({ path: path.join(outDir, `${screen.id}-reconstruction.png`), clip: { x: 0, y: 0, width: W, height: H } });
    fs.rmSync(htmlPath);

    await page.goto(src.url, { waitUntil: 'networkidle' });
    if (src.prepare) await page.evaluate(src.prepare);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(src.settleMs || 900);
    const box = await page.evaluate((sel) => {
      const r = document.querySelector(sel).getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    }, src.root || 'body');
    await page.screenshot({ path: path.join(outDir, `${screen.id}-original.png`), clip: box });

    const a = fs.readFileSync(path.join(outDir, `${screen.id}-original.png`)).toString('base64');
    const b = fs.readFileSync(path.join(outDir, `${screen.id}-reconstruction.png`)).toString('base64');
    const res = await page.evaluate(DIFF, [a, b, W, H]);
    fs.writeFileSync(path.join(outDir, `${screen.id}-diff.png`), Buffer.from(res.diffPng, 'base64'));

    const total = W * H;
    const ratio = res.hard / total;
    const ok = ratio <= THRESHOLD && missing.length === 0;
    if (!ok) failed++;

    console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${screen.id}`);
    console.log(`        structural ${res.hard.toLocaleString()} / ${total.toLocaleString()} (${(ratio * 100).toFixed(4)}%)` +
                `   antialiasing ${res.soft.toLocaleString()}`);
    if (!ok && res.top.length) console.log(`        hotspots: ${res.top.slice(0, 4).join(', ')}`);
    if (missing.length) console.log(`        MISSING ASSETS: ${[...new Set(missing)].slice(0, 5).join(', ')}`);

    if (WRITE) {
      screen.verification = {
        method: 'manifest-reconstruction-diff',
        structuralPixels: res.hard,
        antialiasPixels: res.soft,
        totalPixels: total,
      };
    }
  }

  await browser.close();

  if (WRITE) {
    fs.writeFileSync(path.join(PKG, 'manifest.json'), JSON.stringify(manifest, null, 2));
    console.log('\nverification results written into manifest.json');
  }

  console.log(`\n${failed ? `${failed} screen(s) FAILED` : 'all screens within threshold'} ` +
              `(threshold ${(THRESHOLD * 100).toFixed(2)}% structural)`);
  console.log(`renders in ${outDir}`);
  process.exit(failed ? 1 : 0);
})();
