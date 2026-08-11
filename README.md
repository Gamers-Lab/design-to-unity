# design-to-unity

Turn an HTML/CSS design into a Unity UI — sliced sprites plus a manifest of
positions, text, fonts, interactivity and gamepad navigation — and rebuild it in
your scene from an editor panel.

Skill **v0.7.0** · format **`ui-export` 1.1.0** · MIT

This project allows Claude Design HTML designs to be used in the Unity game engine and remain pixel perfect with verification.

It uses the Unity uGUI system and should work with any version of Unity that supports uGUI (in theory). It also comes with a required Unity editor tool that imports the finished design into Unity, changes images to pixels, changes web native fonts to TextmeshPro fonts and adds the nessesary scripts for the menu to work correctly. 

To use this skill and project correctly, you need access to Claude Design and Claude Code.

It includes 4 steps

1. Design the UI in Claude Design and export as a standalone HTML file.
2. Use Claude Code to convert the HTML into fonts, image slices and a manifest file
3. Copy the Unity import tool and resulting UI files into the unity project
4. Run the tool in Unity to automagically build the uGUI menu.

```
Claude Design  ──▶  standalone .html  ──▶  ui-export-package/  ──▶  Unity scene
                     (your project folder)     (copy to Assets/)      (UI Builder panel)
```

---

## 1. Install the skill

Unzip so that `design-to-unity/` sits inside a skills folder, with `SKILL.md` at
its top level:

```
~/.claude/skills/design-to-unity/          every project
<your-project>/.claude/skills/design-to-unity/   just this one
```

Or install it from skills.sh for Claude Code:

```bash
npx skills add <github-owner>/design-to-unity --skill design-to-unity -g -a claude-code
```


**Note: Playwright with Chromium is required** The exporter measures the real DOM in
a headless browser. Install it once, globally — otherwise every project that uses
the skill downloads its own ~150 MB copy of Chromium:

If Playwright with Chromium is not installed globally, the skill will automatically download and install it. This can be deleted after the skill has been used to create the unity files. It does not need to stay on your machine or the project to run the unity files.

---

## 2. Claude Design for export

Paste this into Claude Design along with whatever you're asking for. It costs
nothing to follow and removes most of the manual work later. Note it includes the output dimensions. By default it is using PC dimensions, but feel free to change to to match other devices such as mobile.

> This design will be exported to a game engine as sprites and data, so build it
> export-friendly:
>
> **Name everything.** Put `data-export="snake_case_name"` on every distinct
> element: each button, card, panel, headline, and background layer.
>
> **Tag button families.** Every interactive element gets a `data-button-class`
> shared by its kind (e.g. `"menu_item"`, `"rail_item"`, `"action"`). Buttons in
> the same family share the same size, padding, and state treatment.
>
> **States are overlay layers.** Inside each button, build each state's look
> (highlighted, pressed, selected, disabled) as its own absolutely-positioned
> overlay div, tagged `data-state-layer="highlighted"` etc., hidden with
> `opacity: 0` until active. A state change must never move or resize anything —
> same box, same label position, in every state.
>
> **Mark demonstrated states.** If the main screen shows an item selected or
> disabled just to illustrate the look, tag it `data-shown-state="disabled"` (or
> `"selected"`) and keep its normal look in the DOM underneath. Use
> `data-disabled="true"` only if the item is genuinely always disabled.
>
> **Add a button-states sheet at real size.** Include a spec section showing
> normal / highlighted / pressed / selected / disabled for every button family,
> with each example at exactly the same pixel size and padding as the live
> instances on the main screen.
>
> **Keep text as text.** Real copy stays as text with self-hosted fonts. No copy
> inside rasterize-only effects (heavy glow, gradient fill, outline-only stroke)
> except a logo lockup — tag that `data-baked-text="true"`. No vertical text. If
> a caption wraps to two lines, make it two elements. Decorative glyphs (a `>`
> caret, a `·` divider) are CSS pseudo-elements, not text.
>
> **One screen, one frame.** Each screen is a single 1920×1080 frame with
> `overflow: hidden`, tagged `data-export-screen="main_menu"` etc. Don't use ids
> that start with a digit.


Every instruction there earns its place, and the reasons are in
`references/authoring-a-config.md`:

| Instruction | Why |
|---|---|
| `data-export` names | Become layer ids, and give a selector at specificity (0,1,0) that can't out-specify the exporter's text hiding |
| State layers, never resize | A sprite-swap state whose box differs is squashed by Unity's built-in swap; the validator flags any drift over 0.5px |
| Two elements, not two lines | One text run is drawn on one line — a wrapped run cannot be represented |
| Pseudo-elements for glyphs | Pseudo content is not a text node, so a `>` caret bakes into the sprite while real text stays live |
| No digit-leading ids | `#1a` is not a valid CSS selector |

---

## 3. Export from Claude Design

**Share → HTML → Standalone.** Standalone inlines the runtime and images, so the
page renders on its own.

Make a folder for the project and drop the HTML file in. 

That folder is the workspace and the skill writes everything else into it:

```
my-project/
├── my-HTML-design.html        ← the standalone download
├── ui-export.config.js     ← written by the skill
└── ui-export-package/      ← the output
```

---

## 4. Run the skill

From the folder you just created run Claude Code and type: *"export this design to Unity"*.

It reads the design, writes the config, then runs three stages:

```
export    slice sprites, write the manifest
verify    rebuild from the manifest alone and pixel-diff against the design
validate  check the package conforms to the spec
```

It will ask **one question**: whether buttons should sit still, tint on hover
(Unity's built-in behaviour), or swap to designed state artwork. If your design
follows the state-layer convention above, choose the third.

Swapping sprites allows for the most control over the buttons hover, selected, clicked etc states.

---

## 5. Bring the ouput into Unity

**Copy the newly created folder `ui-export-package/` into your Unity project. Copy this folder and nothing
else.** 

Place is anywhere within `Assets/`.

## 6. Install the Unity tool & Build

Next you to need to install the Unity tool. It comes packaged with the skill and can be found there.

Copy the two folders out of completed UI conversation folder called `assets/` into your Unity project as
`Assets/UIBuilder/`:

```
design-to-unity/assets/Editor    ──▶   Assets/UIBuilder/Editor
design-to-unity/assets/Runtime   ──▶   Assets/UIBuilder/Runtime
```

You only need the Unity tools once per project. It will add a "Tools > UI Builder" "option to the top of the Unity editor. 

From there you can select which manifest (UI/MENU) you want to setup in Unity and click build. By default it will create the required TMP files, convert images to sprites and create a Unity Canvas root.

**Tool Details**:

| | |
|---|---|
| **Package** | Picks up any `ui-export` package under `Assets/`. *Rescan* after copying a new one. |
| **Screen** | Which screen to build. |
| **Target** | An existing Canvas, or leave empty to create one configured from the manifest. |
| **Validate** | Missing sprites, missing fonts, unimplemented actions, dangling navigation — read it before building. |
| **Build** | Constructs the hierarchy. Refuses if validation found errors. |

---

## Licence

MIT, see `LICENSE`. Fonts inside an exported package keep their own licences,
copied into `fonts/licenses/`.
