package ai.nuphos.android.mexerica

import ai.nuphos.android.ui.components.Visualize

/**
 * The chat's inline HTML viewer (`nuphos-visualize` blocks) stays off on Android: such a block
 * shows as plain code until the viewer is turned on here on purpose.
 */
internal object MexericaVisualize {
    const val ENABLED = false

    fun runs(language: String?, code: String): Boolean = ENABLED && Visualize.runs(language, code)
}
