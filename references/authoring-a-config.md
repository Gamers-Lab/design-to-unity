# Authoring a ui-export config

The config is the only project-specific file. It answers one question per
element: **is this artwork, text, or a button?** Everything else follows.

```
node skills/design-to-unity/scripts/export.js   ui-export.config.js
node skills/design-to-unity/scripts/verify.js   ui-export.config.js --write
node skills/design-to-unity/scripts/validate.js ui-export-package
```

Run all three, in that order, every time. `export` produces, `verify` proves it
reconstructs, `validate` proves it conforms.

## Shape

```js
module.exports = {
  out: 'ui-export-package',
  project: { id: 'my-game', name: 'MY GAME' },
  designResolution: { width: 1920, height: 1080 },
  spriteScale: 2,
  interaction: COLOR_TINT,            // default behaviour for every button
  fonts: [{ family, weight, source, license, usage }],
  licenses: ['path/to/OFL.txt'],
  palette: [{ id, value }],
  screens: [{
    id: 'main_menu',
    name: 'Main Menu',
    url: file('index.html'),
    root: '.frame',                   // element the screen lives in
    ground: '#01110b',                // opaque ground for the background sprite
    prepare: () => { /* runs in the page before slicing */ },
    groups: { layer_id: 'group_name' },
    navigation: { layer_id: { up, down, left, right } },
    components: [ ... ],
  }],
};
```

Font `source` paths resolve **relative to the config file**, not the working
directory.

## Component fields

| Field | Meaning |
|---|---|
| `id` | Layer id. `snake_case`, stable across re-exports. |
| `sel` | CSS selector for the element. |
| `type` | `art` \| `panel` \| `button` \| `text`. `button` is what makes it interactable. |
| `anchor` | `[horizontal, vertical]` intent, e.g. `['right','bottom']`. |
| `action` | Required for buttons. PascalCase handler name. |
| `sprite: false` | Pure text — no image is captured. |
| `nineSlice` | `{left,right,top,bottom}` in design px. **Only** when stretching is safe. |
| `pad` | Grow the capture box, for glows that escape the element's bounds. |
| `noText` | Capture the image, ignore the text inside it. |
| `keepText` | Bake the text into the sprite. Runs are still exported, marked `baked`. |
| `show` / `hide` | Override which descendants are painted. |
| `selfVisible` | Paint the element's own box without un-hiding its children. |
| `clearBackground` | Drop the element's own background and border from the capture. |
| `opaque` | Capture on `ground` instead of transparency. For the backmost layer. |
| `variant` | Design variant label, e.g. `selected`. Informational. |
| `note` | Anything surprising. It reaches the generated README. |

## The judgement calls

**Sprite or text?** Text goes in the manifest unless it cannot survive being
re-rendered — a heavy glow, a gradient fill, a warped baseline. Then `keepText`
bakes it and the run is marked `baked` so consumers don't draw it twice.

**One component or two?** Split when the parts have different lifetimes. A
portrait and the HUD chrome over it are two components at the same rect, because
you will want to swap the portrait without touching the chrome.

**9-slice or not?** Only where the middle is genuinely uniform. Omitting
`nineSlice` is a positive statement that the sprite must not be stretched.
A card with a header band, a hatched panel and a progress bar cannot be sliced.

**Nested buttons.** A button inside a panel is excluded from the panel's sprite
automatically, as long as both are components. That is what stops the promo
card's VIEW button from being painted twice.

## When the design follows the export conventions

A design built to the prompt in `README.md` carries its own structure, and the
config becomes close to mechanical:

```js
components: [
  { id: 'menu_new_game', sel: '[data-export="menu_new_game"]',
    type: 'button', anchor: ['left','top'], action: 'NewGame' },
]
```

Attribute selectors sit at specificity (0,1,0), the shallowest useful selector,
and cannot out-specify the exporter's text hiding.

For states, the `stateLayer` trigger understands the overlay convention
directly — it shows the matching `data-state-layer` and hides its siblings:

```js
states: {
  highlighted: { stateLayer: true },
  pressed:     { stateLayer: true },
  selected:    { stateLayer: true },
  disabled:    { stateLayer: true },
}
```

No pointer driving, no class toggling, nothing sticky to reset — which makes it
the most reliable of the triggers.

Two things to handle in `prepare`:

```js
prepare: () => {
  // an item shown in a demonstrated state (data-shown-state) must rest normal
  document.querySelectorAll('[data-state-layer]')
    .forEach((n) => n.style.setProperty('opacity', '0', 'important'));
  // the button-states spec sheet is reference material, not part of the screen
  document.querySelectorAll('[data-spec-sheet]').forEach((n) => n.remove());
},
```

The spec sheet is for *you*, not the export: it lets you check every state was
drawn at the same box as the live instance. The validator flags any state whose
rect drifts from its base by more than 0.5px, which is exactly what a resizing
state produces.

## Interaction states (optional)

Set `interaction: { transition: 'spriteSwap' }` and describe how each state is
triggered. The exporter drives the live page and captures what the design
actually renders, so it works whatever mechanism the design uses:

```js
states: {
  highlighted: { hover: true },                 // drive the real pointer
  pressed:     { hover: true, press: true },
  selected:    { click: true, reset: (sel) => { /* undo sticky selection */ } },
  disabled:    { class: 'is-disabled' },        // or toggle a class
}
```

| Trigger | Use when |
|---|---|
| `class: 'is-x'` | The design exposes states as CSS classes. Simplest and most predictable. |
| `hover` / `press` | States come from `:hover`/`:active`, or from component state driven by mouse events. |
| `click` | Selection is sticky. Pair with `reset` — the exporter cannot know how to deselect. |
| `stateLayer: true` | The design uses the `data-state-layer` overlay convention. The most reliable trigger — nothing is sticky and nothing moves. |
| `run` / `reset` | Anything else. Both are functions evaluated in the page, receiving the selector. |

Set `states` on the screen for a default, or on a component to override it.

Each state is captured exactly like the resting state, and **text colours are
compared against the base**. Any run whose colour changed is recorded, because a
highlight that fills the row needs dark text where the resting state had light —
swapping only the sprite would leave the label unreadable.

Unity's built-in SpriteSwap cannot recolour text or resize per state, which is
why the builder offers `UIBuilderButton` — a Button subclass that can. It is
optional and toggled in the panel.

State sprites are deduplicated like any other, so a design where two states look
identical stores one file.

## Checks the exporter runs for you

- **Fall-through warning.** If text lands on the layer whose selector is the
  screen root, you are missing components. Text attaches to the nearest
  enclosing component, so anything unaccounted for silently ends up on the
  backdrop.
- **Dedup.** Byte-identical sprites are stored once; those used by more than one
  screen move to `screens/_shared/sprites/`. This is an exact content hash, so
  two visually identical elements sitting on different subpixel offsets will
  *not* merge — that is deliberate, since perceptual merging risks collapsing
  things that differ on purpose.

## Getting a design to render at all

Field-verified, from exports against real bundles:

- **Digit-leading ids are invalid CSS selectors.** `#1a` does not parse — write
  `[id="1a"]`.
- **Playwright cannot clip outside the viewport.** A design embedded in a viewer
  page needs a `prepare` that promotes the frame to the sole body child at
  (0, 0). Move any `<style>`/`<link>` living in `<body>` into `<head>` *first*,
  or the design's webfonts unload along with the discarded DOM.
- **`prepare` runs before the settle wait.** A design that renders rows
  asynchronously must poll for its own readiness inside `prepare`; the settle
  timeout is not a substitute.
- **Take the fonts from the bundle.** Self-unpacking design bundles carry the
  exact webfont builds. Extracting the embedded woff2 and decompressing to TTF
  is lossless and removes an entire class of "is it the font build?" questions
  during verification — downloading a nominally identical family does not.
- **Keep component selectors shallow.** A single attribute stamp applied in
  `prepare` is ideal. Long chained `nth-child` paths work, but they make the
  config brittle against any DOM change.

## Pitfalls

Traps that cost real debugging time on the first project:

- **CSS specificity cannot be won by counting.** Text hiding used to be a
  stylesheet rule at (0,3,0); an ordinary config selector like
  `[data-x] > div:nth-child(16) > div:nth-child(4) *` reaches (0,3,2) and beats
  it, baking text into the sprite *and* exporting it live — every translucent
  glyph then composites twice. The exporter now hides runs with an **inline**
  declaration marked `important`, which no selector can outrank. Note the
  priority matters: the show-rules are themselves `!important`, so a plain
  inline value loses to them.
- **Fractional coordinates.** Capture boxes must expand outward on both edges.
  `floor(x)` with `ceil(width)` crops the right and bottom edge of anything not
  on a whole pixel.
- **Source whitespace.** `content` must be the rendered string, not the authored
  one. HTML indentation inside a text node is collapsed by the browser but will
  survive into JSON if you copy `textContent` verbatim.
- **Blend modes** need an isolated stacking context, or a layer blends against
  whatever the capture happens to include.
- **Webfonts that fail silently.** If the font does not load, both the export and
  the verification fall back to the same substitute and still agree with each
  other — while being wrong. Self-host fonts and check the metrics, don't trust
  a clean diff alone.
- **Content-box sizing.** A declared height of 82px with a 1px border paints 84px.
  Measure what renders, never what is declared.
- **Rasterisation must match on both sides.** LCD subpixel antialiasing gives
  glyphs different coverage when painted onto opaque ground versus over a
  composited image. Both the exporter and the verifier launch Chromium with
  `--disable-lcd-text --force-color-profile=srgb` for this reason; without it,
  text alone can account for half a percent of "structural" difference.
- **Screenshots are clipped at the page surface.** A padded capture of an
  edge-touching element writes a PNG smaller than its recorded size, and every
  consumer stretches it. Capture boxes are clamped to the document, and each
  written PNG is checked against its recorded `pixelSize`.
- **A wrapped text run cannot be represented.** One run is drawn on one line.
  The exporter warns; split the element or bake it with `keepText`.
- **Invisible text is still text.** Runs with an effective opacity of 0 — often
  state machinery in interactive designs — are skipped, with a note.
