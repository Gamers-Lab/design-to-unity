using UnityEditor;
using UnityEditor.UI;
using UnityEngine;

namespace UIBuilder.Editor
{
    /// <summary>
    /// Without this, a Button subclass loses Button's own inspector — the
    /// transition block, navigation visualiser and onClick list all disappear.
    /// Extending ButtonEditor keeps all of it and appends the state visuals.
    /// </summary>
    [CustomEditor(typeof(UIBuilderButton))]
    [CanEditMultipleObjects]
    public class UIBuilderButtonEditor : ButtonEditor
    {
        static readonly string[] StateFields = { "normal", "highlighted", "pressed", "selected", "disabled" };

        public override void OnInspectorGUI()
        {
            base.OnInspectorGUI();      // everything Button normally shows

            EditorGUILayout.Space(8f);
            EditorGUILayout.LabelField("UI Builder state visuals", EditorStyles.boldLabel);
            EditorGUILayout.HelpBox(
                "Swaps sprite, rect and text colours per state — the parts Unity's built-in " +
                "SpriteSwap cannot reach. A state left undefined falls back to Normal.",
                MessageType.None);

            serializedObject.Update();

            SerializedProperty image = serializedObject.FindProperty("targetImage");
            if (image != null) EditorGUILayout.PropertyField(image);

            foreach (string name in StateFields)
            {
                SerializedProperty prop = serializedObject.FindProperty(name);
                if (prop != null) EditorGUILayout.PropertyField(prop, true);
            }

            serializedObject.ApplyModifiedProperties();
        }
    }
}
