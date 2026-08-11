using System;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using TMPro;
using UnityEditor;
using UnityEngine;
using static UIBuilder.Editor.UIBuilderManifest;

namespace UIBuilder.Editor
{
    /// <summary>
    /// Everything that can go wrong is reported before anything touches the
    /// scene. The panel shows this; nothing is written until it is read.
    /// </summary>
    public static class UIBuilderValidator
    {
        public enum Level { Info, Warning, Error }

        public class Message
        {
            public Level level;
            public string text;
            public Message(Level level, string text) { this.level = level; this.text = text; }
        }

        public class Report
        {
            public List<Message> messages = new List<Message>();
            public int errors, warnings;

            public void Add(Level level, string text)
            {
                messages.Add(new Message(level, text));
                if (level == Level.Error) errors++;
                else if (level == Level.Warning) warnings++;
            }

            public bool CanBuild { get { return errors == 0; } }

            public string Summary
            {
                get
                {
                    if (errors > 0) return errors + " error(s), " + warnings + " warning(s) — cannot build";
                    if (warnings > 0) return "ready, with " + warnings + " warning(s)";
                    return "ready";
                }
            }
        }

        public static Report Validate(LoadResult load, ScreenData screen)
        {
            var report = new Report();
            ManifestData m = load.manifest;

            if (!string.IsNullOrEmpty(load.warning)) report.Add(Level.Warning, load.warning);

            if (screen == null || screen.layers == null || screen.layers.Length == 0)
            {
                report.Add(Level.Error, "Screen has no layers.");
                return report;
            }

            // --- sprites ------------------------------------------------------
            int sprites = 0, missing = 0;
            foreach (LayerData layer in screen.layers)
            {
                foreach (SpriteData sp in SpritesOf(layer))
                {
                    sprites++;
                    string path = AssetPathFor(load.packageRoot, sp.file);
                    if (!File.Exists(ToFullPath(path)))
                    {
                        report.Add(Level.Error, "Missing sprite for \"" + layer.id + "\": " + sp.file);
                        missing++;
                    }
                }
            }
            if (missing == 0 && sprites > 0) report.Add(Level.Info, sprites + " sprite(s) found.");

            // --- fonts --------------------------------------------------------
            var declared = new Dictionary<string, FontFaceData>();
            if (m.fonts != null)
            {
                foreach (FontFaceData f in m.fonts)
                {
                    declared[FontKey(f.family, f.weight)] = f;
                    string path = AssetPathFor(load.packageRoot, f.file);
                    if (!File.Exists(ToFullPath(path)))
                        report.Add(Level.Error, "Missing font file: " + f.file);
                }
            }

            var neededFonts = new HashSet<string>();
            foreach (LayerData layer in screen.layers)
            {
                if (layer.texts == null) continue;
                foreach (TextRunData t in layer.texts)
                {
                    if (t.baked || t.font == null) continue;
                    neededFonts.Add(FontKey(t.font.family, t.font.weight));
                }
            }

            int needBaking = 0;
            foreach (string key in neededFonts)
            {
                if (!declared.ContainsKey(key))
                {
                    report.Add(Level.Error, "Text uses font \"" + key + "\" which the manifest does not declare.");
                    continue;
                }
                FontFaceData face = declared[key];
                if (UIBuilderFontBaker.FindFontAsset(load.packageRoot, face) == null) needBaking++;
            }
            if (needBaking > 0)
                report.Add(Level.Warning, needBaking + " TextMeshPro font asset(s) not found — enable \"Bake missing font assets\" or create them yourself.");

            // --- layer ids and navigation ------------------------------------
            var ids = new HashSet<string>();
            foreach (LayerData layer in screen.layers)
            {
                if (!ids.Add(layer.id))
                    report.Add(Level.Error, "Duplicate layer id \"" + layer.id + "\".");
            }
            foreach (LayerData layer in screen.layers)
            {
                if (!HasNavigation(layer)) continue;
                foreach (string target in new[] { layer.navigation.up, layer.navigation.down, layer.navigation.left, layer.navigation.right })
                {
                    if (!string.IsNullOrEmpty(target) && !ids.Contains(target))
                        report.Add(Level.Error, "\"" + layer.id + "\" navigates to \"" + target + "\", which is not a layer in this screen.");
                }
            }

            // --- actions ------------------------------------------------------
            Type actionsType = FindActionsType(screen);
            var missingActions = new List<string>();
            int buttons = 0;
            foreach (LayerData layer in screen.layers)
            {
                if (!layer.interactable) continue;
                buttons++;
                if (string.IsNullOrEmpty(layer.action))
                {
                    report.Add(Level.Error, "\"" + layer.id + "\" is interactable but has no action.");
                    continue;
                }
                if (actionsType == null) continue;
                if (actionsType.GetMethod(layer.action, BindingFlags.Public | BindingFlags.Instance, null, Type.EmptyTypes, null) == null)
                    missingActions.Add(layer.action);
            }

            if (actionsType == null)
                report.Add(Level.Warning, ActionsClassName(screen) + " does not exist yet — buttons will be created unwired. Enable \"Generate actions stub\".");
            else if (missingActions.Count > 0)
                report.Add(Level.Warning, ActionsClassName(screen) + " has no method for: " + string.Join(", ", missingActions.ToArray()));

            report.Add(Level.Info, screen.layers.Length + " layer(s), " + buttons + " interactable.");
            return report;
        }

        // ---------------------------------------------------------------- utils

        public static List<SpriteData> SpritesOf(LayerData layer)
        {
            var list = new List<SpriteData>();
            if (HasSprite(layer)) list.Add(layer.sprite);
            if (HasInteraction(layer) && HasStates(layer.interaction))
            {
                StatesData s = layer.interaction.states;
                if (HasSprite(s.highlighted)) list.Add(s.highlighted);
                if (HasSprite(s.pressed)) list.Add(s.pressed);
                if (HasSprite(s.selected)) list.Add(s.selected);
                if (HasSprite(s.disabled)) list.Add(s.disabled);
            }
            return list;
        }

        public static string FontKey(string family, int weight) { return family + " " + weight; }

        /// <summary>main_menu -> MainMenuActions</summary>
        public static string ActionsClassName(ScreenData screen)
        {
            string[] parts = screen.id.Split('_');
            string name = "";
            foreach (string p in parts)
            {
                if (p.Length == 0) continue;
                name += char.ToUpperInvariant(p[0]) + p.Substring(1);
            }
            return name + "Actions";
        }

        public static Type FindActionsType(ScreenData screen)
        {
            string name = ActionsClassName(screen);
            foreach (Assembly asm in AppDomain.CurrentDomain.GetAssemblies())
            {
                Type t;
                try { t = asm.GetType(name); }
                catch (Exception) { continue; }
                if (t != null) return t;
            }
            return null;
        }
    }
}
