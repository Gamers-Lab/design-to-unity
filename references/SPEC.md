# ui-export — format specification

**Version 1.1.0** · status: stable · coordinate space: design pixels, top-left origin

A `ui-export` package describes one or more UI screens completely enough that a
consumer can rebuild them without seeing the original design. It carries sliced
artwork, text with its typography, positions, interactivity and font files.

The reference consumer is Unity (uGUI + TextMeshPro), but nothing in the format is
Unity-specific except the optional `unity` and `unitySetup` convenience blocks.

The key words MUST, MUST NOT, SHOULD and MAY are used in the RFC 2119 sense.

---

## 1. Package layout

A package is a directory. All paths inside the manifest are relative to that
directory, use forward slashes, and MUST NOT contain `..`.

```
<package-root>/
├── manifest.json            required — the only entry point
├── README.md                required — general instructions (fixed boilerplate)
├── fonts/
│   ├── *.ttf                required if any text run references a font
│   └── licenses/*.txt       required if the font licence obliges redistribution
└── screens/
    └── <screen-id>/
        ├── README.md        required — screen-specific documentation
        └── sprites/*.png    sprites for that screen
```

A package MUST NOT contain executable code. Tooling is installed separately and
versioned independently of the data it reads (see §7).

Sprites shared by several screens MAY live in `screens/_shared/sprites/`.

---

## 2. Coordinate space

One space, stated once, used by every rectangle in the manifest:

- Units are **design pixels** — the resolution the design was authored at.
- Origin is **top-left**. `x` increases right, `y` increases **down**.
- Rectangles are `{ x, y, width, height }` where `x,y` is the **top-left corner**.
- Coordinates MAY be fractional. Producers SHOULD round to 3 decimal places.

Sprite files are rendered at `spriteScale` times this resolution. A sprite whose
rect is 640×84 design pixels is a 1280×168 PNG when `spriteScale` is 2. Consumers
MUST size elements from the **rect**, never from the PNG dimensions.

---

## 3. Manifest root

```jsonc
{
  "format": "ui-export",
  "formatVersion": "1.0.0",
  "project": { "id": "ashfall-protocol", "name": "ASHFALL PROTOCOL" },
  "designResolution": { "width": 1920, "height": 1080 },
  "origin": "top-left",
  "spriteScale": 2,
  "colorSpace": "sRGB",
  "unitySetup": { ... },
  "fonts": [ ... ],
  "palette": [ ... ],
  "screens": [ ... ]
}
```

| Field | Type | Req | Notes |
|---|---|---|---|
| `format` | string | yes | MUST be exactly `"ui-export"`. Consumers use this to recognise a manifest when scanning. |
| `formatVersion` | string | yes | Semver. See §7. |
| `project.id` | string | yes | Identifier, `^[a-z][a-z0-9-]*$`. Stable across re-exports. |
| `project.name` | string | yes | Human label, shown in tool UIs. |
| `project.source` | string | no | Where the design came from, for provenance. |
| `designResolution` | object | yes | `{ width, height }`, positive integers. |
| `origin` | string | yes | MUST be `"top-left"` in v1. Reserved for future formats. |
| `spriteScale` | number | yes | ≥ 1. Sprite pixels per design pixel. |
| `colorSpace` | string | yes | `"sRGB"` in v1. |
| `unitySetup` | object | no | Convenience block, §8. |
| `fonts` | array | yes | May be empty only if no screen contains text. |
| `palette` | array | no | Named colours, informational. **Array**, not a map — see §9. |
| `screens` | array | yes | At least one. |

---

## 4. Fonts

```jsonc
{
  "family": "Chakra Petch",
  "weight": 700,
  "style": "normal",
  "file": "fonts/ChakraPetch-Bold.ttf",
  "tmpAsset": "ChakraPetch-Bold SDF",
  "license": "SIL OFL 1.1",
  "usage": "menu labels, headings"
}
```

| Field | Type | Req | Notes |
|---|---|---|---|
| `family` | string | yes | MUST match `font.family` on text runs exactly, including case. |
| `weight` | integer | yes | 100–900. MUST match `font.weight` on text runs. |
| `style` | string | yes | `"normal"` or `"italic"`. |
| `file` | string | yes | Path to a `.ttf` or `.otf`. |
| `tmpAsset` | string | no | Name of the TextMeshPro font asset a consumer should use or create. Without it, consumers must derive a name themselves. |
| `license` | string | no | SPDX-ish identifier. |
| `usage` | string | no | Human note. |

The `(family, weight, style)` triple MUST be unique within `fonts`, and every
triple referenced by a text run MUST appear here. Producers MUST NOT rely on
synthetic bold or oblique: ship the real font file for every weight used.

---

## 5. Screens

```jsonc
{
  "id": "main_menu",
  "name": "Main Menu",
  "spriteDir": "screens/main_menu/sprites",
  "description": "Direction 1b BREACH",
  "verification": {
    "method": "manifest-reconstruction-diff",
    "structuralPixels": 836,
    "totalPixels": 2073600
  },
  "layers": [ ... ]
}
```

| Field | Type | Req | Notes |
|---|---|---|---|
| `id` | string | yes | `^[a-z][a-z0-9_]*$`, unique within the manifest. |
| `name` | string | yes | Human label. |
| `spriteDir` | string | yes | Directory holding this screen's sprites. |
| `description` | string | no | |
| `verification` | object | no | Result of the producer's own check, §10. |
| `layers` | array | yes | **In draw order, back to front.** |

### 5.1 Layers

```jsonc
{
  "id": "menu_continue",
  "type": "button",
  "group": "menu",
  "interactable": true,
  "action": "Continue",
  "variant": "normal",
  "rect": { "x": 540, "y": 448, "width": 640, "height": 84 },
  "anchorHint": { "horizontal": "left", "vertical": "top" },
  "unity": { ... },
  "sprite": { ... },
  "interaction": { ... },
  "navigation": { "up": "menu_new_game", "down": "menu_settings" },
  "texts": [ ... ],
  "note": "..."
}
```

| Field | Type | Req | Notes |
|---|---|---|---|
| `id` | string | yes | `^[a-z][a-z0-9_]*$`, unique within the screen. Stable across re-exports so diffs stay readable. |
| `type` | string | yes | `art` \| `panel` \| `button` \| `text`. Descriptive; `interactable` is what governs behaviour. |
| `group` | string | no | Groups sibling layers under a common parent. Free-form id, `^[a-z][a-z0-9_]*$`. Layers sharing a `group` MUST be contiguous in the array. |
| `interactable` | boolean | yes | Always present, even when false. |
| `action` | string | no | Handler name, PascalCase. Required when `interactable` is true. |
| `variant` | string | no | Design variant label, e.g. `selected`, `dimmed`. Informational. |
| `rect` | Rect | yes | The layer's box in design pixels. |
| `anchorHint` | object | yes | `horizontal`: `left`\|`center`\|`right`\|`stretch`; `vertical`: `top`\|`middle`\|`bottom`\|`stretch`. Records intent; consumers MAY ignore it. |
| `unity` | UnityRect | no | §8. |
| `sprite` | Sprite | no | Absent for pure-text layers. |
| `interaction` | object | no | Meaningful only when `interactable`. §5.3. |
| `navigation` | object | no | §5.4. |
| `texts` | array | yes | Always present; MAY be empty. |
| `note` | string | no | Human note. Producers SHOULD use this to explain anything surprising. |

### 5.2 Sprites

```jsonc
{
  "file": "screens/main_menu/sprites/menu_continue.png",
  "rect": { "x": 540, "y": 448, "width": 640, "height": 84 },
  "pixelSize": [1280, 168],
  "scale": 2,
  "padding": 0,
  "nineSlice": { "left": 22, "right": 22, "top": 22, "bottom": 22 },
  "nineSliceSpritePx": { "left": 44, "bottom": 44, "right": 44, "top": 44 },
  "sharedKey": "b1e4f0a9"
}
```

| Field | Type | Req | Notes |
|---|---|---|---|
| `file` | string | yes | Path from package root. |
| `rect` | Rect | yes | **May differ from the layer rect** — integer snapping, or padding for glows that escape the box. Consumers MUST position the image by this rect, not the layer rect. |
| `pixelSize` | [int, int] | yes | Actual PNG dimensions. |
| `scale` | number | yes | Normally equals `spriteScale`. |
| `padding` | number | no | Design pixels of bleed added on every side. `0` when absent. |
| `nineSlice` | Border | no | Insets in design pixels. Present **only** when 9-slicing is visually safe. |
| `nineSliceSpritePx` | Border | no | Same insets in sprite pixels. Unity's `spriteBorder` is `(left, bottom, right, top)`. |
| `sharedKey` | string | no | Content hash. Two sprites with the same `sharedKey` are byte-identical and MAY reference the same file. |

`Border` is `{ left, right, top, bottom }`, all numbers.

Absence of `nineSlice` is a positive statement: **this sprite must not be
stretched.** Producers MUST omit it for artwork with internal structure.

### 5.3 Interaction

```jsonc
{
  "transition": "colorTint",
  "tint": {
    "normal": "#ffffff",
    "highlighted": "#ffffff",
    "pressed": "#c8c8c8",
    "selected": "#ffffff",
    "disabled": "#80808080",
    "colorMultiplier": 1,
    "fadeDuration": 0.1
  }
}
```

| Field | Type | Req | Notes |
|---|---|---|---|
| `transition` | string | yes | `none` \| `colorTint` \| `spriteSwap`. |
| `tint` | object | no | Required when `transition` is `colorTint`. Colours multiply the base sprite. |
| `states` | object | no | Required when `transition` is `spriteSwap`. Keys `highlighted`, `pressed`, `selected`, `disabled`, each a **state sprite**. |

A **state sprite** is a Sprite (§5.2) plus one optional field:

```jsonc
"highlighted": {
  "file": "screens/main_menu/sprites/menu_continue__highlighted.png",
  "rect": { "x": 540, "y": 448, "width": 640, "height": 84 },
  "pixelSize": [1280, 168], "scale": 2,
  "texts": [
    { "key": "main_menu.menu_continue.continue", "color": "#01110b" }
  ]
}
```

| Field | Type | Req | Notes |
|---|---|---|---|
| `texts` | array | no | Text runs whose **colour differs in this state**, by `key`. Runs not listed keep their base colour. |

`texts` exists because a state often inverts a row — a filled highlight needs
dark text where the resting state had light. A consumer that swaps only the
sprite would leave the label unreadable. Producers MUST record a run here
whenever its colour differs from the base, and MUST omit runs that do not change.

Every `key` MUST match a text run on the same layer. A state sprite's `rect` MAY
differ from the base sprite's — a glow can make the highlighted state larger —
so consumers MUST reposition and resize when swapping, not only assign the image.

`transition` records a decision made when the package was produced, so consumers
never have to guess and re-exports stay consistent. `none` means the element is
clickable but gives no visual feedback.

### 5.4 Navigation

```jsonc
{ "up": "menu_new_game", "down": "menu_settings", "left": "", "right": "" }
```

Each value is a layer `id` **within the same screen**, or an empty string for no
neighbour. Producers SHOULD supply navigation for any screen intended to be
driven by a gamepad or keyboard, because automatic neighbour-finding based on
position is unreliable on non-grid layouts.

### 5.5 Text runs

```jsonc
{
  "key": "main_menu.continue.label",
  "content": "CONTINUE",
  "baked": false,
  "rect": { "x": 563, "y": 458.094, "width": 211.563, "height": 47 },
  "baselineY": 494.094,
  "offsetInParent": { "x": 23, "y": 10.094 },
  "font": { "family": "Chakra Petch", "size": 36, "weight": 700,
            "style": "normal", "letterSpacing": 4.32, "lineHeight": 37.8 },
  "color": "#b9ffd9",
  "align": "left",
  "unity": { ... }
}
```

| Field | Type | Req | Notes |
|---|---|---|---|
| `key` | string | yes | Stable localisation key, `^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$`. Unique within the screen. Survives re-export so translations stay attached. |
| `content` | string | yes | **As rendered**, not as authored: source indentation and newlines collapsed, ends trimmed. |
| `baked` | boolean | no | `true` means this text is already painted into the layer's sprite and MUST NOT be drawn again. Defaults to `false`. |
| `rect` | Rect | yes | The run's inline box. `height` is the font's ascent + descent at this size. |
| `baselineY` | number | yes | Baseline position in design pixels. **The normative vertical datum** — see §9.2. |
| `offsetInParent` | object | yes | `{ x, y }` from the layer's rect origin. |
| `font.family` | string | yes | MUST match a `fonts[]` entry. |
| `font.size` | number | yes | Design pixels. |
| `font.weight` | integer | yes | MUST match a `fonts[]` entry. |
| `font.style` | string | no | `"normal"` (default) or `"italic"`. |
| `font.letterSpacing` | number | yes | **Pixels**, not em. `0` for none. |
| `font.lineHeight` | number | yes | Pixels. **`0` means "renderer default"** — never `null`. |
| `color` | string | yes | `#RRGGBB` or `#RRGGBBAA`. |
| `align` | string | yes | `left` \| `center` \| `right`. |
| `unity` | UnityRect | no | §8. |

A text run describes a **single line**. Producers MUST split wrapped or
`<br>`-separated text into separate runs.

---

## 6. Hard rules

1. **No `null` anywhere.** Optional fields are omitted or carry a documented
   default. This exists because several JSON parsers used by consumers — Unity's
   `JsonUtility` among them — cannot represent a null primitive.
2. **No free-form maps** in anything a consumer must read. Use arrays of objects
   with an `id` field, or objects with a fixed, specified key set. `JsonUtility`
   cannot deserialise a dictionary.
3. **Colours** are `#RRGGBB` or `#RRGGBBAA`. Alpha is meaningful and MUST NOT be
   discarded.
4. **`letterSpacing` is pixels.** Conversions belong to the consumer, §9.1.
5. **Layers are in draw order**, back to front. Array order is the only ordering.
6. **Ids are stable** across re-exports of the same design.
7. **Text is never baked** into a sprite unless its run is marked `"baked": true`.
8. **All numbers are finite.** No `NaN`, no `Infinity`, no exponent notation.
9. **Referential integrity**: every `navigation` target, every `font` reference
   and every sprite `file` MUST resolve. A package with a dangling reference is
   invalid, not merely degraded.

---

## 7. Versioning and compatibility

`formatVersion` is semver.

- **Patch** — clarification only; no structural change.
- **Minor** — additive optional fields. A consumer written for 1.0 MUST keep
  working against 1.1 by ignoring fields it does not recognise.
- **Major** — breaking. Consumers MUST refuse to build.

Consumers MUST compare the major version and MUST refuse a package with a major
version they do not implement, reporting it plainly rather than partially
building. Consumers SHOULD warn when the minor version exceeds what they know.

Producers MUST NOT repurpose an existing field's meaning without a major bump.

---

## 8. Unity convenience blocks

These are non-normative hints. A consumer that ignores them entirely can still
rebuild a screen from `rect`, `anchorHint` and `designResolution`.

`unity` on a layer or text run:

```jsonc
{ "anchorMin": [0,1], "anchorMax": [0,1], "pivot": [0,1],
  "anchoredPosition": [540,-448], "sizeDelta": [640,84] }
```

Top-left anchoring throughout, which reproduces the design exactly. Note
`anchoredPosition.y` is **negative** — Unity's y axis points up while the
manifest's points down.

`unitySetup` at the root carries canvas, canvas-scaler and sprite-import
recommendations:

```jsonc
{
  "canvas": { "renderMode": "ScreenSpaceOverlay" },
  "canvasScaler": {
    "uiScaleMode": "ScaleWithScreenSize",
    "referenceResolution": [1920, 1080],
    "screenMatchMode": "Expand",
    "matchWidthOrHeight": 0.5
  },
  "spriteImport": {
    "pixelsPerUnit": 200,
    "meshType": "FullRect",
    "generateMipMaps": false,
    "filterMode": "Bilinear",
    "compression": "Uncompressed",
    "maxTextureSize": 4096,
    "alphaIsTransparency": true
  },
  "note": "free text for humans; consumers MUST NOT parse this"
}
```

Every value MUST be a machine-readable enum spelled exactly as the corresponding
Unity API member, or a number or boolean — never a human sentence. Rationale
belongs in `note`, which consumers ignore.

`spriteImport.pixelsPerUnit` SHOULD be `spriteScale × 100`, and `maxTextureSize`
MUST be at least the largest sprite dimension in the package, or Unity will
silently downscale artwork on import.

---

## 9. Consumer notes

### 9.1 Letter spacing

Manifest is pixels; TextMeshPro's character spacing is in em/100 of font size:

```
tmpCharacterSpacing = letterSpacing / fontSize * 100
```

### 9.2 Vertical text placement

`baselineY` is the datum, not `rect.y`. Different renderers place a line box
differently inside its leading, but they agree on where the baseline sits. A
consumer MUST place text by baseline where its renderer allows it.

For TextMeshPro with `VerticalAlignmentOptions.Baseline`, the first baseline
lands at the rect's vertical centre, so centre the rect on `baselineY`:

```
anchoredPosition.y = -(baselineInParent - rect.height / 2)
where baselineInParent = offsetInParent.y + (baselineY - rect.y)
```

### 9.3 Unity `JsonUtility`

The strictest consumer parser in common use. Rules 1 and 2 in §6 exist for it.
Additionally: it ignores unknown fields (which is what makes §7 minor-version
compatibility work), requires `[Serializable]` classes rather than structs for
nested objects, and cannot deserialise a top-level array — hence the object root.

---

## 10. Validation

A package is **valid** when it satisfies `schema.json` plus the rules in §6 that
a schema cannot express (uniqueness, referential integrity, file existence,
group contiguity).

`scripts/validate.js` checks both and is dependency-free.

Producers SHOULD additionally verify **fidelity**: reconstruct each screen from
the manifest alone and compare it against a reference render of the source
design. The result belongs in `screens[].verification`. A structural difference
above 0.1% of pixels indicates the manifest is missing something, and the
package SHOULD NOT ship.

---

## Changelog

**1.1.0** — state sprites gained an optional `texts` array carrying per-state
text colour overrides. Purely additive: 1.0.0 packages remain valid, and a 1.0
consumer ignores the new field.

**1.0.0** — first stable release.
