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
        "send_attachments" -> R.string.mx_tool_send_attachments
        "transcribe_media" -> R.string.mx_tool_transcribe_media
        "translate_text" -> R.string.mx_tool_translate_text
        "method_propose" -> R.string.mx_tool_method_propose
        "read_bot_package" -> R.string.mx_tool_read_bot_package
        "render_ui" -> R.string.mx_tool_render_ui
        "linear_accounts" -> R.string.mexerica_tool_linear_accounts
        "linear_search_issues" -> R.string.mexerica_tool_linear_search_issues
        "linear_get_issue" -> R.string.mexerica_tool_linear_get_issue
        "linear_list_comments" -> R.string.mexerica_tool_linear_list_comments
        "linear_my_issues" -> R.string.mexerica_tool_linear_my_issues
        "linear_team_context" -> R.string.mexerica_tool_linear_team_context
        "linear_list_projects" -> R.string.mexerica_tool_linear_list_projects
        "linear_get_project" -> R.string.mexerica_tool_linear_get_project
        "linear_list_cycles" -> R.string.mexerica_tool_linear_list_cycles
        "linear_create_issue" -> R.string.mexerica_tool_linear_create_issue
        "linear_create_label" -> R.string.mexerica_tool_linear_create_label
        "linear_project_update" -> R.string.mexerica_tool_linear_project_update
        "linear_comment" -> R.string.mexerica_tool_linear_comment
        "linear_update_issue" -> R.string.mexerica_tool_linear_update_issue
        "linear_set_status" -> R.string.mexerica_tool_linear_set_status
        "linear_set_labels" -> R.string.mexerica_tool_linear_set_labels
        "linear_set_cycle_project" -> R.string.mexerica_tool_linear_set_cycle_project
        "linear_link_pr" -> R.string.mexerica_tool_linear_link_pr
        "linear_relate_issues" -> R.string.mexerica_tool_linear_relate_issues
        "linear_link_conversation" -> R.string.mexerica_tool_linear_link_conversation
        "todoist_projects" -> R.string.mexerica_tool_todoist_projects
        "todoist_sections" -> R.string.mexerica_tool_todoist_sections
        "todoist_tasks" -> R.string.mexerica_tool_todoist_tasks
        "todoist_task" -> R.string.mexerica_tool_todoist_task
        "todoist_completed" -> R.string.mexerica_tool_todoist_completed
        "todoist_create_task" -> R.string.mexerica_tool_todoist_create_task
        "todoist_edit_task" -> R.string.mexerica_tool_todoist_edit_task
        "todoist_complete_task" -> R.string.mexerica_tool_todoist_complete_task
        "todoist_reopen_task" -> R.string.mexerica_tool_todoist_reopen_task
        "todoist_move_task" -> R.string.mexerica_tool_todoist_move_task
        "todoist_delete_task" -> R.string.mexerica_tool_todoist_delete_task
        "confluence_confirm" -> R.string.mexerica_tool_confluence_confirm
        "googlesheets_confirm" -> R.string.mexerica_tool_googlesheets_confirm
        "treg_call" -> R.string.mexerica_tool_treg_call
        "treg_answer" -> R.string.mexerica_tool_treg_answer
        else -> null
    }

    @StringRes
    fun stepResource(title: String): Int? = if (title == "Naming this task") R.string.mx_step_naming_this_task else null

    fun parts(name: String): List<Pair<String, String?>> =
        name.removePrefix("select:").split(",").map { it.trim() to mcpTool.find(it.trim())?.groupValues?.get(1) }

    fun tools(name: String): List<String>? {
        val parts = parts(name)
        return if (parts.isEmpty() || parts.any { it.second == null }) null else parts.mapNotNull { it.second }
    }

    fun plain(tool: String): String {
        val words = tool.replace("nuphos", "", ignoreCase = true).replace(Regex("[_-]+"), " ").trim()
        return words.replaceFirstChar { it.uppercase() }
    }

    /** The calls behind [name]: each item of a `select:` list, or [name] itself. */
    fun items(name: String): List<String> =
        if (name.startsWith("select:")) name.removePrefix("select:").split(",").map { it.trim() }.filter { it.isNotEmpty() } else listOf(name)

    /**
     * The translated labels of the known tools behind [name] (`mcp__<server>__<tool>`, `<server>: <tool>` or a `select:`
     * list of them), one per item in order and without repeats; null when any item is not a tool known here.
     */
    fun knownResources(name: String): List<Int>? =
        tools(name)?.map { resource(it) ?: return null }?.distinct()

    fun isInternal(name: String): Boolean = internal.containsMatchIn(name)

    fun resources(name: String): List<Pair<Int?, String>>? =
        parts(name).takeIf { list -> list.any { it.second != null } }?.map { (raw, tool) ->
            if (tool != null) resource(tool) to plain(tool) else null to PluginsCopy.errorMessage(raw)
        }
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
    ChatSettingsContract.detailText(toolName, null, errorText, failed = true)?.let { stringResource(it) } ?: if (ToolLabels.isInternal(toolName)) stringResource(R.string.mx_tool_failed, label) else PluginsCopy.errorMessage(errorText)
