using System;
using System.IO;
using TMPro;
using UnityEditor;
using UnityEngine;
using static UIBuilder.Editor.UIBuilderManifest;

namespace UIBuilder.Editor
{
    /// <summary>
    /// Creates TextMeshPro font assets from the TTFs shipped in the package, so
    /// importing a screen does not require a manual trip through the Font Asset
    /// Creator. Atlases are Dynamic, so any character the design uses — or a
    /// translation later adds — is rasterised on demand.
    ///
    /// TMP's creation API has moved between versions. Every call here is guarded
    /// and reports what to do by hand if it fails, rather than throwing.
    /// </summary>
    public static class UIBuilderFontBaker
    {
        const int SamplingPointSize = 90;
        const int AtlasPadding = 9;
        const int AtlasSize = 1024;

        public static string AssetNameFor(FontFaceData face)
        {
            if (!string.IsNullOrEmpty(face.tmpAsset)) return face.tmpAsset;
            return Path.GetFileNameWithoutExtension(face.file) + " SDF";
        }

        /// <summary>Where a font asset for this face lives, next to the package's fonts.</summary>
        public static string AssetPathFor(string packageRoot, FontFaceData face)
        {
            return packageRoot + "/fonts/" + AssetNameFor(face) + ".asset";
        }

        public static TMP_FontAsset FindFontAsset(string packageRoot, FontFaceData face)
        {
            string path = AssetPathFor(packageRoot, face);
            var asset = AssetDatabase.LoadAssetAtPath<TMP_FontAsset>(path);
            if (asset != null) return asset;

            // fall back to anything in the project with the expected name
            string name = AssetNameFor(face);
            string[] guids = AssetDatabase.FindAssets("\"" + name + "\" t:TMP_FontAsset");
            foreach (string guid in guids)
            {
                string p = AssetDatabase.GUIDToAssetPath(guid);
                if (Path.GetFileNameWithoutExtension(p) != name) continue;
                var found = AssetDatabase.LoadAssetAtPath<TMP_FontAsset>(p);
                if (found != null) return found;
            }
            return null;
        }

        /// <summary>Creates the asset if missing. Returns it, or null with a reason.</summary>
        public static TMP_FontAsset EnsureFontAsset(string packageRoot, FontFaceData face, out string message)
        {
            message = null;
            TMP_FontAsset existing = FindFontAsset(packageRoot, face);
            if (existing != null) return existing;

            string ttfPath = packageRoot + "/" + face.file;
            var sourceFont = AssetDatabase.LoadAssetAtPath<Font>(ttfPath);
            if (sourceFont == null)
            {
                message = "Could not load font file at " + ttfPath +
                          " — check it imported as a Font, then create \"" + AssetNameFor(face) +
                          "\" with Window > TextMeshPro > Font Asset Creator.";
                return null;
            }

            TMP_FontAsset created = null;
            try
            {
                created = TMP_FontAsset.CreateFontAsset(
                    sourceFont, SamplingPointSize, AtlasPadding, GlyphRenderMode.SDFAA,
                    AtlasSize, AtlasSize, AtlasPopulationMode.Dynamic);
            }
            catch (Exception e)
            {
                message = "TextMeshPro refused to create a font asset for " + face.family + " " + face.weight +
                          " (" + e.Message + "). Create \"" + AssetNameFor(face) +
                          "\" by hand with Window > TextMeshPro > Font Asset Creator.";
                return null;
            }

            if (created == null)
            {
                message = "TextMeshPro returned no font asset for " + face.family + " " + face.weight +
                          ". Create \"" + AssetNameFor(face) + "\" with the Font Asset Creator.";
                return null;
            }

            string assetPath = AssetPathFor(packageRoot, face);
            string dir = Path.GetDirectoryName(assetPath);
            if (!Directory.Exists(ToFullPath(dir))) Directory.CreateDirectory(ToFullPath(dir));

            created.name = AssetNameFor(face);
            AssetDatabase.CreateAsset(created, assetPath);

            // Atlas texture and material must become sub-assets or they are lost on reload.
            try
            {
                if (created.atlasTextures != null && created.atlasTextures.Length > 0 && created.atlasTextures[0] != null)
                {
                    created.atlasTextures[0].name = created.name + " Atlas";
                    AssetDatabase.AddObjectToAsset(created.atlasTextures[0], created);
                }
                if (created.material != null)
                {
                    created.material.name = created.name + " Material";
                    AssetDatabase.AddObjectToAsset(created.material, created);
                }
            }
            catch (Exception e)
            {
                message = "Font asset created but its atlas could not be attached (" + e.Message +
                          "). It may not survive a reload; consider rebuilding it in the Font Asset Creator.";
            }

            EditorUtility.SetDirty(created);
            AssetDatabase.SaveAssets();
            return created;
        }
    }
}
