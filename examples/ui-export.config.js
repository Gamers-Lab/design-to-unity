/* ui-export config — ASHFALL PROTOCOL
 *
 *   node skills/design-to-unity/scripts/export.js ui-export.config.js
 *   node skills/design-to-unity/scripts/verify.js ui-export.config.js --write
 *   node skills/design-to-unity/scripts/validate.js ui-export-package
 *
 * Everything project-specific lives here; the scripts know only the format.
 */

const path = require('path');
const file = (p) => 'file://' + path.resolve(__dirname, p);

/* Unity's own ColorBlock defaults, so hover/press feels native rather than invented.
   Chosen at slicing time — see SPEC §5.3. */
const COLOR_TINT = {
  transition: 'colorTint',
  tint: {
    normal: '#ffffff', highlighted: '#f5f5f5', pressed: '#c8c8c8',
    selected: '#f5f5f5', disabled: '#c8c8c880',
    colorMultiplier: 1, fadeDuration: 0.1,
  },
};

const RAIL_SLICE = { left: 31, right: 12, top: 12, bottom: 12 };
const MENU_SLICE = { left: 22, right: 22, top: 22, bottom: 22 };

module.exports = {
  out: 'ui-export-package',
  project: {
    id: 'ashfall-protocol',
    name: 'ASHFALL PROTOCOL',
    source: 'project/Ashfall Protocol Menu.dc.html',
  },
  designResolution: { width: 1920, height: 1080 },
  spriteScale: 2,
  interaction: COLOR_TINT,

  fonts: [
    { family: 'Chakra Petch', weight: 400, source: 'unity-export/fonts/ChakraPetch-Regular.ttf',
      license: 'SIL OFL 1.1', usage: 'PROTOCOL wordmark' },
    { family: 'Chakra Petch', weight: 600, source: 'unity-export/fonts/ChakraPetch-SemiBold.ttf',
      license: 'SIL OFL 1.1', usage: 'save card location' },
    { family: 'Chakra Petch', weight: 700, source: 'unity-export/fonts/ChakraPetch-Bold.ttf',
      license: 'SIL OFL 1.1', usage: 'menu labels, headings, ticker headline' },
    { family: 'Share Tech Mono', weight: 400, source: 'unity-export/fonts/ShareTechMono-Regular.ttf',
      license: 'SIL OFL 1.1', usage: 'labels, stats, sub-lines, tracked uppercase' },
  ],
  licenses: ['unity-export/fonts/OFL-chakrapetch.txt', 'unity-export/fonts/OFL-sharetechmono.txt'],

  palette: [
    { id: 'ink', value: '#01110b' },
    { id: 'panel', value: '#02160e' },
    { id: 'phosphor', value: '#21e57f' },
    { id: 'phosphorSoft', value: '#7bf5b8' },
    { id: 'phosphorBright', value: '#b9ffd9' },
  ],

  unityNote:
    'Layers use exact top-left anchoring so the frame reproduces 1:1; anchorHint records intent ' +
    'if you later move to responsive anchoring. Screen match mode "Expand" letterboxes rather than ' +
    'cropping, matching the web build. Compression is off because the phosphor gradients band badly.',

  screens: [{
    id: 'main_menu',
    name: 'Main Menu',
    description: 'Direction 1b BREACH — green phosphor terminal',
    url: file('index.html'),
    root: '.frame',
    ground: '#01110b',
    // the page fits itself to the viewport; pin it to 1:1 for a deterministic slice
    prepare: () => { document.documentElement.style.setProperty('--scale', '1'); },
    interaction: COLOR_TINT,

    groups: {
      menu_new_game: 'menu', menu_continue: 'menu', menu_settings: 'menu', menu_exit: 'menu',
      rail_credits: 'rail', rail_extras: 'rail', rail_gallery: 'rail',
      rail_social: 'rail', rail_language: 'rail',
    },

    // Explicit, because automatic neighbour-finding guesses badly on this layout
    navigation: {
      menu_new_game: { down: 'menu_continue', right: 'promo_view_button' },
      menu_continue: { up: 'menu_new_game', down: 'menu_settings', right: 'promo_view_button' },
      menu_settings: { up: 'menu_continue', down: 'menu_exit', right: 'promo_view_button' },
      menu_exit:     { up: 'menu_settings', down: 'rail_credits', right: 'promo_view_button' },
      rail_credits:  { up: 'menu_exit', right: 'rail_extras' },
      rail_extras:   { up: 'menu_exit', left: 'rail_credits', right: 'rail_gallery' },
      rail_gallery:  { up: 'menu_exit', left: 'rail_extras', right: 'rail_social' },
      rail_social:   { up: 'menu_exit', left: 'rail_gallery', right: 'rail_language' },
      rail_language: { up: 'menu_exit', left: 'rail_social' },
      promo_view_button: { left: 'menu_new_game' },
    },

    components: [
      { id: 'background', sel: '.frame', type: 'art', anchor: ['stretch', 'stretch'],
        opaque: true, selfVisible: true, show: ['.frame__glow', '.frame__scanlines'],
        note: 'Full-frame ground: ink fill + radial glow + 4px scanlines. Can be replaced by a solid #01110b image, a stretched radial-gradient sprite and a tiled scanline material.' },

      { id: 'status_bar', sel: '.statusbar', type: 'panel', anchor: ['stretch', 'top'] },

      { id: 'subject_portrait', sel: '.subject', type: 'art', anchor: ['left', 'top'], noText: true,
        hide: ['.subject__caption', '.subject__reticle', '.subject__sweep', '.subject__id'],
        note: 'Character portrait with its duotone/scanline treatment, panel ground and notched border. The photo screen-blends against the panel ground, so the ground is part of this sprite.' },

      { id: 'subject_overlay', sel: '.subject', type: 'art', anchor: ['left', 'top'],
        hide: ['.subject__photo', '.subject__tint', '.subject__scanlines'], clearBackground: true,
        note: 'HUD chrome over the portrait: reticle, scan sweep, bottom fade, LVL badge and stat chip outlines. Stack on top of subject_portrait at the same rect.' },

      { id: 'presence_badge', sel: '.presence', type: 'panel', anchor: ['left', 'top'],
        nineSlice: { left: 32, right: 12, top: 12, bottom: 12 } },

      { id: 'rail_credits',  sel: '.rail__item:nth-of-type(1)', type: 'button', anchor: ['left', 'top'], action: 'OpenCredits',  nineSlice: RAIL_SLICE },
      { id: 'rail_extras',   sel: '.rail__item:nth-of-type(2)', type: 'button', anchor: ['left', 'top'], action: 'OpenExtras',   nineSlice: RAIL_SLICE },
      { id: 'rail_gallery',  sel: '.rail__item:nth-of-type(3)', type: 'button', anchor: ['left', 'top'], action: 'OpenGallery',  nineSlice: RAIL_SLICE },
      { id: 'rail_social',   sel: '.rail__item:nth-of-type(4)', type: 'button', anchor: ['left', 'top'], action: 'OpenSocial',   nineSlice: RAIL_SLICE },
      { id: 'rail_language', sel: '.rail__item:nth-of-type(5)', type: 'button', anchor: ['left', 'top'], action: 'OpenLanguage', nineSlice: RAIL_SLICE },

      { id: 'wordmark_kicker', sel: '.wordmark__kicker', type: 'text', anchor: ['left', 'top'], sprite: false },
      { id: 'wordmark_ashfall', sel: '.wordmark__line1', type: 'art', anchor: ['left', 'top'], pad: 44, keepText: true,
        note: 'Baked because of the 30px phosphor bloom. The string is still exported (marked baked) — drop the sprite and use TMP with a glow if you would rather keep it live.' },
      { id: 'wordmark_protocol', sel: '.wordmark__line2', type: 'text', anchor: ['left', 'top'], sprite: false },

      { id: 'menu_new_game', sel: '.menu__item:nth-of-type(1)', type: 'button', anchor: ['left', 'top'],
        action: 'NewGame', variant: 'selected', nineSlice: MENU_SLICE,
        note: 'Selected/highlighted treatment in the design: solid phosphor fill, dark text.' },
      { id: 'menu_continue', sel: '.menu__item:nth-of-type(2)', type: 'button', anchor: ['left', 'top'],
        action: 'Continue', variant: 'normal', nineSlice: MENU_SLICE },
      { id: 'menu_settings', sel: '.menu__item:nth-of-type(3)', type: 'button', anchor: ['left', 'top'],
        action: 'OpenSettings', variant: 'normal', nineSlice: MENU_SLICE },
      { id: 'menu_exit', sel: '.menu__item:nth-of-type(4)', type: 'button', anchor: ['left', 'top'],
        action: 'QuitToDesktop', variant: 'dimmed', nineSlice: MENU_SLICE,
        note: 'Lower-emphasis variant: fainter border and fill than the two normal rows.' },

      { id: 'save_card', sel: '.savecard', type: 'panel', anchor: ['right', 'top'],
        note: 'The 41% progress fill is baked into this sprite. For a data-driven bar, replace that region with a Unity Image set to Filled.' },

      { id: 'binary_column', sel: '.binary', type: 'text', anchor: ['right', 'top'], sprite: false,
        note: 'Decorative. The four rows spell "HELLO OPERATOR K" in ASCII binary.' },

      { id: 'promo_card', sel: '.promo', type: 'panel', anchor: ['right', 'top'] },
      { id: 'promo_view_button', sel: '.promo__cta', type: 'button', anchor: ['right', 'top'], action: 'OpenStorePage' },

      { id: 'news_ticker', sel: '.ticker', type: 'panel', anchor: ['stretch', 'bottom'] },

      { id: 'legal_line', sel: '.legal', type: 'text', anchor: ['left', 'bottom'], sprite: false },
      { id: 'input_hints', sel: '.hints', type: 'panel', anchor: ['right', 'bottom'],
        note: 'Sprite holds the three key outlines (A / B / RB); the glyph letters and labels are text.' },
    ],
  }],
};
