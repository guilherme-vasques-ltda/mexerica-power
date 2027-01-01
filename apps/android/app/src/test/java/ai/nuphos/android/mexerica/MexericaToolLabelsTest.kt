package ai.nuphos.android.mexerica

import ai.nuphos.android.R
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.ChatPart
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class MexericaToolLabelsTest {
    private fun tool(name: String, title: String? = null, input: JsonValue? = null) =
        ChatPart.Tool("c1", name, isDynamic = true, state = ChatPart.Tool.State.InputAvailable, input = input, title = title)

    @Test fun everyNameHasItsLabel() {
        val cases = mapOf(
            R.string.mexerica_chat_settings_tool_read to listOf("mexerica_settings_read", "mcp__mexerica__mexerica_settings_read", "MEXERICA_SETTINGS_READ"),
            R.string.mexerica_chat_settings_tool_propose to listOf("mexerica_settings_propose", "mcp__settings__mexerica_settings_propose"),
            R.string.mexerica_tool_using_plugins to listOf("mcp__composio__github_create_issue", "MCP__Composio__x"),
            R.string.mexerica_tool_using_connected_app to listOf("mcp__linear__create_issue", "MCP__x__y"),
            R.string.mexerica_tool_reading_file to listOf("read", "Read", "read_file", "view", "NotebookRead"),
            R.string.mexerica_tool_editing_file to listOf("edit", "MultiEdit", "write", "write_file", "str_replace_editor", "apply_patch", "NotebookEdit"),
            R.string.mexerica_tool_running_command to listOf("bash", "Bash", "shell", "local_exec", "exec", "run_command", "BashOutput", "KillShell"),
            R.string.mexerica_tool_searching_files to listOf("grep", "Glob", "ls", "find", "list_files", "search_files"),
            R.string.mexerica_tool_opening_page to listOf("WebFetch", "web_fetch", "fetch"),
            R.string.mexerica_tool_searching_web to listOf("WebSearch", "web_search"),
            R.string.mexerica_tool_running_subtask to listOf("Task", "agent"),
            R.string.mexerica_tool_updating_todos to listOf("TodoWrite", "todos"),
            R.string.mexerica_tool_using_tool to listOf("tool", "something_new", "mcp_one_underscore", ""),
        )
        for ((label, names) in cases) for (name in names) assertEquals(name, label, MexericaToolLabels.labelRes(name))
    }

    @Test fun theChatNeverShowsARawName() {
        assertEquals("Using a connected app", tool("mcp__linear__create_issue").displayLabel)
        assertEquals("Using a connected app", tool("mcp__linear__create_issue", title = "mcp__linear__create_issue").displayLabel)
        assertEquals("Using Mexerica Plugins", tool("mcp__composio__x", title = "mcp__composio__x").displayLabel)
        assertEquals("Using a tool", tool("some_tool", title = "some_tool").displayLabel)
        assertEquals("Running a command", tool("Bash").displayLabel)
        assertEquals("Reading settings", tool("mcp__mexerica__mexerica_settings_read", title = "Read settings").displayLabel)
        assertEquals("Proposing a settings change", tool("mexerica_settings_propose", input = JsonValue.obj("label" to JsonValue.Str("x"))).displayLabel)
    }

    @Test fun aCallsOwnDescriptionStays() {
        assertEquals("Create the issue", tool("mcp__linear__create_issue", title = "Create the issue").displayLabel)
        assertEquals("ls -la", tool("Bash", input = JsonValue.obj("command" to JsonValue.Str("ls -la"))).displayLabel)
        assertEquals("/a.txt", tool("Read", input = JsonValue.obj("file_path" to JsonValue.Str("/a.txt"))).displayLabel)
    }

    // Desktop's shownToolLabel: a vendor's name or an identifier the call brought never passes before the app's label.
    @Test fun aTitleOrLabelThatIsAnIdentifierFallsToTheAppsLabel() {
        assertEquals("Using Mexerica Plugins", tool("mcp__composio__x", title = "Using Composio").displayLabel)
        assertEquals("Using Mexerica Plugins", tool("mcp__composio__x", title = "using COMPOSIO tools").displayLabel)
        assertEquals("Using a connected app", tool("mcp__linear__create_issue", input = JsonValue.obj("label" to JsonValue.Str("MCP__linear__create_issue"))).displayLabel)
        assertEquals("Using a connected app", tool("mcp__linear__create_issue", title = "create_issue").displayLabel)
        assertEquals("Using a connected app", tool("mcp__linear__create_issue", title = "Calling Create_Issue now").displayLabel)
        assertEquals("Using a tool", tool("some_tool", title = "SOME_TOOL").displayLabel)
        assertEquals("Using a tool", tool("Deploy", title = "run deploy").displayLabel)
        assertEquals("Using a tool", tool("Deploy", title = "   ").displayLabel)
        assertEquals("Deployment notes", tool("Deploy", title = "Deployment notes").displayLabel)
        assertEquals(null, MexericaToolLabels.shown("Using Composio", "anything"))
        assertEquals("Open the page", MexericaToolLabels.shown("Open the page", "web_fetch"))
    }

    // The whole-word rule is for a title or label only: a command, path, URL or query keeps what it says.
    @Test fun anInputValueKeepsItsWordsButNeverAVendor() {
        assertEquals("bash x.sh", tool("Bash", input = JsonValue.obj("command" to JsonValue.Str("bash x.sh"))).displayLabel)
        assertEquals("/src/read_me.txt", tool("Read", input = JsonValue.obj("file_path" to JsonValue.Str("/src/read_me.txt"))).displayLabel)
        assertEquals("https://fetch.example/x", tool("WebFetch", input = JsonValue.obj("url" to JsonValue.Str("https://fetch.example/x"))).displayLabel)
        assertEquals("some_pattern", tool("Grep", input = JsonValue.obj("pattern" to JsonValue.Str("some_pattern"))).displayLabel)
        assertEquals("Using a tool", tool("Deploy", input = JsonValue.obj("label" to JsonValue.Str("deploy"))).displayLabel)
        assertEquals("Using a connected app", tool("mcp__linear__x", input = JsonValue.obj("query" to JsonValue.Str("mcp__linear__x"))).displayLabel)
        assertEquals("Using Mexerica Plugins", tool("mcp__composio__x", input = JsonValue.obj("description" to JsonValue.Str("Call Composio"))).displayLabel)
    }

    // Round 2, item 3: every naming field follows the whole rule; Nuphos is a vendor's name too.
    @Test fun everyNamingFieldFollowsTheWholeRule() {
        for (key in listOf("label", "title", "description", "name")) {
            assertEquals(key, "Using a tool", tool("Deploy", input = JsonValue.obj(key to JsonValue.Str("run deploy"))).displayLabel)
            assertEquals(key, "Using a tool", tool("Deploy", input = JsonValue.obj(key to JsonValue.Str("deploy_now"))).displayLabel)
            assertEquals(key, "Ship it", tool("Deploy", input = JsonValue.obj(key to JsonValue.Str("Ship it"))).displayLabel)
        }
        assertEquals("Using a tool", tool("Deploy", title = "Nuphos deploy helper").displayLabel)
        assertEquals("Using a tool", tool("Deploy", input = JsonValue.obj("title" to JsonValue.Str("via NUPHOS"))).displayLabel)
        assertEquals("Running a command", tool("Bash", input = JsonValue.obj("command" to JsonValue.Str("nuphos login"))).displayLabel)
        assertEquals("bash deploy_now.sh", tool("Bash", input = JsonValue.obj("command" to JsonValue.Str("bash deploy_now.sh"))).displayLabel)
        assertNull(MexericaToolLabels.shownInput("url", "https://nuphos.example", "WebFetch"))
        assertEquals("https://example.com", MexericaToolLabels.shownInput("url", "https://example.com", "WebFetch"))
    }

    // One label per tool: a tool ToolLabels knows keeps its translated label; any other follows this rule.
    @Test fun aKnownToolKeepsItsOwnLabel() {
        assertEquals(R.string.mx_tool_rename_conversation, MexericaToolLabels.labelRes("mcp__nuphos-tools__rename_conversation"))
        assertEquals("Rename conversation", tool("mcp__nuphos-tools__rename_conversation").displayLabel)
        assertEquals("Rename conversation", tool("mcp__nuphos-tools__rename_conversation", title = "nuphos-tools: rename_conversation").displayLabel)
        assertEquals(R.string.mexerica_tool_list_credentials, MexericaToolLabels.labelRes("mcp__nuphos-credentials__list_credentials"))
        assertEquals(R.string.mexerica_tool_using_connected_app, MexericaToolLabels.labelRes("mcp__linear__create_issue"))
    }

    // Round 3, item 3: the command line under a tool's label passes the same brand filter.
    @Test fun theCommandLineHidesAVendorName() {
        assertEquals("bash x.sh", MexericaToolLabels.shownValue("bash x.sh"))
        for (raw in listOf("nuphos login", "call mcp__x__y", "Composio run", "NUPHOS_TOKEN=1 x")) assertNull(raw, MexericaToolLabels.shownValue(raw))
    }

    // Round 3, item 4: `server: tool` and `select:` lists name every call, one label per item, never twice.
    @Test fun everyFormNamesItsTools() {
        for (name in listOf("mexerica: mexerica_settings_read", "nuphos-settings: mexerica_settings_read", "select:mcp__mexerica__mexerica_settings_read"))
            assertEquals(name, R.string.mexerica_chat_settings_tool_read, MexericaToolLabels.labelRes(name))
        assertEquals(R.string.mexerica_chat_settings_tool_propose, MexericaToolLabels.labelRes("mexerica-settings: mexerica_settings_propose"))
        assertEquals(listOf(R.string.mx_tool_rename_conversation, R.string.mx_tool_read_conversation),
            ToolLabels.knownResources("select:mcp__nuphos-tools__rename_conversation,mcp__nuphos-tools__read_conversation,mcp__nuphos-tools__rename_conversation"))
        assertNull(ToolLabels.knownResources("select:mcp__nuphos-tools__rename_conversation,mcp__linear__create_issue"))
        assertEquals(listOf(R.string.mx_tool_rename_conversation, R.string.mexerica_chat_settings_tool_read, R.string.mexerica_tool_reading_file),
            MexericaToolLabels.labelsRes("select:mcp__nuphos-tools__rename_conversation,mcp__mexerica__mexerica_settings_read,Read,mcp__nuphos-tools__rename_conversation"))
        assertEquals("Rename conversation, Reading a file", tool("select:mcp__nuphos-tools__rename_conversation,Read,read").displayLabel)
        // Round 4, item 3: a list that ends in a settings tool names every item, not only the last one.
        assertNull(ChatSettingsContract.toolLabel("select:mcp__nuphos-tools__rename_conversation,mcp__mexerica__mexerica_settings_read"))
        assertEquals("Rename conversation, Reading settings",
            tool("select:mcp__nuphos-tools__rename_conversation,mcp__mexerica__mexerica_settings_read").displayLabel)
    }

    @Test fun nativeLinearToolsHaveLabels() {
        val cases = mapOf(
            "linear_accounts" to R.string.mexerica_tool_linear_accounts,
            "linear_search_issues" to R.string.mexerica_tool_linear_search_issues,
            "linear_get_issue" to R.string.mexerica_tool_linear_get_issue,
            "linear_list_comments" to R.string.mexerica_tool_linear_list_comments,
            "linear_my_issues" to R.string.mexerica_tool_linear_my_issues,
            "linear_team_context" to R.string.mexerica_tool_linear_team_context,
            "linear_list_projects" to R.string.mexerica_tool_linear_list_projects,
            "linear_get_project" to R.string.mexerica_tool_linear_get_project,
            "linear_list_cycles" to R.string.mexerica_tool_linear_list_cycles,
            "linear_create_issue" to R.string.mexerica_tool_linear_create_issue,
            "linear_create_label" to R.string.mexerica_tool_linear_create_label,
            "linear_project_update" to R.string.mexerica_tool_linear_project_update,
            "linear_comment" to R.string.mexerica_tool_linear_comment,
            "linear_update_issue" to R.string.mexerica_tool_linear_update_issue,
            "linear_set_status" to R.string.mexerica_tool_linear_set_status,
            "linear_set_labels" to R.string.mexerica_tool_linear_set_labels,
            "linear_set_cycle_project" to R.string.mexerica_tool_linear_set_cycle_project,
            "linear_link_pr" to R.string.mexerica_tool_linear_link_pr,
            "linear_relate_issues" to R.string.mexerica_tool_linear_relate_issues,
            "linear_link_conversation" to R.string.mexerica_tool_linear_link_conversation,
            "todoist_projects" to R.string.mexerica_tool_todoist_projects,
            "todoist_sections" to R.string.mexerica_tool_todoist_sections,
            "todoist_tasks" to R.string.mexerica_tool_todoist_tasks,
            "todoist_task" to R.string.mexerica_tool_todoist_task,
            "todoist_completed" to R.string.mexerica_tool_todoist_completed,
            "todoist_create_task" to R.string.mexerica_tool_todoist_create_task,
            "todoist_edit_task" to R.string.mexerica_tool_todoist_edit_task,
            "todoist_complete_task" to R.string.mexerica_tool_todoist_complete_task,
            "todoist_reopen_task" to R.string.mexerica_tool_todoist_reopen_task,
            "todoist_move_task" to R.string.mexerica_tool_todoist_move_task,
            "todoist_delete_task" to R.string.mexerica_tool_todoist_delete_task,
            "confluence_confirm" to R.string.mexerica_tool_confluence_confirm,
            "treg_call" to R.string.mexerica_tool_treg_call,
            "treg_answer" to R.string.mexerica_tool_treg_answer,
        )
        for ((tool, res) in cases) {
            assertEquals(res, MexericaToolLabels.labelRes("mcp__nuphos-tools__$tool"))
            assertEquals(res, ToolLabels.knownResources("mcp__nuphos-tools__$tool")?.single())
        }
    }

    @Test fun everyTextIsTranslated() {
        val res = java.io.File(System.getProperty("nuphos.strings")!!).parentFile
        val names = Regex("""<string name="(\w+)"""")
        // The actions of the server's own tools are in the second file, beside texts of other names.
        fun keys(dir: String) = listOf("strings_mexerica_tool_labels.xml", "strings_mexerica_tools.xml")
            .flatMap { names.findAll(res.resolve("$dir/$it").readText()).map { it.groupValues[1] } }
            .filter { it.startsWith("mexerica_tool_") }.toSet()
        val english = keys("values")
        assertEquals(R.string::class.java.fields.map { it.name }.filter { it.startsWith("mexerica_tool_") }.toSet(), english)
        for (dir in listOf("values-pt-rBR", "values-es", "values-fr", "values-in", "values-ja", "values-ko", "values-th", "values-zh-rCN", "values-zh-rTW"))
            assertEquals(dir, english, keys(dir))
    }
}
