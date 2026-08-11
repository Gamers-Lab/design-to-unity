using System.Collections.Generic;
using UnityEditor;
using UnityEngine;
using UnityEngine.UI;
using static UIBuilder.Editor.UIBuilderManifest;

namespace UIBuilder.Editor
{
    /// <summary>
    /// Tools > UI Builder.
    ///
    /// Finds every ui-export package in the project, shows what is in the one
    /// you pick, reports what will go wrong, and builds the chosen screen into
    /// a canvas of your choosing.
    /// </summary>
    public class UIBuilderPanel : EditorWindow
    {
        [MenuItem("Tools/UI Builder")]
        public static void Open()
        {
            var window = GetWindow<UIBuilderPanel>("UI Builder");
            window.minSize = new Vector2(420f, 380f);
            window.Refresh();
        }

        List<string> manifestPaths = new List<string>();
        string[] manifestLabels = new string[0];
        int manifestIndex;

        LoadResult load;
        string[] screenLabels = new string[0];
        int screenIndex;

        Canvas targetCanvas;
        readonly UIBuilderBuilder.Options options = new UIBuilderBuilder.Options();

        UIBuilderValidator.Report report;
        List<string> buildLog;
        Vector2 scroll;

        void OnEnable() { Refresh(); }

        public void Refresh()
        {
            manifestPaths = Discover();
            manifestLabels = new string[manifestPaths.Count];
            for (int i = 0; i < manifestPaths.Count; i++)
            {
                LoadResult probe = Load(manifestPaths[i]);
                string name = probe.Ok && probe.manifest.project != null ? probe.manifest.project.name : "(unreadable)";
                manifestLabels[i] = name + "   —   " + manifestPaths[i];
            }
            manifestIndex = Mathf.Clamp(manifestIndex, 0, Mathf.Max(0, manifestPaths.Count - 1));
            LoadSelected();
        }

        void LoadSelected()
        {
            report = null;
            buildLog = null;
            if (manifestPaths.Count == 0) { load = null; return; }

            load = Load(manifestPaths[manifestIndex]);
            if (!load.Ok || load.manifest.screens == null)
            {
                screenLabels = new string[0];
                return;
            }

            screenLabels = new string[load.manifest.screens.Length];
            for (int i = 0; i < load.manifest.screens.Length; i++)
            {
                ScreenData s = load.manifest.screens[i];
                int layers = s.layers != null ? s.layers.Length : 0;
                int buttons = 0;
                if (s.layers != null) foreach (LayerData l in s.layers) if (l.interactable) buttons++;
                screenLabels[i] = s.name + "   (" + layers + " layers, " + buttons + " buttons)";
            }
            screenIndex = Mathf.Clamp(screenIndex, 0, screenLabels.Length - 1);
        }

        ScreenData CurrentScreen()
        {
            if (load == null || !load.Ok || load.manifest.screens == null) return null;
            if (screenIndex < 0 || screenIndex >= load.manifest.screens.Length) return null;
            return load.manifest.screens[screenIndex];
        }

        void OnGUI()
        {
            EditorGUILayout.Space(6f);

            using (new EditorGUILayout.HorizontalScope())
            {
                EditorGUILayout.LabelField("Package", GUILayout.Width(70f));
                if (manifestPaths.Count == 0)
                {
                    EditorGUILayout.LabelField("no ui-export package found under Assets/");
                }
                else
                {
                    int next = EditorGUILayout.Popup(manifestIndex, manifestLabels);
                    if (next != manifestIndex) { manifestIndex = next; screenIndex = 0; LoadSelected(); }
                }
                if (GUILayout.Button("Rescan", GUILayout.Width(64f))) Refresh();
            }

            if (manifestPaths.Count == 0)
            {
                EditorGUILayout.HelpBox(
                    "Drop an exported package anywhere under Assets/ and press Rescan. " +
                    "A package is a folder containing manifest.json with \"format\": \"ui-export\".",
                    MessageType.Info);
                return;
            }

            if (load == null || !load.Ok)
            {
                EditorGUILayout.HelpBox(load != null ? load.error : "Could not read the manifest.", MessageType.Error);
                return;
            }

            ManifestData m = load.manifest;
            EditorGUILayout.LabelField("   ", "ui-export " + m.formatVersion + " · " +
                m.designResolution.width + "x" + m.designResolution.height + " · " +
                m.screens.Length + " screen(s)", EditorStyles.miniLabel);

            if (!string.IsNullOrEmpty(load.warning)) EditorGUILayout.HelpBox(load.warning, MessageType.Warning);

            using (new EditorGUILayout.HorizontalScope())
            {
                EditorGUILayout.LabelField("Screen", GUILayout.Width(70f));
                int next = EditorGUILayout.Popup(screenIndex, screenLabels);
                if (next != screenIndex) { screenIndex = next; report = null; buildLog = null; }
            }

            using (new EditorGUILayout.HorizontalScope())
            {
                EditorGUILayout.LabelField("Target", GUILayout.Width(70f));
                targetCanvas = (Canvas)EditorGUILayout.ObjectField(targetCanvas, typeof(Canvas), true);
            }
            EditorGUILayout.LabelField("   ", targetCanvas == null
                ? "empty — a new canvas will be created from the manifest"
                : "building into the existing canvas; its settings are left alone", EditorStyles.miniLabel);

            EditorGUILayout.Space(4f);
            options.bakeFonts = EditorGUILayout.ToggleLeft("Bake missing TextMeshPro font assets", options.bakeFonts);
            options.generateActions = EditorGUILayout.ToggleLeft("Generate actions stub if absent", options.generateActions);
            options.saveAsPrefab = EditorGUILayout.ToggleLeft("Save the result as a prefab", options.saveAsPrefab);
            options.richSpriteSwap = EditorGUILayout.ToggleLeft(
                new GUIContent("Rich sprite swap (UIBuilderButton)",
                    "For spriteSwap screens: uses a Button subclass that also changes text colour and " +
                    "rect per state. Off falls back to Unity's built-in SpriteSwap, which swaps the image only."),
                options.richSpriteSwap);

            ScreenData screen = CurrentScreen();
            if (screen != null && screen.verification != null && screen.verification.totalPixels > 0)
            {
                float pct = 100f * screen.verification.structuralPixels / screen.verification.totalPixels;
                EditorGUILayout.LabelField("   ", "exporter verified this screen at " +
                    pct.ToString("0.000") + "% differing pixels", EditorStyles.miniLabel);
            }

            EditorGUILayout.Space(6f);
            using (new EditorGUILayout.HorizontalScope())
            {
                if (GUILayout.Button("Validate", GUILayout.Height(24f)))
                {
                    report = UIBuilderValidator.Validate(load, screen);
                    buildLog = null;
                }

                bool blocked = report != null && !report.CanBuild;
                using (new EditorGUI.DisabledScope(screen == null || blocked))
                {
                    if (GUILayout.Button("Build", GUILayout.Height(24f)))
                    {
                        report = UIBuilderValidator.Validate(load, screen);
                        if (report.CanBuild)
                        {
                            UIBuilderBuilder.BuildResult result = UIBuilderBuilder.Build(load, screen, targetCanvas, options);
                            buildLog = result.log;
                            if (result.actionsStubJustCreated)
                                EditorUtility.DisplayDialog("Actions stub generated",
                                    "A handler class was created for this screen. Unity needs to compile it before " +
                                    "buttons can be wired.\n\nWhen compiling finishes, press Build once more.", "OK");
                        }
                    }
                }
            }

            if (report != null)
            {
                MessageType type = report.errors > 0 ? MessageType.Error
                                 : report.warnings > 0 ? MessageType.Warning : MessageType.Info;
                EditorGUILayout.HelpBox(report.Summary, type);
            }

            scroll = EditorGUILayout.BeginScrollView(scroll);
            if (report != null)
            {
                foreach (UIBuilderValidator.Message msg in report.messages)
                {
                    string prefix = msg.level == UIBuilderValidator.Level.Error ? "ERROR  "
                                  : msg.level == UIBuilderValidator.Level.Warning ? "warn   " : "       ";
                    EditorGUILayout.LabelField(prefix + msg.text, EditorStyles.wordWrappedMiniLabel);
                }
            }
            if (buildLog != null)
            {
                EditorGUILayout.Space(4f);
                EditorGUILayout.LabelField("Build log", EditorStyles.boldLabel);
                foreach (string line in buildLog)
                    EditorGUILayout.LabelField("       " + line, EditorStyles.wordWrappedMiniLabel);
            }
            EditorGUILayout.EndScrollView();
        }
    }
}
