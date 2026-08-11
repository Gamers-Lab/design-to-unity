---
name: design-to-unity
description: Slice an HTML/CSS design into a Unity-ready package — transparent PNG sprites plus a ui-export manifest describing positions, text, fonts, interactivity and gamepad navigation, verified by pixel-diffing a reconstruction against the source. Use when converting a web mockup, design handoff or prototype into Unity uGUI/TextMeshPro, when producing or validating a ui-export manifest, or when asked to extract UI elements as sprites with a JSON layout file.
license: MIT
compatibility: Requires Claude Code, Node.js, Playwright with Chromium, and Unity with uGUI and TextMeshPro.
---

# Design → Unity

Turns HTML/CSS screens into a `ui-export` package that a Unity editor tool
rebuilds as a uGUI hierarchy. One command per stage, and a fidelity check that
makes the result provable rather than plausible.

**Skill v0.7.0** · produces **`ui-export` 1.1.0** · see `CHANGELOG.md`

These two numbers move independently. The skill version covers this tooling; the
format version is defined in `references/SPEC.md` and is what the Unity panel
checks when it loads a package. Fixing a script does not change the format.

Export, verification, validation, documentation and the Unity tool all work.

## Prerequisites

Claude Code, Node, and **Playwright with Chromium** — the exporter measures the
real DOM in a headless browser, so there is no way around needing one. This skill
is for Claude Code only; it is not designed to degrade into browserless
environments.

Install it **once, globally**, not per project. Otherwise every project that uses
this skill downloads its own ~150 MB copy of Chromium, and a game project is the
last place that belongs:

```
npm install -g playwright
npx playwright install chromium
```

To share the browser binary across every install, set this in your shell profile:

```
export PLAYWRIGHT_BROWSERS_PATH="$HOME/.cache/ms-playwright"
```

`scripts/lib/browser.js` finds Playwright in the working directory, next to the
skill, or in the usual global roots — in that order — so an existing install of
any kind is used rather than a new one being created. If it is somewhere unusual,
set `PLAYWRIGHT_MODULE=/path/to/playwright`.

If an assistant offers to install Playwright *into the project*, prefer the
global install above unless you want it vendored deliberately.

## When to use this

- Converting a design mockup, handoff bundle or prototype into Unity UI
- Producing, migrating or validating a `ui-export` manifest
- "Cut this UI into sprites with a JSON file describing positions"

Not for: designs that only exist as flat images (there is no DOM to measure),
runtime-loaded UI, or UI Toolkit output.

## The one rule that shapes everything

**Text is never baked into sprites.** Sprites carry chrome and art; every string
lives in the manifest with its font, size, weight, letter-spacing, colour and
baseline, and TextMeshPro renders it at build time. That keeps type crisp at any
resolution and leaves it localisable.

Bake a run only when it cannot survive re-rendering — a heavy bloom, a gradient
fill — and mark it `"baked": true` so consumers skip it.

## Workflow

### 1. Identify the screens

One screen per full-frame UI state. Each needs a URL, a root selector, and the
design resolution. Screens can live on separate pages or as separate frames.

### 2. Author the component table

**First check whether the design follows the export conventions** — `data-export`
names, `data-button-class` families, `data-state-layer` overlays. The prompt that
produces them is in `README.md`. If it does, the config is close to mechanical
and states use the `stateLayer` trigger; see `references/authoring-a-config.md`.


The judgement step, and the only genuinely manual one. For each element decide:
artwork, text, or button. Write `<project>/ui-export.config.js` — the shape and
every field are in `references/authoring-a-config.md`.

Guidance for the calls that matter — sprite vs text, one component or two,
9-slice or not — is in that file. Read it before writing a config.

### 3. Ask how buttons should behave

Ask the user, once per export, in plain language:

> Should buttons react when hovered or clicked?
> - **Still** — one picture, no reaction.
> - **Tint** — Unity lightens and darkens the picture. Crude, but it is the
>   standard Unity path and works on day one.
> - **Separate pictures per state** — a designed look for hover, press, selected
>   and disabled, captured from the design itself.

Record the answer as `interaction.transition` (`none` / `colorTint` /
`spriteSwap`). Never guess it silently.

**If the design already has states, offer the third option.** A prototype with
hover and press built in is worth capturing; inventing states a static design
does not contain is not. Ask which it is rather than assuming.

Choosing `spriteSwap` needs a `states` block saying how each state is triggered —
see `references/authoring-a-config.md`. It also raises a second question for the
Unity side, because Unity's built-in SpriteSwap changes the image and nothing
else:

> Sprite-swap states often recolour the label too, and Unity's built-in swap
> cannot do that. Use **UIBuilderButton** — a Button subclass that also changes
> text colour and rect per state — or fall back to the built-in behaviour?

`UIBuilderButton` inherits from `Button`, so `onClick`, `interactable`,
navigation and every existing `GetComponent<Button>()` keep working. It is a
toggle in the Unity panel, on by default.

### 4. Export, verify, validate — in that order

```
node <skill>/scripts/export.js   ui-export.config.js
node <skill>/scripts/verify.js   ui-export.config.js --write
node <skill>/scripts/validate.js ui-export-package
```

- **export** slices sprites and writes the manifest
- **verify** rebuilds each screen *from the manifest alone* and pixel-diffs it
  against a fresh render of the source, then records the result in the manifest
- **validate** checks the package against `references/schema.json` plus the
  rules a schema cannot express

**Verification is not optional.** A screen above 0.1% structural difference is
missing something and must not ship. This check has caught real bugs that every
structural check passed: text double-composited into sprites, source
indentation leaking into strings, cropped borders on fractional coordinates.

If a diff is dirty, read the Pitfalls section in
`references/authoring-a-config.md` before touching the config — the usual causes
are known.

### 5. Generate the documentation

```
node <skill>/scripts/package.js ui-export-package
```

Writes the general README and one per screen — layer inventory, actions to
implement, baked runs, verification result, caveats. Regenerating overwrites
them, but a hand-written README is detected and left alone unless `--force`.

The finished package:

```
<package>/
├── manifest.json          written by export.js
├── README.md              general instructions for the consumer
├── fonts/                 TTFs + licences, copied by export.js
└── screens/<id>/
    ├── README.md          layer inventory, actions to implement, caveats
    └── sprites/*.png
```

The package contains **no code**. The Unity tool is installed once per project,
separately, from `assets/` — see `assets/README.md`.

### 6. Report

Give the user: layer/sprite/text counts, the verification number, which runs were
baked and why, which actions they must implement, and anything the exporter
warned about.

## Files

| Path | What |
|---|---|
| `references/SPEC.md` | The `ui-export` format, normative. Read before changing anything. |
| `references/schema.json` | Machine-checkable schema. |
| `references/authoring-a-config.md` | Config fields, judgement calls, pitfalls. |
| `scripts/export.js` | Slices screens into a package. |
| `scripts/verify.js` | Reconstruct-and-diff fidelity check. |
| `scripts/validate.js` | Conformance check, dependency-free. |
| `scripts/package.js` | Generates the READMEs from the manifest. No browser needed. |
| `scripts/test-validate.js` | Breaks a valid package 24 ways; proves the validator bites. |
| `README.md` | Install, the Claude Design prompt, and the end-to-end workflow. |
| `LICENSE` | MIT. |
| `assets/Runtime/UIBuilderButton.cs` | Button subclass: per-state sprite, rect and text colour. |
| `assets/Editor/`, `assets/Runtime/` | The Unity tool, installed once as `Assets/UIBuilder/`. |

## Hard-won rules

- **Both sides must rasterise identically.** The exporter and verifier launch
  Chromium with `--disable-lcd-text --force-color-profile=srgb`. Subpixel
  antialiasing gives glyphs different coverage over opaque ground than over a
  composited image; without this, text alone reads as half a percent of
  structural difference.
- **Compare at sprite resolution.** Verification renders both sides at
  `spriteScale` and downsamples both through one identical filter. Comparing a
  browser-downscaled 2x sprite against a 1x analytic render flags byte-correct
  hairline art as broken.
- **Never trust a clean diff on its own.** If a webfont fails to load, both sides
  fall back to the same substitute and agree with each other while being wrong.
  Check that the intended font actually rendered.
- **Measure what renders, not what is declared.** Content-box sizing means a
  declared 82px row with a 1px border paints 84px.
- **Expand capture boxes outward on both edges.** `floor(x)` with `ceil(width)`
  crops the right and bottom edge of anything on a fractional coordinate.
- **The text-hiding rule must out-specify every show-rule**, or text is baked into
  the sprite *and* exported live, double-compositing every translucent glyph.
- **Record `content` as rendered**, not as authored — HTML indentation inside a
  text node is collapsed by the browser but survives a naive `textContent`.
- **Fall-through means a missing component.** Text attaches to the nearest
  enclosing component, so anything unaccounted for lands silently on the backdrop.
