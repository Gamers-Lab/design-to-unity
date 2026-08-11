# Changelog — design-to-unity

Two version numbers live in this project and they move independently:

- **This skill** (below) — the tooling: scripts, Unity panel, documentation.
- **`ui-export`** — the manifest format, versioned in `references/SPEC.md`.
  The Unity panel refuses a package whose *format* major version it does not
  implement. Changing the skill does not change the format.

A skill release that does not alter the format leaves `formatVersion` alone.
That is the normal case: most fixes here are tooling fixes.

Versions 0.1.0 to 0.3.0 were assigned retroactively when this file was written;
they mark real milestones but were not tagged at the time.

## 0.7.0

Added:

- `README.md` — install for both halves (the skill, and the Unity tool copied to
  `Assets/UIBuilder/`), the prompt to paste into Claude Design so a design comes
  out export-friendly, and the workflow from Share → HTML → Standalone through
  to the UI Builder panel. Each instruction in the prompt is tied to the reason
  it exists.
- `LICENSE` — MIT. Fonts inside an exported package keep their own licences.
- **`stateLayer` state trigger**, which understands the `data-state-layer`
  overlay convention directly: show the matching overlay, hide its siblings. No
  pointer driving, no class toggling, nothing sticky to reset, and nothing moves
  — which makes it the most reliable trigger and the one that satisfies the
  base-rect invariant by construction.

The conventions and the tooling now line up: `data-export` attribute selectors
sit at specificity (0,1,0), the shallowest useful selector and one that cannot
out-specify the exporter's text hiding; state overlays that never resize satisfy
the validator's rect-drift rule; and "two elements, not two lines" avoids the
wrapped-run warning.

Format: `ui-export` 1.1.0, unchanged.

## 0.6.0

All of this comes from a field report against v0.3.1 run on Windows over two
production exports. Every finding was reproduced here before being fixed.

Fixed:

- **verify.js built font URLs from filesystem paths.** On Windows the
  backslashes are CSS escape sequences, so every face 404s and the diff blames
  the text. Now uses `pathToFileURL`.
- **Neither script pinned rasterisation.** LCD subpixel antialiasing gives
  glyphs different coverage painted onto opaque ground than over a composited
  image, so text alone showed up as structural difference. Both now launch with
  `--disable-lcd-text --force-color-profile=srgb`.
- **Verification compared asymmetrically.** The reconstruction's 2x sprites were
  downscaled by the browser while the source rendered at 1x with analytic AA,
  which flags byte-correct hairline art as broken. Both sides now render at
  `spriteScale` and pass through one identical downscale.
- **Capture boxes were not clamped to the page surface.** Playwright silently
  clips at the rendered surface, so a padded capture of an edge-touching element
  wrote a PNG smaller than the manifest recorded and every consumer stretched it.
  Boxes are clamped, and each written PNG is now checked against its recorded
  `pixelSize`.
- **Text hiding was beatable by ordinary config selectors.** The stylesheet rule
  sat at specificity (0,3,0); a selector such as
  `[data-x] > div:nth-child(16) > div:nth-child(4) *` reaches (0,3,2), wins, and
  bakes text into the sprite while also exporting it live. Runs are now hidden
  with an inline declaration marked `important`, which no selector can outrank.
  The reporter's suggested patch used a plain inline value; that still leaks,
  because the show-rules are themselves `!important` — measured at 760 vs 4952
  bytes for the same sprite.
- **export.js wiped hand-written package documentation** on every run. Markdown
  files are now carried across the rebuild.

Added:

- Warning when a text run wraps: one run is drawn on one line, so a wrapped run
  is unrepresentable and used to fail silently until verification.
- Runs with an effective opacity of 0 — common state machinery in interactive
  designs — are skipped rather than exported as visible text, with a note.
- validate.js flags a state sprite whose rect drifts from its base sprite, which
  consumers using built-in sprite swap will squash, and rejects a state that
  recolours a text key the layer does not have.
- Documentation for getting awkward designs to render: digit-leading ids need
  `[id="1a"]`, viewer-embedded designs need promoting to the body root with
  their stylesheets moved to `<head>` first, `prepare` runs before the settle
  wait so async designs must poll, and extracting the bundle's own webfonts
  beats downloading a nominally identical family.

Effect on the reference project: **706 → 39** structural pixels and
**7,852 → 48** antialiasing. Most of what was previously reported as
irreducible glyph-edge antialiasing was measurement artifact.

Not reproduced: the report's F-10 (archive missing `assets/`). Every archive
shipped contained the Unity tool.

Format: `ui-export` 1.1.0, unchanged.

## 0.5.0

Added:

- **Optional interaction states.** With `transition: 'spriteSwap'`, the exporter
  triggers each state in the live page and captures what the design actually
  renders. Triggers are described in the config rather than assumed — a CSS
  class, a real pointer hover or press, a click for sticky selection, or an
  arbitrary function — because designs express states in all of those ways. The
  reference design drives its states from React component state, which a
  class-only convention would have missed entirely.
- Per-state **text colour** capture: any run whose colour differs from the
  resting state is recorded. A highlight that fills a row needs dark text where
  the resting state had light, and swapping only the sprite leaves the label
  unreadable.
- `UIBuilderButton`, a `Button` **subclass** that applies per-state sprite, rect
  and text colour. Inheriting rather than replacing keeps `onClick`,
  `interactable`, navigation and every existing `GetComponent<Button>()`
  working. `UIBuilderButtonEditor` extends `ButtonEditor` so the inspector is
  not lost. Optional: a panel toggle falls back to Unity's built-in SpriteSwap,
  and the build log reports what that costs.

Changed:

- claude.ai support removed. This skill targets Claude Code only; mixing the two
  made the documentation hedge about what would run.
- Format bumped to **ui-export 1.1.0** — state sprites gained an optional
  `texts` array. Additive, so 1.0.0 packages remain valid, and the Unity tool now
  advertises 1.1.

Fixed:

- The exporter still stamped `formatVersion: 1.0.0` after the spec moved.

Verified: the reference project re-exports unchanged at 706/2,073,600 differing
pixels after the capture path was refactored, and a purpose-built fixture proves
all three state triggers produce distinct sprites with correct text recolouring.

Format: `ui-export` 1.1.0.

## 0.4.0

Added:

- `scripts/package.js` — generates the package's documentation from its
  manifest: the general README, and one per screen carrying the layer
  inventory, the actions to implement, baked runs, the verification result and
  any caveats. No browser and no dependencies, so it runs in sandboxes that
  cannot slice. A hand-edited README is detected and left alone unless
  `--force`.
- `SKILL.md` states which stages need a browser and which do not, so the skill
  behaves sensibly when loaded somewhere without one (claude.ai) instead of
  failing at the first command. Authoring, validation, documentation and format
  questions all work there; only the two browser stages do not.

This completes the packaging stage that `SKILL.md` previously told readers to
do by hand.

Format: `ui-export` 1.0.0, unchanged.

## 0.3.1

Fixed:

- Playwright was required by a hardcoded absolute path belonging to the
  environment the scripts were authored in. Running the skill from a real
  project could not find it, and a project-local install did not help because
  the absolute path bypassed it. `scripts/lib/browser.js` now resolves from the
  working directory first (a skill installed in `~/.claude/skills/` otherwise
  never sees the project's own `node_modules`), then the skill folder, then the
  usual global roots, with `PLAYWRIGHT_MODULE` as an override.
- A missing Playwright now produces install instructions instead of
  `MODULE_NOT_FOUND`, and recommends installing once globally with a shared
  `PLAYWRIGHT_BROWSERS_PATH` rather than vendoring ~150 MB of Chromium into
  every project.

Added:

- `SKILL.md` documents the Playwright prerequisite.

Format: `ui-export` 1.0.0, unchanged.

## 0.3.0

Added:

- `SKILL.md`, which is what makes the toolkit loadable as a skill rather than a
  folder of scripts.
- The Unity side: a **UI Builder panel** installed once per project, discovering
  packages by scanning for manifests. Picks manifest, screen and target canvas;
  validates before touching the scene. Includes TMP font-asset baking from the
  shipped TTFs, a generated actions stub, explicit gamepad navigation wiring,
  colorTint/spriteSwap interaction, group nesting, optional prefab output, and a
  format-version handshake that refuses a mismatched major version.

Not verified: the C# has never been compiled — no toolchain was available where
it was written. It was checked structurally only.

Format: `ui-export` 1.0.0, unchanged.

## 0.2.0

Added:

- `scripts/export.js` — multi-screen and config-driven. Everything
  project-specific moved to `ui-export.config.js`.
- `scripts/verify.js` — reconstructs each screen from the manifest alone and
  pixel-diffs it against the source; `--write` records the result.
- Sprite deduplication by content hash, with cross-screen artwork moved to
  `screens/_shared/`.
- `references/authoring-a-config.md`.

Fixed:

- Capture boxes were `floor(x)` with `ceil(width)`, cropping the right and bottom
  edge of any element on a fractional coordinate. Fidelity on the reference
  project improved from 836 to 706 differing pixels, so the loss was real.
- The exporter now warns when text falls through to the layer selecting the
  screen root, which is what a config with missing components looks like.

Format: `ui-export` 1.0.0.

## 0.1.0

Added:

- `references/SPEC.md` and `references/schema.json` — the `ui-export` format.
- `scripts/validate.js` — dependency-free, interprets the schema directly so the
  two cannot drift, then applies the rules a schema cannot express.
- `scripts/test-validate.js` — breaks a valid package 24 ways and asserts each is
  caught for the right reason.

Format: `ui-export` 1.0.0, first release.
