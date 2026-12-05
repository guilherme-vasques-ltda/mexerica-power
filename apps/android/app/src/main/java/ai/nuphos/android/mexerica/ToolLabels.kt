package ai.nuphos.android.mexerica

import androidx.annotation.StringRes
import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import ai.nuphos.android.R

/** What the chat shows for a tool call: a plain label in the app's language, never `mcp__<server>__<tool>`. */
internal object ToolLabels {
    private val mcpTool = Regex("^(?:mcp__.+?__|nuphos-[\\w-]+: )(.+)$")
    private val internal = Regex("^(?:select:)?(?:mcp__nuphos-|nuphos-[\\w-]+: )")

    @StringRes
    private fun resource(tool: String): Int? = when (tool) {
        "rename_conversation" -> R.string.mx_tool_rename_conversation
        "list_recent_conversations" -> R.string.mx_tool_list_recent_conversations
        "read_conversation" -> R.string.mx_tool_read_conversation
        "update_self" -> R.string.mx_tool_update_self
        "create_bot" -> R.string.mx_tool_create_bot
        else -> null
    }

    @StringRes
    fun stepResource(title: String): Int? = if (title == "Naming this task") R.string.mx_step_naming_this_task else null

    fun tools(name: String): List<String>? {
        val parts = name.removePrefix("select:").split(",").map { mcpTool.find(it.trim())?.groupValues?.get(1) }
        return if (parts.isEmpty() || parts.any { it == null }) null else parts.filterNotNull()
    }

    fun plain(tool: String): String {
        val words = tool.replace("nuphos", "", ignoreCase = true).replace(Regex("[_-]+"), " ").trim()
        return words.replaceFirstChar { it.uppercase() }
    }

    fun isInternal(name: String): Boolean = internal.containsMatchIn(name)

    fun resources(name: String): List<Pair<Int?, String>>? = tools(name)?.map { resource(it) to plain(it) }
}

@Composable
internal fun toolLabelText(raw: String): String {
    ToolLabels.stepResource(raw)?.let { return stringResource(it) }
    val tools = ToolLabels.resources(raw) ?: return PluginsCopy.errorMessage(raw)
    val labels = mutableListOf<String>()
    for ((id, fallback) in tools) labels += if (id != null) stringResource(id) else fallback
    return labels.joinToString(", ")
}

/** The error of a call: the tool's own text, or for our own tools its label and "failed". */
@Composable
internal fun toolErrorText(toolName: String, errorText: String, label: String): String =
    if (ToolLabels.isInternal(toolName)) stringResource(R.string.mx_tool_failed, label) else errorText
