using System;
using System.Collections.Generic;
using System.Reflection;
using TMPro;
using UnityEditor;
using UnityEditor.Events;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Events;
using UnityEngine.EventSystems;
using UnityEngine.UI;
using static UIBuilder.Editor.UIBuilderManifest;
using Object = UnityEngine.Object;

namespace UIBuilder.Editor
{
    /// <summary>
    /// Builds a screen into the open scene. Layers are created in manifest
    /// order, which is draw order, so sibling index handles overlap.
    /// Re-running replaces the previous build of the same screen.
    /// </summary>
    public static class UIBuilderBuilder
    {
        public class Options
        {
            public bool bakeFonts = true;
            public bool generateActions = true;
            public bool saveAsPrefab = false;
            /// Use UIBuilderButton for spriteSwap states, so text colour and rect
            /// change too. Off falls back to Unity's built-in SpriteSwap, which
            /// swaps the image only.
            public bool richSpriteSwap = true;
        }

        public class BuildResult
        {
            public GameObject root;
            public List<string> log = new List<string>();
            public bool actionsStubJustCreated;
        }

        public static BuildResult Build(LoadResult load, ScreenData screen, Canvas target, Options opts)
        {
            var result = new BuildResult();
            ManifestData m = load.manifest;

            ApplySpriteImportSettings(load, screen, result.log);

            var fontAssets = new Dictionary<string, TMP_FontAsset>();
            if (m.fonts != null)
            {
                foreach (FontFaceData face in m.fonts)
                {
                    TMP_FontAsset asset = opts.bakeFonts
                        ? BakeOrFind(load.packageRoot, face, result.log)
                        : UIBuilderFontBaker.FindFontAsset(load.packageRoot, face);
                    if (asset != null) fontAssets[UIBuilderValidator.FontKey(face.family, face.weight)] = asset;
                }
            }

            if (opts.generateActions && UIBuilderValidator.FindActionsType(screen) == null)
            {
                if (UIBuilderActionsGenerator.Generate(load, screen, result.log))
                    result.actionsStubJustCreated = true;
            }

            Canvas canvas = target != null ? target : CreateCanvas(m, result.log);
            EnsureEventSystem(result.log);
            RemovePreviousBuild(m, screen, result.log);

            GameObject root = new GameObject(ScreenObjectName(screen), typeof(RectTransform));
            Undo.RegisterCreatedObjectUndo(root, "Build " + screen.name);
            var rootRt = (RectTransform)root.transform;
            rootRt.SetParent(canvas.transform, false);
            Stretch(rootRt);

            var marker = root.AddComponent<UIBuilderScreen>();
            marker.projectId = m.project != null ? m.project.id : "";
            marker.screenId = screen.id;
            marker.formatVersion = m.formatVersion;
            marker.manifestPath = load.assetPath;

            var groups = new Dictionary<string, Transform>();
            var selectables = new Dictionary<string, Selectable>();

            foreach (LayerData layer in screen.layers)
            {
                Transform parent = rootRt;
                if (HasGroup(layer))
                {
                    Transform group;
                    if (!groups.TryGetValue(layer.group, out group))
                    {
                        var groupGo = new GameObject(layer.group, typeof(RectTransform));
                        var groupRt = (RectTransform)groupGo.transform;
                        groupRt.SetParent(rootRt, false);
                        Stretch(groupRt);   // identity, so children keep screen coordinates
                        group = groupRt;
                        groups[layer.group] = group;
                    }
                    parent = group;
                }

                Selectable selectable = CreateLayer(parent, layer, load, fontAssets, opts, result.log);
                if (selectable != null) selectables[layer.id] = selectable;
            }

            WireNavigation(screen, selectables, result.log);
            WireActions(screen, root, selectables, result.log);

            if (opts.saveAsPrefab) SaveAsPrefab(load, screen, root, result.log);

            EditorSceneManager.MarkSceneDirty(root.scene);
            Selection.activeGameObject = root;
            result.root = root;
            result.log.Add("Built \"" + screen.name + "\": " + screen.layers.Length + " layers. Save the scene to keep it.");
            return result;
        }

        // ------------------------------------------------------------- canvas

        static Canvas CreateCanvas(ManifestData m, List<string> log)
        {
            var go = new GameObject("UI Canvas", typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
            Undo.RegisterCreatedObjectUndo(go, "Create Canvas");

            var canvas = go.GetComponent<Canvas>();
            var scaler = go.GetComponent<CanvasScaler>();

            RenderMode renderMode = RenderMode.ScreenSpaceOverlay;
            CanvasScaler.ScaleMode scaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
            CanvasScaler.ScreenMatchMode matchMode = CanvasScaler.ScreenMatchMode.Expand;
            var reference = new Vector2(m.designResolution.width, m.designResolution.height);
            float match = 0.5f;

            UnitySetupData setup = m.unitySetup;
            if (setup != null)
            {
                if (setup.canvas != null && !string.IsNullOrEmpty(setup.canvas.renderMode))
                    TryEnum(setup.canvas.renderMode, ref renderMode, "canvas.renderMode", log);

                CanvasScalerData cs = setup.canvasScaler;
                if (cs != null)
                {
                    if (!string.IsNullOrEmpty(cs.uiScaleMode)) TryEnum(cs.uiScaleMode, ref scaleMode, "canvasScaler.uiScaleMode", log);
                    if (!string.IsNullOrEmpty(cs.screenMatchMode)) TryEnum(cs.screenMatchMode, ref matchMode, "canvasScaler.screenMatchMode", log);
                    if (cs.referenceResolution != null && cs.referenceResolution.Length >= 2)
                        reference = new Vector2(cs.referenceResolution[0], cs.referenceResolution[1]);
                    match = cs.matchWidthOrHeight;
                }
            }

            canvas.renderMode = renderMode;
            scaler.uiScaleMode = scaleMode;
            scaler.referenceResolution = reference;
            scaler.screenMatchMode = matchMode;
            scaler.matchWidthOrHeight = match;

            log.Add("Created canvas at " + reference.x + "x" + reference.y + " (" + matchMode + ").");
            return canvas;
        }

        static void EnsureEventSystem(List<string> log)
        {
            if (Object.FindObjectsOfType<EventSystem>(true).Length > 0) return;

            var go = new GameObject("EventSystem", typeof(EventSystem));
            Undo.RegisterCreatedObjectUndo(go, "Create EventSystem");

            // Resolved by name so this compiles whether or not the Input System
            // package is installed — a hard using-directive would break projects
            // still on the legacy input manager.
            Type moduleType = Type.GetType("UnityEngine.InputSystem.UI.InputSystemUIInputModule, Unity.InputSystem");
            if (moduleType != null) go.AddComponent(moduleType);
            else go.AddComponent<StandaloneInputModule>();

            log.Add("Created EventSystem (" + (moduleType != null ? "Input System" : "legacy input") + ").");
        }

        static void RemovePreviousBuild(ManifestData m, ScreenData screen, List<string> log)
        {
            string projectId = m.project != null ? m.project.id : "";
            UIBuilderScreen[] existing = Object.FindObjectsOfType<UIBuilderScreen>(true);
            foreach (UIBuilderScreen s in existing)
            {
                if (s == null || s.screenId != screen.id || s.projectId != projectId) continue;
                log.Add("Replaced previous build of \"" + screen.id + "\".");
                Undo.DestroyObjectImmediate(s.gameObject);
            }
        }

        // ------------------------------------------------------------- layers

        static Selectable CreateLayer(Transform parent, LayerData layer, LoadResult load,
                                      Dictionary<string, TMP_FontAsset> fonts, Options opts, List<string> log)
        {
            var go = new GameObject(layer.id, typeof(RectTransform));
            var rt = (RectTransform)go.transform;
            rt.SetParent(parent, false);
            ApplyRect(rt, layer.unity, layer.rect);

            Image image = null;
            if (HasSprite(layer)) image = CreateSpriteChild(go.transform, layer, load, log);

            // Buttons are created before their text so state visuals can reference it.
            bool rich = opts.richSpriteSwap && HasInteraction(layer)
                        && layer.interaction.transition == "spriteSwap" && HasStates(layer.interaction);

            Button button = null;
            if (layer.interactable)
            {
                button = rich ? go.AddComponent<UIBuilderButton>() : go.AddComponent<Button>();
                button.targetGraphic = image;
            }

            var texts = new Dictionary<string, TextMeshProUGUI>();
            if (layer.texts != null)
            {
                foreach (TextRunData run in layer.texts)
                {
                    if (run.baked || string.IsNullOrEmpty(run.content)) continue;
                    TextMeshProUGUI tmp = CreateText(go.transform, run, fonts, log);
                    if (tmp != null && !string.IsNullOrEmpty(run.key)) texts[run.key] = tmp;
                }
            }

            if (button != null) ApplyInteraction(button, layer, load, image, texts, rich, log);
            return button;
        }

        static Image CreateSpriteChild(Transform layerTf, LayerData layer, LoadResult load, List<string> log)
        {
            var go = new GameObject("sprite", typeof(RectTransform), typeof(Image));
            var rt = (RectTransform)go.transform;
            rt.SetParent(layerTf, false);
            TopLeft(rt);

            // The sprite rect can differ from the layer rect: whole-pixel expansion,
            // and padding for glows that spill outside the element's bounds.
            RectData sr = layer.sprite.rect;
            rt.anchoredPosition = new Vector2(sr.x - layer.rect.x, -(sr.y - layer.rect.y));
            rt.sizeDelta = new Vector2(sr.width, sr.height);

            var image = go.GetComponent<Image>();
            image.sprite = LoadSprite(load, layer.sprite, layer.id, log);
            image.type = HasBorder(layer.sprite.nineSliceSpritePx) ? Image.Type.Sliced : Image.Type.Simple;
            image.raycastTarget = layer.interactable;
            return image;
        }

        static Sprite LoadSprite(LoadResult load, SpriteData data, string layerId, List<string> log)
        {
            string path = AssetPathFor(load.packageRoot, data.file);
            var sprite = AssetDatabase.LoadAssetAtPath<Sprite>(path);
            if (sprite == null) log.Add("Could not load sprite for \"" + layerId + "\": " + path);
            return sprite;
        }

        static TextMeshProUGUI CreateText(Transform layerTf, TextRunData run,
                               Dictionary<string, TMP_FontAsset> fonts, List<string> log)
        {
            var go = new GameObject(TextObjectName(run), typeof(RectTransform), typeof(TextMeshProUGUI));
            var rt = (RectTransform)go.transform;
            rt.SetParent(layerTf, false);
            TopLeft(rt);

            // Vertical placement uses the baseline, the one datum renderers agree
            // on. TMP's Baseline alignment puts the first baseline at the rect's
            // vertical centre, so centre the rect on baselineY.
            float baselineInParent = run.offsetInParent.y + (run.baselineY - run.rect.y);
            float height = run.rect.height;
            rt.anchoredPosition = new Vector2(run.offsetInParent.x, -(baselineInParent - height / 2f));
            rt.sizeDelta = new Vector2(run.rect.width, height);

            var tmp = go.GetComponent<TextMeshProUGUI>();
            TMP_FontAsset font;
            if (run.font != null && fonts.TryGetValue(UIBuilderValidator.FontKey(run.font.family, run.font.weight), out font) && font != null)
                tmp.font = font;

            if (run.font != null)
            {
                tmp.fontSize = run.font.size;
                // manifest letterSpacing is pixels; TMP character spacing is em/100
                tmp.characterSpacing = run.font.size > 0f ? run.font.letterSpacing / run.font.size * 100f : 0f;

                if (run.font.lineHeight > 0f && tmp.font != null && run.font.size > 0f)
                {
                    FaceInfo face = tmp.font.faceInfo;
                    if (face.pointSize > 0)
                    {
                        float defaultLineHeightPx = face.lineHeight / (float)face.pointSize * run.font.size;
                        tmp.lineSpacing = (run.font.lineHeight - defaultLineHeightPx) / run.font.size * 100f;
                    }
                }
                if (run.font.style == "italic") tmp.fontStyle = FontStyles.Italic;
            }

            Color color;
            if (!string.IsNullOrEmpty(run.color) && ColorUtility.TryParseHtmlString(run.color, out color)) tmp.color = color;
            else log.Add("Unreadable colour \"" + run.color + "\" on text " + run.key);

            tmp.horizontalAlignment = run.align == "center" ? HorizontalAlignmentOptions.Center
                                    : run.align == "right" ? HorizontalAlignmentOptions.Right
                                    : HorizontalAlignmentOptions.Left;
            tmp.verticalAlignment = VerticalAlignmentOptions.Baseline;
            tmp.textWrappingMode = TextWrappingModes.NoWrap;
            tmp.overflowMode = TextOverflowModes.Overflow;
            tmp.richText = false;
            tmp.raycastTarget = false;
            tmp.text = run.content;
            return tmp;
        }

        // -------------------------------------------------------- interaction

        static void ApplyInteraction(Button button, LayerData layer, LoadResult load, Image image,
                                     Dictionary<string, TextMeshProUGUI> texts, bool rich, List<string> log)
        {
            if (!HasInteraction(layer))
            {
                button.transition = Selectable.Transition.None;
                return;
            }

            InteractionData it = layer.interaction;
            switch (it.transition)
            {
                case "colorTint":
                    button.transition = Selectable.Transition.ColorTint;
                    if (it.tint != null)
                    {
                        ColorBlock block = button.colors;
                        block.normalColor = ParseColor(it.tint.normal, block.normalColor);
                        block.highlightedColor = ParseColor(it.tint.highlighted, block.highlightedColor);
                        block.pressedColor = ParseColor(it.tint.pressed, block.pressedColor);
                        block.selectedColor = ParseColor(it.tint.selected, block.selectedColor);
                        block.disabledColor = ParseColor(it.tint.disabled, block.disabledColor);
                        if (it.tint.colorMultiplier > 0f) block.colorMultiplier = it.tint.colorMultiplier;
                        if (it.tint.fadeDuration > 0f) block.fadeDuration = it.tint.fadeDuration;
                        button.colors = block;
                    }
                    break;

                case "spriteSwap":
                    if (rich) ApplyRichStates(button as UIBuilderButton, layer, load, image, texts, log);
                    else ApplyPlainSpriteSwap(button, layer, load, log);
                    break;

                default:
                    button.transition = Selectable.Transition.None;
                    break;
            }
        }

        /// Unity's own SpriteSwap: swaps the image and nothing else. Text colour and
        /// per-state rects are lost, which is why richSpriteSwap exists.
        static void ApplyPlainSpriteSwap(Button button, LayerData layer, LoadResult load, List<string> log)
        {
            button.transition = Selectable.Transition.SpriteSwap;
            if (!HasStates(layer.interaction)) return;

            SpriteState state = button.spriteState;
            StatesData s = layer.interaction.states;
            if (HasSprite(s.highlighted)) state.highlightedSprite = LoadSprite(load, s.highlighted, layer.id, log);
            if (HasSprite(s.pressed)) state.pressedSprite = LoadSprite(load, s.pressed, layer.id, log);
            if (HasSprite(s.selected)) state.selectedSprite = LoadSprite(load, s.selected, layer.id, log);
            if (HasSprite(s.disabled)) state.disabledSprite = LoadSprite(load, s.disabled, layer.id, log);
            button.spriteState = state;

            int recolours = CountRecolours(layer.interaction.states);
            if (recolours > 0)
            {
                log.Add("\"" + layer.id + "\": " + recolours + " state(s) recolour text, which built-in SpriteSwap " +
                        "cannot do — enable \"Rich sprite swap\" to keep them readable.");
            }
        }

        static void ApplyRichStates(UIBuilderButton button, LayerData layer, LoadResult load, Image image,
                                    Dictionary<string, TextMeshProUGUI> texts, List<string> log)
        {
            if (button == null) return;

            // The component drives the visuals itself, so the native transition stays out of the way.
            button.transition = Selectable.Transition.None;
            button.targetImage = image;

            // Normal carries every run's resting colour, so any state can be undone.
            button.normal = Visual(layer.sprite, null, layer, load, texts, log);
            var resting = new List<UIBuilderButton.TextColor>();
            if (layer.texts != null)
            {
                foreach (TextRunData run in layer.texts)
                {
                    TextMeshProUGUI tmp;
                    if (run.baked || string.IsNullOrEmpty(run.key)) continue;
                    if (!texts.TryGetValue(run.key, out tmp) || tmp == null) continue;
                    Color c;
                    if (!ColorUtility.TryParseHtmlString(run.color, out c)) continue;
                    resting.Add(new UIBuilderButton.TextColor { text = tmp, color = c });
                }
            }
            button.normal.textColors = resting.ToArray();

            StatesData s = layer.interaction.states;
            button.highlighted = Visual(s.highlighted, s.highlighted, layer, load, texts, log);
            button.pressed = Visual(s.pressed, s.pressed, layer, load, texts, log);
            button.selected = Visual(s.selected, s.selected, layer, load, texts, log);
            button.disabled = Visual(s.disabled, s.disabled, layer, load, texts, log);
        }

        static UIBuilderButton.StateVisual Visual(SpriteData sprite, SpriteData overrides, LayerData layer,
                                                  LoadResult load, Dictionary<string, TextMeshProUGUI> texts,
                                                  List<string> log)
        {
            var v = new UIBuilderButton.StateVisual();
            if (HasSprite(sprite))
            {
                v.hasSprite = true;
                v.sprite = LoadSprite(load, sprite, layer.id, log);
                v.size = new Vector2(sprite.rect.width, sprite.rect.height);
                v.offset = new Vector2(sprite.rect.x - layer.rect.x, sprite.rect.y - layer.rect.y);
            }

            var colors = new List<UIBuilderButton.TextColor>();
            if (overrides != null && overrides.texts != null)
            {
                foreach (StateTextData st in overrides.texts)
                {
                    TextMeshProUGUI tmp;
                    Color c;
                    if (st == null || string.IsNullOrEmpty(st.key)) continue;
                    if (!texts.TryGetValue(st.key, out tmp) || tmp == null)
                    {
                        log.Add("\"" + layer.id + "\": state recolours text \"" + st.key + "\", which is not on this layer.");
                        continue;
                    }
                    if (!ColorUtility.TryParseHtmlString(st.color, out c)) continue;
                    colors.Add(new UIBuilderButton.TextColor { text = tmp, color = c });
                }
            }
            v.textColors = colors.ToArray();
            return v;
        }

        static int CountRecolours(StatesData s)
        {
            if (s == null) return 0;
            int n = 0;
            foreach (SpriteData sp in new[] { s.highlighted, s.pressed, s.selected, s.disabled })
                if (sp != null && sp.texts != null && sp.texts.Length > 0) n++;
            return n;
        }

        static void WireNavigation(ScreenData screen, Dictionary<string, Selectable> selectables, List<string> log)
        {
            int wired = 0;
            foreach (LayerData layer in screen.layers)
            {
                Selectable self;
                if (!HasNavigation(layer) || !selectables.TryGetValue(layer.id, out self)) continue;

                Navigation nav = self.navigation;
                nav.mode = Navigation.Mode.Explicit;
                nav.selectOnUp = Lookup(selectables, layer.navigation.up);
                nav.selectOnDown = Lookup(selectables, layer.navigation.down);
                nav.selectOnLeft = Lookup(selectables, layer.navigation.left);
                nav.selectOnRight = Lookup(selectables, layer.navigation.right);
                self.navigation = nav;
                wired++;
            }
            if (wired > 0) log.Add("Explicit navigation wired on " + wired + " element(s).");
        }

        static Selectable Lookup(Dictionary<string, Selectable> map, string id)
        {
            Selectable found;
            if (!string.IsNullOrEmpty(id) && map.TryGetValue(id, out found)) return found;
            return null;
        }

        static void WireActions(ScreenData screen, GameObject root, Dictionary<string, Selectable> selectables, List<string> log)
        {
            Type actionsType = UIBuilderValidator.FindActionsType(screen);
            if (actionsType == null)
            {
                log.Add(UIBuilderValidator.ActionsClassName(screen) + " not compiled yet — buttons left unwired. Build again once Unity finishes compiling.");
                return;
            }

            var actions = root.GetComponent(actionsType) as MonoBehaviour;
            if (actions == null) actions = root.AddComponent(actionsType) as MonoBehaviour;
            if (actions == null)
            {
                log.Add(actionsType.Name + " could not be added to the root (is it a MonoBehaviour?). Buttons left unwired.");
                return;
            }

            int wired = 0, missing = 0;
            foreach (LayerData layer in screen.layers)
            {
                Selectable selectable;
                if (!layer.interactable || string.IsNullOrEmpty(layer.action)) continue;
                if (!selectables.TryGetValue(layer.id, out selectable)) continue;

                var button = selectable as Button;
                if (button == null) continue;

                UnityAction call = null;
                try { call = Delegate.CreateDelegate(typeof(UnityAction), actions, layer.action, false, false) as UnityAction; }
                catch (Exception) { call = null; }

                if (call == null) { missing++; continue; }
                UnityEventTools.AddPersistentListener(button.onClick, call);
                wired++;
            }

            log.Add("Wired " + wired + " button(s) to " + actionsType.Name +
                    (missing > 0 ? "; " + missing + " had no matching method." : "."));
        }

        // ------------------------------------------------------------ imports

        static void ApplySpriteImportSettings(LoadResult load, ScreenData screen, List<string> log)
        {
            AssetDatabase.Refresh();

            SpriteImportData s = load.manifest.unitySetup != null ? load.manifest.unitySetup.spriteImport : null;
            float ppu = s != null && s.pixelsPerUnit > 0f ? s.pixelsPerUnit : load.manifest.spriteScale * 100f;
            int maxSize = s != null && s.maxTextureSize >= 32 ? s.maxTextureSize : 4096;

            FilterMode filter = FilterMode.Bilinear;
            SpriteMeshType mesh = SpriteMeshType.FullRect;
            if (s != null)
            {
                if (!string.IsNullOrEmpty(s.filterMode)) TryEnum(s.filterMode, ref filter, "spriteImport.filterMode", log);
                if (!string.IsNullOrEmpty(s.meshType)) TryEnum(s.meshType, ref mesh, "spriteImport.meshType", log);
            }
            TextureImporterCompression compression = ParseCompression(s != null ? s.compression : null);

            var done = new HashSet<string>();
            int count = 0;
            foreach (LayerData layer in screen.layers)
            {
                foreach (SpriteData sp in UIBuilderValidator.SpritesOf(layer))
                {
                    string path = AssetPathFor(load.packageRoot, sp.file);
                    if (!done.Add(path)) continue;   // shared sprites are imported once

                    var importer = AssetImporter.GetAtPath(path) as TextureImporter;
                    if (importer == null) { log.Add("No importer for " + path); continue; }

                    importer.textureType = TextureImporterType.Sprite;
                    importer.spriteImportMode = SpriteImportMode.Single;
                    importer.spritePixelsPerUnit = ppu;
                    importer.mipmapEnabled = s != null && s.generateMipMaps;
                    importer.filterMode = filter;
                    importer.textureCompression = compression;
                    importer.alphaIsTransparency = s == null || s.alphaIsTransparency;
                    importer.sRGBTexture = true;
                    importer.maxTextureSize = maxSize;

                    var settings = new TextureImporterSettings();
                    importer.ReadTextureSettings(settings);
                    settings.spriteMeshType = mesh;
                    BorderData b = sp.nineSliceSpritePx;
                    settings.spriteBorder = HasBorder(b) ? new Vector4(b.left, b.bottom, b.right, b.top) : Vector4.zero;
                    importer.SetTextureSettings(settings);
                    importer.SaveAndReimport();
                    count++;
                }
            }
            log.Add("Imported " + count + " sprite(s) at " + ppu + " PPU, max size " + maxSize + ".");
        }

        static TMP_FontAsset BakeOrFind(string packageRoot, FontFaceData face, List<string> log)
        {
            string message;
            TMP_FontAsset asset = UIBuilderFontBaker.EnsureFontAsset(packageRoot, face, out message);
            if (!string.IsNullOrEmpty(message)) log.Add(message);
            return asset;
        }

        static void SaveAsPrefab(LoadResult load, ScreenData screen, GameObject root, List<string> log)
        {
            string dir = load.packageRoot + "/Prefabs";
            if (!System.IO.Directory.Exists(ToFullPath(dir))) System.IO.Directory.CreateDirectory(ToFullPath(dir));
            string path = dir + "/" + ScreenObjectName(screen) + ".prefab";
            PrefabUtility.SaveAsPrefabAsset(root, path);
            log.Add("Saved prefab: " + path);
        }

        // ------------------------------------------------------------- helpers

        static void ApplyRect(RectTransform rt, UnityRectData u, RectData rect)
        {
            if (HasUnityRect(u))
            {
                rt.anchorMin = ToVector2(u.anchorMin);
                rt.anchorMax = ToVector2(u.anchorMax);
                rt.pivot = ToVector2(u.pivot);
                rt.anchoredPosition = ToVector2(u.anchoredPosition);
                rt.sizeDelta = ToVector2(u.sizeDelta);
                return;
            }
            // unity block is optional; design coordinates are enough
            TopLeft(rt);
            rt.anchoredPosition = new Vector2(rect.x, -rect.y);
            rt.sizeDelta = new Vector2(rect.width, rect.height);
        }

        static void TopLeft(RectTransform rt)
        {
            rt.anchorMin = new Vector2(0f, 1f);
            rt.anchorMax = new Vector2(0f, 1f);
            rt.pivot = new Vector2(0f, 1f);
        }

        static void Stretch(RectTransform rt)
        {
            rt.anchorMin = Vector2.zero;
            rt.anchorMax = Vector2.one;
            rt.pivot = new Vector2(0.5f, 0.5f);
            rt.offsetMin = Vector2.zero;
            rt.offsetMax = Vector2.zero;
        }

        static Vector2 ToVector2(float[] a)
        {
            return a != null && a.Length >= 2 ? new Vector2(a[0], a[1]) : Vector2.zero;
        }

        static Color ParseColor(string hex, Color fallback)
        {
            Color c;
            return !string.IsNullOrEmpty(hex) && ColorUtility.TryParseHtmlString(hex, out c) ? c : fallback;
        }

        static TextureImporterCompression ParseCompression(string value)
        {
            switch (value)
            {
                case "LowQuality": return TextureImporterCompression.CompressedLQ;
                case "NormalQuality": return TextureImporterCompression.Compressed;
                case "HighQuality": return TextureImporterCompression.CompressedHQ;
                default: return TextureImporterCompression.Uncompressed;
            }
        }

        static void TryEnum<T>(string value, ref T target, string field, List<string> log) where T : struct
        {
            T parsed;
            if (Enum.TryParse<T>(value, false, out parsed)) target = parsed;
            else log.Add("Unknown " + field + " \"" + value + "\" — keeping " + target + ".");
        }

        static string ScreenObjectName(ScreenData screen)
        {
            return string.IsNullOrEmpty(screen.name) ? screen.id : screen.name;
        }

        static string TextObjectName(TextRunData run)
        {
            string text = run.content ?? "";
            if (text.Length > 24) text = text.Substring(0, 24);
            return text.Length > 0 ? "text \"" + text + "\"" : "text";
        }
    }
}
