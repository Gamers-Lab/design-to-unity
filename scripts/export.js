#!/usr/bin/env node
/* Slices one or more HTML/CSS screens into a ui-export v1 package.
 *
 *   node export.js <config.js> [--out <dir>] [--scale 2]
 *
 * Text is exported as data, never baked into sprites, so the consumer renders
 * it live and it stays crisp and localisable. See references/SPEC.md.
 *
 * Everything project-specific lives in the config; this file knows only the
 * format. See references/authoring-a-config.md.
 */

'use strict';

const { chromium } = require('./lib/browser');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf('--' + n); return i === -1 ? d : argv[i + 1]; };

const configPath = path.resolve(argv.find((a) => !a.startsWith('--')) || 'ui-export.config.js');
const config = require(configPath);
const OUT = path.resolve(arg('out', config.out || 'ui-export-package'));
const SCALE = Number(arg('scale', config.spriteScale || 2));
const DESIGN = config.designResolution;

/* Shared with verify.js: grayscale AA and a fixed colour profile, so the
   exporter and the verifier rasterise the same way. */
const BROWSER_ARGS = ['--disable-lcd-text', '--force-color-profile=srgb'];

const round = (n) => Math.round(n * 1000) / 1000;

function toHex(css) {
  const m = css.match(/rgba?\(([^)]+)\)/);
  if (!m) return css;
  const p = m[1].split(',').map((s) => parseFloat(s.trim()));
  const a = p.length > 3 ? p[3] : 1;
  const h = (v) => Math.round(v).toString(16).padStart(2, '0');
  return '#' + h(p[0]) + h(p[1]) + h(p[2]) + (a < 1 ? h(a * 255) : '');
}

function unityRect(r) {
  return {
    anchorMin: [0, 1], anchorMax: [0, 1], pivot: [0, 1],
    anchoredPosition: [round(r.x), round(-r.y)],
    sizeDelta: [round(r.width), round(r.height)],
  };
}

/* Localisation keys: stable, readable, unique within a screen. */
function makeKeyFactory(screenId) {
  const used = new Set();
  return (layerId, content, index) => {
    let slug = content.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24);
    slug = slug.replace(/_+$/, '');
    if (!slug) slug = `t${index}`;
    if (!/^[a-z]/.test(slug)) slug = 't_' + slug;
    let key = `${screenId}.${layerId}.${slug}`;
    if (used.has(key)) key = `${key}_${index}`;
    used.add(key);
    return key;
  };
}

/* ------------------------------------------------------------------ *
 * In-page helpers
 * ------------------------------------------------------------------ */

/* Idempotent: a design that re-renders on hover (React state, say) replaces the
   wrappers, so this is re-run after every state change and must not double-wrap. */
const WRAP_TEXT_NODES = (rootSel) => {
  const root = document.querySelector(rootSel);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) {
    const n = walker.currentNode;
    if (!n.nodeValue.trim()) continue;
    if (n.parentNode && n.parentNode.hasAttribute && n.parentNode.hasAttribute('data-text-node')) continue;
    nodes.push(n);
  }
  nodes.forEach((n, i) => {
    const s = document.createElement('span');
    s.setAttribute('data-text-node', String(i));
    n.parentNode.insertBefore(s, n);
    s.appendChild(n);
  });
  return root.querySelectorAll('[data-text-node]').length;
};

const MEASURE = ({ comp, allSelectors, rootSel }) => {
  const root = document.querySelector(rootSel);
  const origin = root.getBoundingClientRect();
  const el = document.querySelector(comp.sel);
  if (!el) return { error: `no element matches ${comp.sel}` };

  const b = el.getBoundingClientRect();
  const rel = (r) => ({ x: r.x - origin.x, y: r.y - origin.y, width: r.width, height: r.height });

  const nested = allSelectors
    .filter((s) => s !== comp.sel)
    .filter((s) => { const n = document.querySelector(s); return n && n !== el && el.contains(n); });

  // F-7: text can be present, sized and yet invisible — opacity 0 on the run or
  // any ancestor is common state machinery in interactive designs. Exporting it
  // as a live run makes consumers draw something the design does not show.
  const effectiveOpacity = (node) => {
    let o = 1;
    for (let e = node; e && e !== document.documentElement; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.visibility === 'hidden' || cs.display === 'none') return 0;
      o *= parseFloat(cs.opacity);
      if (!(o > 0)) return 0;
    }
    return o;
  };

  const hidden = [];
  const metrics = document.createElement('canvas').getContext('2d');
  const texts = [...el.querySelectorAll('[data-text-node]')]
    .filter((t) => !nested.some((s) => { const n = document.querySelector(s); return n && n.contains(t); }))
    .map((t) => {
      const r = t.getBoundingClientRect();
      const s = getComputedStyle(t);
      metrics.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
      const m = metrics.measureText(t.textContent);
      const rr = rel(r);
      return {
        content: t.textContent.replace(/\s+/g, ' ').trim(),
        // F-6: a wrapped run cannot be represented — one run is drawn on one line
        lines: t.getClientRects().length,
        invisible: effectiveOpacity(t) === 0,
        rect: rr,
        baselineY: rr.y + m.fontBoundingBoxAscent,
        offsetInParent: { x: r.x - b.x, y: r.y - b.y },
        font: {
          family: s.fontFamily.split(',')[0].replace(/["']/g, ''),
          size: parseFloat(s.fontSize),
          weight: Number(s.fontWeight),
          style: s.fontStyle === 'italic' ? 'italic' : 'normal',
          letterSpacing: s.letterSpacing === 'normal' ? 0 : parseFloat(s.letterSpacing),
          lineHeight: s.lineHeight === 'normal' ? 0 : parseFloat(s.lineHeight),
        },
        color: s.color,
        align: ['center', 'right'].includes(s.textAlign) ? s.textAlign : 'left',
      };
    })
    .filter((t) => t.content.length > 0 && (t.rect.width > 0 || t.rect.height > 0))
    .filter((t) => { if (t.invisible) hidden.push(t.content); return !t.invisible; });

  return { rect: rel(b), absolute: { x: b.x, y: b.y }, origin: { x: origin.x, y: origin.y },
           texts, nested, hidden };
};

/* ------------------------------------------------------------------ *
 * Sprite capture
 * ------------------------------------------------------------------ */

/* Whole-pixel box containing the element, expanded outward on both edges.
   floor(x) with ceil(width) crops the right/bottom edge of anything on a
   fractional coordinate. */
function clipFor(data, pad, pageSize) {
  const x0 = Math.max(0, Math.floor(data.absolute.x) - pad);
  const y0 = Math.max(0, Math.floor(data.absolute.y) - pad);
  // F-3: Playwright silently clips a screenshot at the rendered surface. Without
  // clamping here, a padded capture of an edge-touching element writes a PNG
  // narrower than the manifest records, and every consumer stretches it.
  const x1 = Math.min(pageSize.width, Math.ceil(data.absolute.x + data.rect.width) + pad);
  const y1 = Math.min(pageSize.height, Math.ceil(data.absolute.y + data.rect.height) + pad);
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/* PNG dimensions straight from the IHDR chunk, to prove what was written
   matches what was recorded. */
function pngSize(file) {
  const fd = fs.openSync(file, 'r');
  const head = Buffer.alloc(24);
  fs.readSync(fd, head, 0, 24, 0);
  fs.closeSync(fd);
  return { width: head.readUInt32BE(16), height: head.readUInt32BE(20) };
}

/* The invariant F-3 broke: a sprite's file must be exactly its recorded size. */
function assertSpriteSize(file, sprite, id, log) {
  try {
    const actual = pngSize(file);
    const [w, h] = sprite.pixelSize;
    if (actual.width !== w || actual.height !== h) {
      log.push(`    ERROR ${id}: PNG is ${actual.width}x${actual.height} but the manifest records ` +
               `${w}x${h} — consumers will stretch it`);
      return false;
    }
  } catch (e) {
    log.push(`    warn: could not read ${file}: ${e.message}`);
  }
  return true;
}

/* Inline visibility beats the cascade. Note the 'important' priority: the
   component show-rules are themselves !important, so a plain inline value would
   lose to them. */
async function setTextRunsHidden(page, hidden) {
  await page.evaluate((hide) => {
    document.querySelectorAll('[data-text-node]').forEach((s) => {
      if (hide) {
        if (s.dataset.pv === undefined) s.dataset.pv = s.style.getPropertyValue('visibility') || '';
        s.style.setProperty('visibility', 'hidden', 'important');
      } else {
        s.style.removeProperty('visibility');
        if (s.dataset.pv) s.style.setProperty('visibility', s.dataset.pv);
        delete s.dataset.pv;
      }
    });
  }, hidden);
}

async function captureSprite(page, { comp, screen, rootSel, nested, clip, file }) {
  const css = [
    'html, body { background: transparent !important; }',
    `${rootSel} { background: ${comp.opaque ? (screen.ground || '#000') : 'transparent'} !important; }`,
    `${rootSel}, ${rootSel} * { visibility: hidden !important; }`,
  ];
  if (comp.selfVisible) css.push(`${comp.sel} { visibility: visible !important; }`);
  for (const s of comp.show || [comp.sel]) css.push(`${s}, ${s} * { visibility: visible !important; }`);
  for (const s of comp.hide || []) css.push(`${s}, ${s} * { visibility: hidden !important; }`);
  for (const s of nested) css.push(`${s}, ${s} * { visibility: hidden !important; }`);
  if (comp.clearBackground) css.push(`${comp.sel} { background: transparent !important; border-color: transparent !important; }`);

  // F-5: text hiding used to be a stylesheet rule at specificity (0,3,0). An
  // ordinary config selector such as `[data-x] > div:nth-child(16) > div:nth-child(4) *`
  // reaches (0,3,2) and wins, which bakes text into the sprite AND exports it
  // live — every translucent glyph then composites twice. An inline declaration
  // marked important outranks any selector, however specific.
  if (!comp.keepText) await setTextRunsHidden(page, true);
  const handle = await page.addStyleTag({ content: css.join('\n') });
  await page.screenshot({ path: file, clip, omitBackground: !comp.opaque });
  await handle.evaluate((n) => n.remove());
  if (!comp.keepText) await setTextRunsHidden(page, false);
}

/* ------------------------------------------------------------------ *
 * Interaction states
 *
 * A design expresses hover/press/select in one of several ways, so the trigger
 * is described in the config rather than assumed:
 *   class: 'is-hover'   toggle a CSS class
 *   hover / press       drive the real pointer, for designs whose states live
 *                       in component state rather than CSS
 *   click               for sticky selection
 *   run / reset         arbitrary page functions for anything else
 * ------------------------------------------------------------------ */

async function applyState(page, comp, cfg, name) {
  // The export convention: each state's look is an absolutely-positioned overlay
  // inside the button, tagged data-state-layer and held at opacity 0. Showing one
  // and hiding its siblings is the whole trigger — no pointer, no class.
  if (cfg.stateLayer) {
    await page.evaluate(([sel, state]) => {
      const el = document.querySelector(sel);
      if (!el) return;
      el.querySelectorAll('[data-state-layer]').forEach((n) => {
        if (n.dataset.pvOpacity === undefined) n.dataset.pvOpacity = n.style.getPropertyValue('opacity') || '';
        const on = n.getAttribute('data-state-layer') === state;
        n.style.setProperty('opacity', on ? '1' : '0', 'important');
      });
    }, [comp.sel, name]);
  }
  if (cfg.class) {
    await page.evaluate(([sel, cls]) => {
      const el = document.querySelector(sel);
      if (el) el.classList.add(cls);
    }, [comp.sel, cfg.class]);
  }
  if (cfg.hover || cfg.press || cfg.click) {
    const target = page.locator(comp.sel).first();
    await target.hover({ force: true });
    if (cfg.click) await target.click({ force: true });
    if (cfg.press) await page.mouse.down();
  }
  if (cfg.run) await page.evaluate(cfg.run, comp.sel);
  await page.waitForTimeout(cfg.settleMs || 120);
}

async function clearState(page, comp, cfg) {
  if (cfg.stateLayer) {
    await page.evaluate((sel) => {
      const el = document.querySelector(sel);
      if (!el) return;
      el.querySelectorAll('[data-state-layer]').forEach((n) => {
        n.style.removeProperty('opacity');
        if (n.dataset.pvOpacity) n.style.setProperty('opacity', n.dataset.pvOpacity);
        delete n.dataset.pvOpacity;
      });
    }, comp.sel);
  }
  if (cfg.press) await page.mouse.up();
  if (cfg.class) {
    await page.evaluate(([sel, cls]) => {
      const el = document.querySelector(sel);
      if (el) el.classList.remove(cls);
    }, [comp.sel, cfg.class]);
  }
  if (cfg.reset) await page.evaluate(cfg.reset, comp.sel);
  // park the pointer somewhere harmless so hover does not linger
  await page.mouse.move(0, 0);
  await page.waitForTimeout(60);
}

/* ------------------------------------------------------------------ */

async function exportScreen(page, screen, spritesDir, spriteRel) {
  await page.goto(screen.url, { waitUntil: 'networkidle' });
  if (screen.prepare) await page.evaluate(screen.prepare);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(screen.settleMs || 400);

  const rootSel = screen.root || 'body';
  const nText = await page.evaluate(WRAP_TEXT_NODES, rootSel);
  const pageSize = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    height: document.documentElement.scrollHeight,
  }));

  const allSelectors = screen.components.map((c) => c.sel);
  const keyFor = makeKeyFactory(screen.id);
  const layers = [];

  for (const comp of screen.components) {
    const data = await page.evaluate(MEASURE, { comp, allSelectors, rootSel });
    if (data.error) { console.log(`    !! ${comp.id}: ${data.error}`); continue; }

    for (const t of data.texts) {
      if (t.lines > 1) {
        console.log(`    warn: ${comp.id} — "${t.content.slice(0, 32)}" wraps across ${t.lines} lines; ` +
                    `a single run is drawn on one line (split it, or use keepText)`);
      }
    }
    if (data.hidden && data.hidden.length) {
      console.log(`    note: ${comp.id} — skipped ${data.hidden.length} invisible text run(s): ` +
                  data.hidden.slice(0, 3).map((s) => JSON.stringify(s.slice(0, 24))).join(', '));
    }

    const layer = {
      id: comp.id,
      type: comp.type,
      interactable: comp.type === 'button',
      rect: {
        x: round(data.rect.x), y: round(data.rect.y),
        width: round(data.rect.width), height: round(data.rect.height),
      },
      anchorHint: { horizontal: comp.anchor[0], vertical: comp.anchor[1] },
      unity: unityRect(data.rect),
      texts: [],
    };
    if (screen.groups && screen.groups[comp.id]) layer.group = screen.groups[comp.id];
    if (comp.action) layer.action = comp.action;
    if (comp.variant) layer.variant = comp.variant;

    if (comp.sprite !== false) {
      const pad = comp.pad || 0;
      const offX = data.origin.x, offY = data.origin.y;
      const clip = clipFor(data, pad, pageSize);

      await captureSprite(page, {
        comp, screen, rootSel, nested: data.nested, clip,
        file: path.join(spritesDir, `${comp.id}.png`),
      });

      const spriteProblems = [];
      layer.sprite = {
        file: `${spriteRel}/${comp.id}.png`,
        rect: { x: round(clip.x - offX), y: round(clip.y - offY), width: clip.width, height: clip.height },
        pixelSize: [clip.width * SCALE, clip.height * SCALE],
        scale: SCALE,
      };
      if (pad) layer.sprite.padding = pad;
      assertSpriteSize(path.join(spritesDir, `${comp.id}.png`), layer.sprite, comp.id, spriteProblems);
      spriteProblems.forEach((line) => console.log(line));

      if (comp.nineSlice) {
        layer.sprite.nineSlice = comp.nineSlice;
        const n = comp.nineSlice;
        layer.sprite.nineSliceSpritePx = {
          left: n.left * SCALE, right: n.right * SCALE, top: n.top * SCALE, bottom: n.bottom * SCALE,
        };
      }
    }

    if (layer.interactable) {
      const mode = comp.interaction || screen.interaction || config.interaction || { transition: 'none' };
      layer.interaction = JSON.parse(JSON.stringify(mode));
    }
    if (screen.navigation && screen.navigation[comp.id]) layer.navigation = screen.navigation[comp.id];

    layer.texts = (comp.noText ? [] : data.texts).map((t, i) => {
      const run = {
        key: keyFor(comp.id, t.content, i),
        content: t.content,
        rect: { x: round(t.rect.x), y: round(t.rect.y), width: round(t.rect.width), height: round(t.rect.height) },
        baselineY: round(t.baselineY),
        offsetInParent: { x: round(t.offsetInParent.x), y: round(t.offsetInParent.y) },
        font: { ...t.font, letterSpacing: round(t.font.letterSpacing), lineHeight: round(t.font.lineHeight) },
        color: toHex(t.color),
        align: t.align,
        unity: unityRect(t.rect),
      };
      if (comp.keepText) run.baked = true;   // painted into the sprite; must not be drawn twice
      return run;
    });

    // Optional per-state artwork. Each state is triggered in the live page and
    // captured the same way as the resting state, so whatever the design does —
    // CSS class, :hover, component state — is what gets exported.
    if (layer.interaction && layer.interaction.transition === 'spriteSwap') {
      const stateCfg = comp.states || screen.states;
      if (!stateCfg || Object.keys(stateCfg).length === 0) {
        console.log(`    warn: ${comp.id} asks for spriteSwap but no states are configured — it will have no visual feedback`);
      } else {
        const states = {};
        for (const [name, cfg] of Object.entries(stateCfg)) {
          await applyState(page, comp, cfg || {}, name);
          await page.evaluate(WRAP_TEXT_NODES, rootSel);      // a re-render may have dropped the wrappers
          const sd = await page.evaluate(MEASURE, { comp, allSelectors, rootSel });

          if (sd.error) {
            console.log(`    !! ${comp.id}:${name}: ${sd.error}`);
          } else {
            const sClip = clipFor(sd, comp.pad || 0, pageSize);
            const fname = `${comp.id}__${name}.png`;
            await captureSprite(page, {
              comp, screen, rootSel, nested: sd.nested, clip: sClip,
              file: path.join(spritesDir, fname),
            });

            const entry = {
              file: `${spriteRel}/${fname}`,
              rect: {
                x: round(sClip.x - sd.origin.x), y: round(sClip.y - sd.origin.y),
                width: sClip.width, height: sClip.height,
              },
              pixelSize: [sClip.width * SCALE, sClip.height * SCALE],
              scale: SCALE,
            };

            // Only colours that actually differ: a filled highlight usually needs
            // dark text where the resting state had light, and swapping the sprite
            // alone would leave the label unreadable.
            const changed = [];
            sd.texts.forEach((t, i) => {
              const base = layer.texts[i];
              if (!base || base.baked) return;
              const hex = toHex(t.color);
              if (hex !== base.color) changed.push({ key: base.key, color: hex });
            });
            if (changed.length) entry.texts = changed;

            const stateProblems = [];
            assertSpriteSize(path.join(spritesDir, fname), entry, comp.id + ':' + name, stateProblems);
            stateProblems.forEach((line) => console.log(line));

            states[name] = entry;
          }
          await clearState(page, comp, cfg || {});
        }
        if (Object.keys(states).length) {
          layer.interaction.states = states;
          const recoloured = Object.values(states).filter((s) => s.texts).length;
          console.log(`      ${comp.id}: ${Object.keys(states).length} state sprite(s)` +
                      (recoloured ? `, ${recoloured} with text recolouring` : ''));
        }
      }
    }

    if (comp.note) layer.note = comp.note;
    layers.push(layer);
  }

  const claimed = layers.reduce((n, l) => n + l.texts.length, 0);
  console.log(`    ${layers.length} layers, ${layers.filter((l) => l.sprite).length} sprites, ` +
              `${claimed} text runs (page has ${nText})`);

  // Text attaches to the nearest enclosing component. If any reaches the layer
  // whose selector IS the screen root, it belongs to something with no component
  // of its own — almost always a missing entry in the config rather than intent.
  const rootLayer = layers.find((l) => {
    const c = screen.components.find((x) => x.id === l.id);
    return c && c.sel === rootSel;
  });
  if (rootLayer && rootLayer.texts.length) {
    console.log(`    warn: ${rootLayer.texts.length} text run(s) fell through to "${rootLayer.id}", ` +
                `which selects the screen root — you are probably missing components`);
    console.log(`          first: ${rootLayer.texts.slice(0, 3).map((t) => JSON.stringify(t.content)).join(', ')}`);
  }
  return layers;
}

/* Identical artwork is stored once. Sprites used by more than one screen move to
   a shared folder; every reference gets a sharedKey so consumers can atlas them. */
function dedupeSprites(screens) {
  const byHash = new Map();
  const spritesOf = (l) => [l.sprite, ...Object.values((l.interaction && l.interaction.states) || {})].filter(Boolean);

  for (const screen of screens) {
    for (const layer of screen.layers) {
      for (const sp of spritesOf(layer)) {
        const abs = path.join(OUT, sp.file);
        const hash = crypto.createHash('sha1').update(fs.readFileSync(abs)).digest('hex').slice(0, 12);
        sp.sharedKey = hash;
        if (!byHash.has(hash)) byHash.set(hash, { file: sp.file, refs: [], screens: new Set() });
        byHash.get(hash).refs.push(sp);
        byHash.get(hash).screens.add(screen.id);
      }
    }
  }

  let removed = 0, shared = 0;
  for (const [hash, entry] of byHash) {
    if (entry.refs.length === 1) continue;

    let canonical = entry.file;
    if (entry.screens.size > 1) {
      const dir = path.join(OUT, 'screens', '_shared', 'sprites');
      fs.mkdirSync(dir, { recursive: true });
      canonical = `screens/_shared/sprites/${hash}-${path.basename(entry.file)}`;
      fs.copyFileSync(path.join(OUT, entry.file), path.join(OUT, canonical));
      shared++;
    }
    for (const sp of entry.refs) {
      if (sp.file !== canonical) {
        const old = path.join(OUT, sp.file);
        if (fs.existsSync(old)) { fs.rmSync(old); removed++; }
        sp.file = canonical;
      }
    }
  }
  if (removed) console.log(`  dedupe: ${removed} duplicate sprite file(s) removed, ${shared} moved to _shared`);
}

/* ------------------------------------------------------------------ */

(async () => {
  console.log(`ui-export — ${config.project.name}`);

  // F-9: a full wipe destroyed READMEs the author had placed in the package.
  // Markdown is documentation, never generated artwork — carry it across.
  const preserved = [];
  const collectDocs = (dir, base) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      const rel = path.join(base, entry.name);
      if (entry.isDirectory()) collectDocs(full, rel);
      else if (entry.name.toLowerCase().endsWith('.md')) preserved.push({ rel, body: fs.readFileSync(full) });
    }
  };
  collectDocs(OUT, '');

  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });

  for (const doc of preserved) {
    const dest = path.join(OUT, doc.rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, doc.body);
  }
  if (preserved.length) console.log(`  kept ${preserved.length} existing .md file(s)`);

  // F-2: LCD subpixel AA makes glyph coverage differ between a page painting
  // text onto opaque ground and a reconstruction painting it over composited
  // images. Both sides must rasterise identically or text alone reads as
  // structural difference.
  const browser = await chromium.launch({ args: BROWSER_ARGS });
  const page = await browser.newPage({
    viewport: { width: DESIGN.width, height: DESIGN.height },
    deviceScaleFactor: SCALE,
  });

  const screens = [];
  for (const screen of config.screens) {
    console.log(`  screen: ${screen.id}`);
    const spriteRel = `screens/${screen.id}/sprites`;
    const spritesDir = path.join(OUT, spriteRel);
    fs.mkdirSync(spritesDir, { recursive: true });

    const layers = await exportScreen(page, screen, spritesDir, spriteRel);
    screens.push({
      id: screen.id,
      name: screen.name,
      spriteDir: spriteRel,
      ...(screen.description ? { description: screen.description } : {}),
      layers,
    });
  }
  await browser.close();

  dedupeSprites(screens);

  // fonts travel with the package
  fs.mkdirSync(path.join(OUT, 'fonts'), { recursive: true });
  const fonts = config.fonts.map((f) => {
    const dest = `fonts/${path.basename(f.source)}`;
    fs.copyFileSync(path.resolve(path.dirname(configPath), f.source), path.join(OUT, dest));
    const out = { family: f.family, weight: f.weight, style: f.style || 'normal', file: dest };
    if (f.tmpAsset !== false) out.tmpAsset = f.tmpAsset || path.basename(f.source).replace(/\.[^.]+$/, '') + ' SDF';
    if (f.license) out.license = f.license;
    if (f.usage) out.usage = f.usage;
    return out;
  });
  for (const lic of config.licenses || []) {
    const dir = path.join(OUT, 'fonts', 'licenses');
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(path.resolve(path.dirname(configPath), lic), path.join(dir, path.basename(lic)));
  }

  const maxSpritePx = Math.max(...screens.flatMap((s) => s.layers)
    .filter((l) => l.sprite).flatMap((l) => l.sprite.pixelSize), 32);
  const pow2 = (n) => { let p = 32; while (p < n) p *= 2; return p; };

  const manifest = {
    format: 'ui-export',
    formatVersion: '1.1.0',
    project: config.project,
    designResolution: DESIGN,
    origin: 'top-left',
    spriteScale: SCALE,
    colorSpace: 'sRGB',
    unitySetup: {
      canvas: { renderMode: 'ScreenSpaceOverlay' },
      canvasScaler: {
        uiScaleMode: 'ScaleWithScreenSize',
        referenceResolution: [DESIGN.width, DESIGN.height],
        screenMatchMode: 'Expand',
        matchWidthOrHeight: 0.5,
      },
      spriteImport: {
        pixelsPerUnit: SCALE * 100,
        meshType: 'FullRect',
        generateMipMaps: false,
        filterMode: 'Bilinear',
        compression: 'Uncompressed',
        maxTextureSize: pow2(maxSpritePx),
        alphaIsTransparency: true,
      },
      ...(config.unityNote ? { note: config.unityNote } : {}),
    },
    fonts,
    ...(config.palette ? { palette: config.palette } : {}),
    screens,
  };

  fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(`\nwrote ${OUT}`);
  console.log(`  ${screens.length} screen(s), ` +
              `${screens.reduce((n, s) => n + s.layers.length, 0)} layers, ` +
              `${screens.reduce((n, s) => n + s.layers.reduce((m, l) => m + l.texts.length, 0), 0)} text runs`);
  console.log(`\nNext: validate, then verify fidelity.`);
})();
