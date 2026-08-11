using System;
using System.Collections.Generic;
using System.IO;
using UnityEngine;

namespace UIBuilder.Editor
{
    /// <summary>
    /// ui-export v1 manifest, shaped for Unity's JsonUtility.
    ///
    /// Two things about JsonUtility drive this file:
    ///   1. It cannot represent a JSON null, which is why the format forbids
    ///      nulls outright — no pre-processing of the file is needed.
    ///   2. It instantiates nested [Serializable] classes even when the JSON
    ///      omits them, so a non-null object does NOT mean "present". Every
    ///      optional block therefore has an explicit Has* check below that
    ///      tests a field the format guarantees when the block is really there.
    ///
    /// Class names all carry a Data suffix because Screen, Sprite, Navigation,
    /// Rect and Font are all taken by UnityEngine.
    /// </summary>
    public static class UIBuilderManifest
    {
        public const int SupportedMajor = 1;
        public const int SupportedMinor = 1;

        // ------------------------------------------------------------ loading

        public class LoadResult
        {
            public ManifestData manifest;
            public string assetPath;      // relative to the project folder
            public string packageRoot;    // directory containing manifest.json
            public string error;
            public string warning;
            public bool Ok { get { return manifest != null && string.IsNullOrEmpty(error); } }
        }

        public static LoadResult Load(string assetPath)
        {
            var result = new LoadResult { assetPath = assetPath };
            string full = ToFullPath(assetPath);

            if (!File.Exists(full))
            {
                result.error = "File not found: " + assetPath;
                return result;
            }

            ManifestData m;
            try
            {
                m = JsonUtility.FromJson<ManifestData>(File.ReadAllText(full));
            }
            catch (Exception e)
            {
                result.error = "Could not parse manifest: " + e.Message;
                return result;
            }

            if (m == null || m.format != "ui-export")
            {
                result.error = "Not a ui-export manifest (missing \"format\": \"ui-export\").";
                return result;
            }

            int major, minor;
            if (!ParseVersion(m.formatVersion, out major, out minor))
            {
                result.error = "Unreadable formatVersion \"" + m.formatVersion + "\".";
                return result;
            }

            // Tool and package version independently, so the handshake is explicit.
            if (major != SupportedMajor)
            {
                result.error = string.Format(
                    "This package is ui-export {0}, and this tool implements {1}.x. " +
                    "{2} Building would produce something subtly wrong, so it is refused.",
                    m.formatVersion, SupportedMajor,
                    major > SupportedMajor ? "Update the UI Builder tool." : "Re-export the package with a current exporter.");
                return result;
            }
            if (minor > SupportedMinor)
            {
                result.warning = string.Format(
                    "Package is ui-export {0}; this tool knows {1}.{2}. Fields added after {1}.{2} will be ignored.",
                    m.formatVersion, SupportedMajor, SupportedMinor);
            }

            result.manifest = m;
            result.packageRoot = Path.GetDirectoryName(assetPath).Replace('\\', '/');
            return result;
        }

        public static bool ParseVersion(string version, out int major, out int minor)
        {
            major = minor = -1;
            if (string.IsNullOrEmpty(version)) return false;
            string[] parts = version.Split('.');
            if (parts.Length < 2) return false;
            return int.TryParse(parts[0], out major) && int.TryParse(parts[1], out minor);
        }

        /// <summary>Every manifest.json under Assets/ that declares itself a ui-export package.</summary>
        public static List<string> Discover()
        {
            var found = new List<string>();
            string root = Application.dataPath;
            string[] files;
            try { files = Directory.GetFiles(root, "manifest.json", SearchOption.AllDirectories); }
            catch (Exception) { return found; }

            foreach (string file in files)
            {
                try
                {
                    // cheap sniff before parsing megabytes of layers
                    string head = ReadHead(file, 512);
                    if (head.IndexOf("\"ui-export\"", StringComparison.Ordinal) < 0) continue;
                }
                catch (Exception) { continue; }

                string rel = "Assets" + file.Substring(root.Length).Replace('\\', '/');
                found.Add(rel);
            }
            found.Sort(StringComparer.Ordinal);
            return found;
        }

        static string ReadHead(string path, int count)
        {
            using (var stream = new FileStream(path, FileMode.Open, FileAccess.Read))
            using (var reader = new StreamReader(stream))
            {
                var buffer = new char[count];
                int read = reader.Read(buffer, 0, count);
                return new string(buffer, 0, Math.Max(0, read));
            }
        }

        public static string ToFullPath(string assetPath)
        {
            if (assetPath.StartsWith("Assets/", StringComparison.Ordinal))
                return Application.dataPath + assetPath.Substring("Assets".Length);
            return assetPath;
        }

        /// <summary>Package-relative path (as stored in the manifest) to an asset path.</summary>
        public static string AssetPathFor(string packageRoot, string relative)
        {
            return packageRoot + "/" + relative;
        }

        // -------------------------------------------------- presence checks
        // JsonUtility hands back non-null nested objects even when the JSON
        // omitted them, so "!= null" proves nothing. These test a field that
        // the format guarantees is present and non-default when the block is.

        public static bool HasSprite(LayerData l) { return l != null && l.sprite != null && !string.IsNullOrEmpty(l.sprite.file); }
        public static bool HasSprite(SpriteData s) { return s != null && !string.IsNullOrEmpty(s.file); }
        public static bool HasInteraction(LayerData l) { return l != null && l.interaction != null && !string.IsNullOrEmpty(l.interaction.transition); }
        public static bool HasGroup(LayerData l) { return l != null && !string.IsNullOrEmpty(l.group); }
        public static bool HasUnityRect(UnityRectData u) { return u != null && u.anchorMin != null && u.anchorMin.Length >= 2 && u.sizeDelta != null && u.sizeDelta.Length >= 2; }
        public static bool HasBorder(BorderData b) { return b != null && (b.left > 0f || b.right > 0f || b.top > 0f || b.bottom > 0f); }

        public static bool HasNavigation(LayerData l)
        {
            if (l == null || l.navigation == null) return false;
            NavigationData n = l.navigation;
            return !string.IsNullOrEmpty(n.up) || !string.IsNullOrEmpty(n.down)
                || !string.IsNullOrEmpty(n.left) || !string.IsNullOrEmpty(n.right);
        }

        public static bool HasStates(InteractionData i)
        {
            if (i == null || i.states == null) return false;
            StatesData s = i.states;
            return HasSprite(s.highlighted) || HasSprite(s.pressed) || HasSprite(s.selected) || HasSprite(s.disabled);
        }

        public static ScreenData FindScreen(ManifestData m, string screenId)
        {
            if (m == null || m.screens == null) return null;
            foreach (ScreenData s in m.screens) if (s.id == screenId) return s;
            return null;
        }

        // ------------------------------------------------------------- schema

        [Serializable]
        public class ManifestData
        {
            public string format;
            public string formatVersion;
            public ProjectData project;
            public SizeData designResolution;
            public string origin;
            public float spriteScale;
            public string colorSpace;
            public UnitySetupData unitySetup;
            public FontFaceData[] fonts;
            public PaletteData[] palette;
            public ScreenData[] screens;
        }

        [Serializable] public class ProjectData { public string id; public string name; public string source; }
        [Serializable] public class SizeData { public int width; public int height; }
        [Serializable] public class PaletteData { public string id; public string value; }

        [Serializable]
        public class UnitySetupData
        {
            public CanvasSetupData canvas;
            public CanvasScalerData canvasScaler;
            public SpriteImportData spriteImport;
            public string note;
        }

        [Serializable] public class CanvasSetupData { public string renderMode; }

        [Serializable]
        public class CanvasScalerData
        {
            public string uiScaleMode;
            public float[] referenceResolution;
            public string screenMatchMode;
            public float matchWidthOrHeight;
        }

        [Serializable]
        public class SpriteImportData
        {
            public float pixelsPerUnit;
            public string meshType;
            public bool generateMipMaps;
            public string filterMode;
            public string compression;
            public int maxTextureSize;
            public bool alphaIsTransparency;
        }

        [Serializable]
        public class FontFaceData
        {
            public string family;
            public int weight;
            public string style;
            public string file;
            public string tmpAsset;
            public string license;
            public string usage;
        }

        [Serializable]
        public class ScreenData
        {
            public string id;
            public string name;
            public string spriteDir;
            public string description;
            public VerificationData verification;
            public LayerData[] layers;
        }

        [Serializable]
        public class VerificationData
        {
            public string method;
            public int structuralPixels;
            public int antialiasPixels;
            public int totalPixels;
        }

        [Serializable]
        public class LayerData
        {
            public string id;
            public string type;
            public string group;
            public bool interactable;
            public string action;
            public string variant;
            public RectData rect;
            public AnchorHintData anchorHint;
            public UnityRectData unity;
            public SpriteData sprite;
            public InteractionData interaction;
            public NavigationData navigation;
            public TextRunData[] texts;
            public string note;
        }

        [Serializable] public class RectData { public float x, y, width, height; }
        [Serializable] public class OffsetData { public float x, y; }
        [Serializable] public class AnchorHintData { public string horizontal; public string vertical; }
        [Serializable] public class BorderData { public float left, right, top, bottom; }

        [Serializable]
        public class UnityRectData
        {
            public float[] anchorMin, anchorMax, pivot, anchoredPosition, sizeDelta;
        }

        [Serializable]
        public class SpriteData
        {
            public string file;
            public RectData rect;
            public float[] pixelSize;
            public float scale;
            public float padding;
            public BorderData nineSlice;
            public BorderData nineSliceSpritePx;
            public string sharedKey;
            // Only populated on state sprites (ui-export 1.1): text runs whose
            // colour differs in that state. Harmless elsewhere.
            public StateTextData[] texts;
        }

        [Serializable] public class StateTextData { public string key; public string color; }

        [Serializable]
        public class InteractionData
        {
            public string transition;
            public TintData tint;
            public StatesData states;
        }

        [Serializable]
        public class TintData
        {
            public string normal, highlighted, pressed, selected, disabled;
            public float colorMultiplier;
            public float fadeDuration;
        }

        [Serializable]
        public class StatesData
        {
            public SpriteData highlighted, pressed, selected, disabled;
        }

        [Serializable] public class NavigationData { public string up, down, left, right; }

        [Serializable]
        public class TextRunData
        {
            public string key;
            public string content;
            public bool baked;
            public RectData rect;
            public float baselineY;
            public OffsetData offsetInParent;
            public FontData font;
            public string color;
            public string align;
            public UnityRectData unity;
        }

        [Serializable]
        public class FontData
        {
            public string family;
            public float size;
            public int weight;
            public string style;
            public float letterSpacing;
            public float lineHeight;
        }
    }
}
