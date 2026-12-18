package ai.nuphos.android.mexerica

import ai.nuphos.android.R
import ai.nuphos.android.model.Words

/**
 * What the chat calls a tool when its call carries no description of its own, in the app's language:
 * never the raw tool name nor the `mcp__` prefix a runtime gives it. The same rule as Desktop's
 * `mexerica/tool-labels.ts`.
 */
object MexericaToolLabels {
    private val READ = setOf("read", "read_file", "view", "notebookread")
    private val EDIT = setOf("edit", "multiedit", "write", "write_file", "str_replace_editor", "apply_patch", "notebookedit")
    private val RUN = setOf("bash", "shell", "local_exec", "exec", "run_command", "bashoutput", "killshell")
    private val FIND = setOf("grep", "glob", "ls", "find", "list_files", "search_files")
    private val FETCH = setOf("webfetch", "web_fetch", "fetch")
    private val SEARCH = setOf("websearch", "web_search")
    private val SUBTASK = setOf("task", "agent")
    private val TODOS = setOf("todowrite", "todos")

    /** One label per call behind [toolName] (each item of a `select:` list), in order and without repeats. */
    fun labelsRes(toolName: String): List<Int> = ToolLabels.items(toolName).ifEmpty { listOf(toolName) }.map(::labelRes).distinct()

    fun labelRes(toolName: String): Int {
        ChatSettingsContract.toolLabel(toolName)?.let { return it }
        ToolLabels.knownResources(toolName)?.singleOrNull()?.let { return it }
        val lower = toolName.lowercase()
        return when {
            lower.startsWith("mcp__") ->
                if ("composio" in lower) R.string.mexerica_tool_using_plugins else R.string.mexerica_tool_using_connected_app
            lower in READ -> R.string.mexerica_tool_reading_file
            lower in EDIT -> R.string.mexerica_tool_editing_file
            lower in RUN -> R.string.mexerica_tool_running_command
            lower in FIND -> R.string.mexerica_tool_searching_files
            lower in FETCH -> R.string.mexerica_tool_opening_page
            lower in SEARCH -> R.string.mexerica_tool_searching_web
            lower in SUBTASK -> R.string.mexerica_tool_running_subtask
            lower in TODOS -> R.string.mexerica_tool_updating_todos
            lower == "render_ui" -> R.string.mexerica_tool_showing_visual_block
            else -> R.string.mexerica_tool_using_tool
        }
    }

    fun label(toolName: String): String = labelsRes(toolName).joinToString(", ") { Words(it) }

    private val IDENTIFIER = Regex("""^[\w.-]+$""")
    private val VENDORS = listOf("mcp__", "composio", "nuphos")
    /** The input fields a call names itself with; the others (a command, a path, a URL, a query) are values. */
    private val NAMING = setOf("label", "title", "description", "name")

    private fun vendor(text: String): Boolean = text.lowercase().let { lower -> VENDORS.any { it in lower } }

    /**
     * A name a call brought with it (its title, or an input field in [NAMING]), unless it is an identifier or a vendor's
     * name: empty, holding `mcp__`, "Composio" or "Nuphos", the tool's name as a whole word, or a word joined by
     * underscores. Then null, and the chat goes on to the app's own label. Desktop's `shownToolLabel`, compared without case.
     */
    fun shown(text: String, toolName: String): String? {
        val trimmed = text.trim()
        val names = listOf(toolName, toolName.substringAfterLast("__")).map { it.trim() }.filter { it.isNotEmpty() }.distinct()
        val raw = trimmed.isEmpty() || vendor(trimmed) ||
            (IDENTIFIER.matches(trimmed) && '_' in trimmed) ||
            names.any { name -> Regex("""(?<!\w)${Regex.escape(name)}(?!\w)""", RegexOption.IGNORE_CASE).containsMatchIn(trimmed) }
        return if (raw) null else text
    }

    /** A value a call brought (a command, a path, a URL, a query): shown as it is, unless it holds a vendor's name. */
    fun shownValue(value: String): String? = value.takeUnless(::vendor)

    /** An input field: a naming one follows [shown]; a value follows [shownValue]. */
    fun shownInput(key: String, value: String, toolName: String): String? =
        if (key in NAMING) shown(value, toolName) else shownValue(value)
}
