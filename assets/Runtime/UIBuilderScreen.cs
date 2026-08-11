using UnityEngine;

namespace UIBuilder
{
    /// <summary>
    /// Marks a GameObject as a screen built from a ui-export package.
    /// The builder uses this to find and replace a previous build precisely,
    /// rather than searching by name, so renaming the object is safe.
    /// </summary>
    [DisallowMultipleComponent]
    public class UIBuilderScreen : MonoBehaviour
    {
        [Tooltip("project.id from the manifest that produced this screen")]
        public string projectId;

        [Tooltip("screens[].id from the manifest")]
        public string screenId;

        [Tooltip("formatVersion of the manifest this was built from")]
        public string formatVersion;

        [Tooltip("Asset path of the manifest, for rebuilding")]
        public string manifestPath;
    }
}
