# UI Builder — Unity tool

Reads `ui-export` packages and builds their screens into your scene.

Installed **once per project**, separately from any package it reads. Exported
packages contain no code.

## Install

Copy this folder into your project as `Assets/UIBuilder/`:

```
Assets/UIBuilder/
├── Editor/          UIBuilderPanel, Builder, Validator, FontBaker, ActionsGenerator,
│                    Manifest, UIBuilderButtonEditor
└── Runtime/         UIBuilderScreen (marker) and UIBuilderButton — both ship in
                     the player, so they must not live under Editor/
```

`Runtime/` is separate deliberately: `UIBuilderScreen` is attached to objects in
your scene, so it has to compile into the player. Anything under `Editor/` does
not ship in a build.

Requirements: TextMeshPro (`com.unity.textmeshpro`, or built in on Unity 2023+).
The Input System package is optional — the tool resolves the input module by name
and falls back to `StandaloneInputModule`.

Then drop an exported package anywhere under `Assets/` and open **Tools → UI Builder**.

## The panel

| Control | What it does |
|---|---|
| **Package** | Every `manifest.json` under `Assets/` declaring `"format": "ui-export"`, listed by project name. **Rescan** picks up newly added ones. |
| **Screen** | Which screen to build, with its layer and button counts. |
| **Target** | An existing Canvas to build into. Leave empty and a canvas is created from the manifest's `unitySetup`. An existing canvas keeps its own settings. |
| **Bake missing font assets** | Creates TMP font assets from the package's TTFs. Dynamic atlases, so any character used — now or after translation — is rasterised on demand. |
| **Generate actions stub** | Writes a handler class with one empty method per action, once. |
| **Save as prefab** | Also writes a prefab next to the package. |
| **Rich sprite swap** | For `spriteSwap` screens, uses `UIBuilderButton` instead of a plain Button. On by default. |
| **Validate** | Reports missing sprites, missing fonts, unimplemented actions, duplicate ids and dangling navigation. Nothing is written until you have read it. |
| **Build** | Validates, then builds. Refuses if there are errors. |

## What a build produces

```
Canvas
└── Main Menu                    ← UIBuilderScreen marker (screen id + format version)
    ├── background               ← layer
    │   └── sprite               ← Image
    ├── menu                     ← group from the manifest
    │   ├── menu_new_game        ← Button, tint/sprite-swap per the manifest
    │   │   ├── sprite
    │   │   └── text "NEW GAME"  ← TextMeshProUGUI
    │   └── ...
    └── ...
```

Layers are created in manifest order, which is draw order, so sibling index
handles overlap. Rebuilding replaces the previous build of the same screen by
finding its marker component, so renaming objects is safe.

## Two things that need a second Build

**A freshly generated actions stub.** Unity must compile the new file before its
methods can be wired, and that happens after the build finishes. The panel says
so; press Build again once compiling ends.

**Newly imported sprites**, on a first import into a cold project. If any sprite
fails to load, Build again after the import settles.

## Version handshake

The manifest declares `formatVersion`; the tool implements a major version. A
package with a different major version is **refused with an explanation**, not
partially built. A newer minor version builds, with a warning that fields added
after this tool's version are ignored.

This is the cost of installing the tool separately from the data: they can drift.
The check is what makes the drift visible instead of mysterious.

## Version sensitivities

The tool targets current TextMeshPro. On TMP older than 3.2 two properties differ:

| Used here | Older TMP equivalent |
|---|---|
| `tmp.textWrappingMode = TextWrappingModes.NoWrap` | `tmp.enableWordWrapping = false` |
| `TextOverflowModes` / `HorizontalAlignmentOptions` | present since TMP 2.1 |

If the console reports an unknown `textWrappingMode`, that one line in
`UIBuilderBuilder.CreateText` is the only change needed.

## UIBuilderButton

Screens exported with `spriteSwap` states get `UIBuilderButton`, which
**inherits from `Button`**. Everything already written against Button keeps
working — `onClick`, `interactable`, navigation, Selectable lookups, and any
`GetComponent<Button>()` in existing code.

It exists because Unity's built-in SpriteSwap does two things it cannot:

1. **Text colour per state.** A highlight that fills the row needs dark text
   where the resting state had light. Swapping only the sprite leaves the label
   unreadable. The manifest records exactly which runs change and to what.
2. **A different rect per state.** A state whose artwork carries a glow is
   physically larger than the resting sprite; built-in SpriteSwap assigns the
   image and leaves the RectTransform alone, squashing it.

States the design does not define fall back to the resting look, so a design
with only a hover state behaves sensibly.

Turn **Rich sprite swap** off to use Unity's built-in SpriteSwap instead — the
image swaps, text colour and rect do not. The build log says how many states
would have recoloured text so the loss is not silent.

`UIBuilderButtonEditor` extends `ButtonEditor`, so the inspector still shows
Button's transition block, navigation visualiser and onClick list, with the
state visuals appended.

## Why text is not baked into the sprites

Sprites carry chrome and art; strings live in the manifest and are rendered by
TextMeshPro at build time. That keeps type crisp at any resolution and leaves it
localisable — the manifest gives every run a stable key for exactly that. Where
the exporter could not reproduce an effect (a heavy bloom, a gradient fill) it
bakes that run into the sprite and marks it `baked`, and the builder skips it so
it is never drawn twice.
