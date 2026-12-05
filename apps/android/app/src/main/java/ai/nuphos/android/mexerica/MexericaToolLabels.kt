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

    fun labelRes(toolName: String): Int {
        ChatSettingsContract.toolLabel(toolName)?.let { return it }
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
            else -> R.string.mexerica_tool_using_tool
        }
    }

    fun label(toolName: String): String = Words(labelRes(toolName))

    private val IDENTIFIER = Regex("""^[\w.-]+$""")

    /**
     * A text a call brought with it (its title, its `label`), unless it is an identifier or a vendor's name:
     * empty, holding `mcp__` or "Composio", the tool's name as a whole word, or a word joined by underscores.
     * Then null, and the chat goes on to the app's own label. Desktop's `shownToolLabel`, compared without case.
     */
    fun shown(text: String, toolName: String): String? {
        val trimmed = text.trim()
        val lower = trimmed.lowercase()
        val names = listOf(toolName, toolName.substringAfterLast("__")).map { it.trim() }.filter { it.isNotEmpty() }.distinct()
        val raw = trimmed.isEmpty() || "mcp__" in lower || "composio" in lower ||
            (IDENTIFIER.matches(trimmed) && '_' in trimmed) ||
            names.any { name -> Regex("""(?<!\w)${Regex.escape(name)}(?!\w)""", RegexOption.IGNORE_CASE).containsMatchIn(trimmed) }
        return if (raw) null else text
    }

    /**
     * A value from the call's input: its `label` follows [shown]; any other (a command, a path, a URL, a query)
     * is shown as it is, unless it holds `mcp__` or "Composio".
     */
    fun shownInput(key: String, value: String, toolName: String): String? {
        if (key == "label") return shown(value, toolName)
        val lower = value.lowercase()
        return if ("mcp__" in lower || "composio" in lower) null else value
    }
}
