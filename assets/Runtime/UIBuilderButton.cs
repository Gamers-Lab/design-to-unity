using System;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

namespace UIBuilder
{
    /// <summary>
    /// A Button that swaps richer visuals per state than Unity's SpriteSwap can.
    ///
    /// It *inherits* Button rather than replacing it, so everything already
    /// written against Button keeps working: onClick, interactable, navigation,
    /// Selectable lookups, the EventSystem, and any code doing
    /// GetComponent&lt;Button&gt;().
    ///
    /// Two things Unity's built-in SpriteSwap cannot do, and this exists for:
    ///
    ///   1. **Text colour per state.** A highlight that fills the row needs dark
    ///      text where the resting state had light. Swapping only the sprite
    ///      leaves the label unreadable.
    ///   2. **A different rect per state.** A state whose artwork carries a glow
    ///      is physically larger than the resting sprite. SpriteSwap assigns the
    ///      image and leaves the RectTransform alone, which squashes it.
    ///
    /// States the design did not define fall back to the resting look, so a
    /// design with only a hover state behaves sensibly.
    /// </summary>
    [AddComponentMenu("UI/UI Builder Button")]
    public class UIBuilderButton : Button
    {
        [Serializable]
        public class TextColor
        {
            public TMP_Text text;
            public Color color = Color.white;
        }

        [Serializable]
        public class StateVisual
        {
            [Tooltip("False when the design has no artwork for this state")]
            public bool hasSprite;
            public Sprite sprite;

            [Tooltip("Sprite size in design pixels")]
            public Vector2 size;

            [Tooltip("Sprite offset from the layer's top-left, in design pixels")]
            public Vector2 offset;

            [Tooltip("Text colours that differ in this state; anything unlisted keeps its resting colour")]
            public TextColor[] textColors = new TextColor[0];

            public bool IsDefined
            {
                get { return hasSprite || (textColors != null && textColors.Length > 0); }
            }
        }

        [Tooltip("The Image swapped between states — normally the child named \"sprite\"")]
        public Image targetImage;

        public StateVisual normal = new StateVisual();
        public StateVisual highlighted = new StateVisual();
        public StateVisual pressed = new StateVisual();
        public StateVisual selected = new StateVisual();
        public StateVisual disabled = new StateVisual();

        RectTransform imageRect;

        protected override void Awake()
        {
            base.Awake();
            CacheImageRect();
        }

        void CacheImageRect()
        {
            imageRect = targetImage != null ? targetImage.rectTransform : null;
        }

        protected override void DoStateTransition(SelectionState state, bool instant)
        {
            // Let the base class run first: if a project configures a native
            // transition as well, it still behaves as Unity intends.
            base.DoStateTransition(state, instant);

            if (!gameObject.activeInHierarchy) return;
            Apply(Resolve(state));
        }

        StateVisual Resolve(SelectionState state)
        {
            switch (state)
            {
                case SelectionState.Highlighted: return Fallback(highlighted);
                case SelectionState.Pressed: return Fallback(pressed);
                case SelectionState.Selected: return Fallback(selected);
                case SelectionState.Disabled: return Fallback(disabled);
                default: return normal;
            }
        }

        StateVisual Fallback(StateVisual v)
        {
            return v != null && v.IsDefined ? v : normal;
        }

        void Apply(StateVisual v)
        {
            if (v == null) return;

            if (v.hasSprite && targetImage != null)
            {
                targetImage.sprite = v.sprite;
                if (imageRect == null) CacheImageRect();
                if (imageRect != null)
                {
                    imageRect.sizeDelta = v.size;
                    // manifest y grows downward, Unity's grows upward
                    imageRect.anchoredPosition = new Vector2(v.offset.x, -v.offset.y);
                }
            }

            // Reset to the resting colours first, so a state that recolours only
            // one run does not leave another stuck from the state before it.
            ApplyColors(normal);
            if (v != normal) ApplyColors(v);
        }

        void ApplyColors(StateVisual v)
        {
            if (v == null || v.textColors == null) return;
            for (int i = 0; i < v.textColors.Length; i++)
            {
                TextColor tc = v.textColors[i];
                if (tc != null && tc.text != null) tc.text.color = tc.color;
            }
        }

#if UNITY_EDITOR
        protected override void OnValidate()
        {
            base.OnValidate();
            CacheImageRect();
        }
#endif
    }
}
