import Foundation

/// What the chat shows for a tool call: a plain label in the app's language,
/// never `mcp__<server>__<tool>` nor the raw tool name.
enum MexericaToolLabels {
    static func text(_ raw: String) -> String {
        if raw == "Naming this task" { return String(localized: "Naming this task") }
        let parts = parts(raw)
        guard parts.contains(where: { $0.tool != nil }) else { return PluginsCopy.errorMessage(raw) }
        return parts.map { $0.tool.map { known($0) ?? plain($0) } ?? PluginsCopy.errorMessage($0.raw) }.joined(separator: ", ")
    }

    static func tools(_ raw: String) -> [String]? {
        let parts = parts(raw)
        return parts.isEmpty || parts.contains(where: { $0.tool == nil }) ? nil : parts.compactMap { $0.tool }
    }

    private static func parts(_ raw: String) -> [(raw: String, tool: String?)] {
        let names = raw.hasPrefix("select:") ? String(raw.dropFirst("select:".count)) : raw
        return names.split(separator: ",", omittingEmptySubsequences: false).map { part in
            let name = part.trimmingCharacters(in: .whitespaces)
            if name.hasPrefix("nuphos-"), let range = name.range(of: ": ") {
                return (name, String(name[range.upperBound...]))
            }
            guard name.hasPrefix("mcp__"), let range = name.range(of: "__", range: name.index(name.startIndex, offsetBy: 5)..<name.endIndex) else { return (name, nil) }
            return (name, String(name[range.upperBound...]))
        }
    }

    static func isInternal(_ name: String) -> Bool {
        let tool = name.hasPrefix("select:") ? String(name.dropFirst("select:".count)) : name
        return tool.hasPrefix("mcp__nuphos-") || tool.hasPrefix("nuphos-") && tool.contains(": ")
    }

    /// The error of a call: the tool's own text, or for our own tools its label and "failed".
    static func errorText(toolName: String, errorText: String, label: String) -> String {
        if let detail = MexericaChatSettings.detailText(toolName: toolName, output: nil, errorText: errorText, failed: true) { return detail }
        return isInternal(toolName) ? String(localized: "\(label) failed") : PluginsCopy.errorMessage(errorText)
    }

    /// A call's protocol state (`output-available` and the rest) in the app's language.
    static func stateText(_ raw: String) -> String {
        switch raw {
        case "input-streaming": String(localized: "Preparing")
        case "approval-requested": String(localized: "Waiting for approval")
        case "approval-responded": String(localized: "Answered")
        case "output-available": String(localized: "Done")
        case "output-error": String(localized: "Failed")
        case "output-denied": String(localized: "Denied")
        default: String(localized: "Running")
        }
    }

    static func plain(_ tool: String) -> String {
        let words = tool.replacingOccurrences(of: "nuphos", with: "", options: .caseInsensitive)
            .replacingOccurrences(of: "[_-]+", with: " ", options: .regularExpression)
            .trimmingCharacters(in: .whitespaces)
        return words.prefix(1).uppercased() + words.dropFirst()
    }

    private static let read: Set = ["read", "read_file", "view", "notebookread"]
    private static let edit: Set = ["edit", "multiedit", "write", "write_file", "str_replace_editor", "apply_patch", "notebookedit"]
    private static let run: Set = ["bash", "shell", "local_exec", "exec", "run_command", "bashoutput", "killshell"]
    private static let find: Set = ["grep", "glob", "ls", "find", "list_files", "search_files"]
    private static let fetch: Set = ["webfetch", "web_fetch", "fetch"]
    private static let search: Set = ["websearch", "web_search"]
    private static let subtask: Set = ["task", "agent"]
    private static let todos: Set = ["todowrite", "todos"]

    /// The calls behind a name: each item of a `select:` list, or the name itself.
    static func items(_ toolName: String) -> [String] {
        guard toolName.hasPrefix("select:") else { return [toolName] }
        return toolName.dropFirst("select:".count).split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
    }

    /// What the chat calls a tool when its call carries no name of its own, one label per item of a
    /// `select:` list, without repeats: never the raw name nor `mcp__`. Compared without case.
    static func label(_ toolName: String) -> String {
        var labels: [String] = []
        for item in items(toolName) where !item.isEmpty {
            let label = one(item)
            if !labels.contains(label) { labels.append(label) }
        }
        return labels.isEmpty ? String(localized: "Using a tool") : labels.joined(separator: ", ")
    }

    private static func one(_ item: String) -> String {
        if let settings = MexericaChatSettings.toolLabel(item) { return settings }
        if item == "device_app" { return String(localized: "Using an app on your device") }
        if let tool = tools(item)?.first, let known = known(tool) { return known }
        let lower = item.lowercased()
        if lower.hasPrefix("mcp__") || server(lower) != nil {
            return lower.contains("composio") ? String(localized: "Using Mexerica Plugins") : String(localized: "Using a connected app")
        }
        if read.contains(lower) { return String(localized: "Reading a file") }
        if edit.contains(lower) { return String(localized: "Editing a file") }
        if run.contains(lower) { return String(localized: "Running a command") }
        if find.contains(lower) { return String(localized: "Searching files") }
        if fetch.contains(lower) { return String(localized: "Opening a web page") }
        if search.contains(lower) { return String(localized: "Searching the web") }
        if subtask.contains(lower) { return String(localized: "Running a subtask") }
        if todos.contains(lower) { return String(localized: "Updating the to-do list") }
        return String(localized: "Using a tool")
    }

    /// `<server>: <tool>`, as a server titles a call of its own: the tool, or nil.
    private static func server(_ name: String) -> String? {
        guard let range = name.range(of: ": ") else { return nil }
        let server = name[..<range.lowerBound], tool = name[range.upperBound...]
        return isIdentifier(server) && isIdentifier(tool) ? String(tool) : nil
    }

    private static func isIdentifier(_ text: Substring) -> Bool {
        !text.isEmpty && text.allSatisfy { $0.isLetter || $0.isNumber || "_.-".contains($0) }
    }

    private static let vendors = ["mcp__", "composio", "nuphos"]
    /// The input fields a call names itself with; the others (a command, a path, a URL, a query) are values.
    private static let naming: Set = ["label", "title", "description", "name"]

    private static func vendor(_ text: String) -> Bool {
        let lower = text.lowercased()
        return vendors.contains { lower.contains($0) }
    }

    /// A name a call brought with it (its title, or an input field in `naming`), unless it is an
    /// identifier or a vendor's name: empty, holding `mcp__`, "Composio" or "Nuphos", the tool's name
    /// as a whole word, a word joined by underscores, or a `select:` list. Then nil, and the chat goes
    /// on to the app's own label. Compared without case.
    static func shown(_ text: String, toolName: String) -> String? {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty || vendor(trimmed) || trimmed.hasPrefix("select:") { return nil }
        if isIdentifier(Substring(trimmed)) && trimmed.contains("_") { return nil }
        if server(trimmed) != nil { return nil }
        let tail = toolName.range(of: "__", options: .backwards).map { String(toolName[$0.upperBound...]) } ?? toolName
        for name in Set([toolName, tail].map { $0.trimmingCharacters(in: .whitespaces) }) where !name.isEmpty {
            let pattern = "(?<![\\p{L}\\p{N}_])" + NSRegularExpression.escapedPattern(for: name) + "(?![\\p{L}\\p{N}_])"
            if trimmed.range(of: pattern, options: [.regularExpression, .caseInsensitive]) != nil { return nil }
        }
        return text
    }

    /// A value a call brought (a command, a path, a URL, a query): shown as it is, unless it holds a vendor's name.
    static func shownValue(_ value: String) -> String? { vendor(value) ? nil : value }

    /// An input field: a naming one follows `shown`; a value follows `shownValue`.
    static func shownInput(_ key: String, _ value: String, toolName: String) -> String? {
        naming.contains(key) ? shown(value, toolName: toolName) : shownValue(value)
    }

    private static func known(_ tool: String) -> String? {
        switch tool {
        case "rename_conversation": String(localized: "Rename conversation")
        case "list_recent_conversations": String(localized: "List recent conversations")
        case "read_conversation": String(localized: "Read conversation")
        case "update_self": String(localized: "Update this Bot")
        case "create_bot": String(localized: "Create a Bot")
        case "send_attachments": String(localized: "Send attachments")
        case "transcribe_media": String(localized: "Transcribe audio or video")
        case "translate_text": String(localized: "Translate text")
        case "method_propose": String(localized: "Suggest a way of working")
        case "read_bot_package": String(localized: "Read its own instructions")
        case "render_ui": String(localized: "Show a visual block")
        case "linear_accounts": String(localized: "See Linear accounts")
        case "linear_search_issues": String(localized: "Search Linear issues")
        case "linear_get_issue": String(localized: "Read a Linear issue")
        case "linear_list_comments": String(localized: "Read Linear comments")
        case "linear_my_issues": String(localized: "See my Linear issues")
        case "linear_team_context": String(localized: "Read Linear team")
        case "linear_list_projects": String(localized: "List Linear projects")
        case "linear_get_project": String(localized: "Read a Linear project")
        case "linear_list_cycles": String(localized: "List Linear cycles")
        case "linear_create_issue": String(localized: "Create a Linear issue")
        case "linear_create_label": String(localized: "Create a Linear label")
        case "linear_project_update": String(localized: "Post a Linear project update")
        case "linear_comment": String(localized: "Comment on a Linear issue")
        case "linear_update_issue": String(localized: "Change a Linear issue")
        case "linear_set_status": String(localized: "Change Linear issue status")
        case "linear_set_labels": String(localized: "Change Linear issue labels")
        case "linear_set_cycle_project": String(localized: "Move Linear issue")
        case "linear_link_pr": String(localized: "Link a pull request to Linear")
        case "linear_relate_issues": String(localized: "Relate Linear issues")
        case "linear_link_conversation": String(localized: "Link Linear issue to conversation")
        case "todoist_projects": String(localized: "See Todoist projects")
        case "todoist_sections": String(localized: "See Todoist sections")
        case "todoist_tasks": String(localized: "Read Todoist tasks")
        case "todoist_task": String(localized: "Read a Todoist task")
        case "todoist_completed": String(localized: "See completed Todoist tasks")
        case "todoist_create_task": String(localized: "Create a Todoist task")
        case "todoist_edit_task": String(localized: "Change a Todoist task")
        case "todoist_complete_task": String(localized: "Complete a Todoist task")
        case "todoist_reopen_task": String(localized: "Reopen a Todoist task")
        case "todoist_move_task": String(localized: "Move a Todoist task")
        case "todoist_delete_task": String(localized: "Delete a Todoist task")
        case "confluence_confirm": String(localized: "Confirm an action in Confluence")
        case "googlesheets_confirm": String(localized: "Confirm an action in Google Sheets")
        case "treg_call": String(localized: "Use a paid Treg tool")
        case "treg_answer": String(localized: "Get a Treg result")
        case "answer_bot_topic_question": String(localized: "Answer a question from a topic")
        case "archive_thread": String(localized: "Archive a conversation")
        case "automation_no_news": String(localized: "Say there is nothing new")
        case "berga_bots": String(localized: "See your Agents")
        case "berga_consult": String(localized: "Pass the question to another Agent")
        case "berga_delegate": String(localized: "Give work to your Agents")
        case "berga_director_lessons": String(localized: "See or change what the Director learned")
        case "berga_director_settings": String(localized: "See or change the Director settings")
        case "berga_directory": String(localized: "Look for an Agent that can help")
        case "berga_disk_space": String(localized: "See what takes up space on your Mac")
        case "berga_email_follow_up": String(localized: "Keep track of an email")
        case "berga_method": String(localized: "Check how an Agent works")
        case "berga_overview": String(localized: "See your team and its recent work")
        case "berga_project_decision": String(localized: "See or note a project decision")
        case "berga_propose_bot": String(localized: "Suggest a new Agent")
        case "berga_propose_loop_action": String(localized: "Suggest a change to a scheduled check")
        case "berga_stop": String(localized: "Stop a request in progress")
        case "berga_tower": String(localized: "See all the work in progress")
        case "bind_session_resource": String(localized: "Link an item to this conversation")
        case "bot_documents_create": String(localized: "Create a document")
        case "bot_documents_list": String(localized: "See its documents")
        case "bot_documents_patch": String(localized: "Change a document")
        case "bot_documents_read": String(localized: "Read a document")
        case "bot_files_list": String(localized: "See its saved files")
        case "bot_files_move": String(localized: "Move a saved file")
        case "bot_files_read_link": String(localized: "Get a link to a saved file")
        case "bot_files_request_delete": String(localized: "Ask to delete saved files")
        case "bot_files_restore": String(localized: "Take a file out of the trash")
        case "bot_files_save": String(localized: "Save a file")
        case "bot_files_trash": String(localized: "Move a file to the trash")
        case "calendar_create_event": String(localized: "Create appointment")
        case "calendar_delete_event": String(localized: "Delete appointment")
        case "calendar_events": String(localized: "Read appointments")
        case "calendar_sources": String(localized: "See your calendars")
        case "calendar_update_event": String(localized: "Change appointment")
        case "calendly_accounts": String(localized: "See your Calendly accounts")
        case "calendly_available_times": String(localized: "See open times in Calendly")
        case "calendly_book": String(localized: "Book a Calendly meeting")
        case "calendly_cancel": String(localized: "Cancel a Calendly meeting")
        case "calendly_event_types": String(localized: "See Calendly links")
        case "calendly_events": String(localized: "Read Calendly meetings")
        case "calendly_meeting": String(localized: "Read a Calendly meeting")
        case "calendly_no_show": String(localized: "Mark a Calendly no-show")
        case "calendly_reschedule": String(localized: "Move a Calendly meeting")
        case "calendly_single_use_link": String(localized: "Create a single-use Calendly link")
        case "cancel_bot_topic_question": String(localized: "Withdraw a question from a topic")
        case "channel_create": String(localized: "Create a group chat")
        case "channel_invite": String(localized: "Invite people to a group chat")
        case "channel_post": String(localized: "Post in a group chat")
        case "channel_read": String(localized: "Read a group chat")
        case "check_automation_items": String(localized: "Check which items still need work")
        case "check_mcp_connection": String(localized: "Check a connection")
        case "chrome_extension": String(localized: "Use your Chrome")
        case "conferir_conta": String(localized: "Check the accounts for the month")
        case "confirm_destination": String(localized: "Confirm where to send")
        case "contar_post": String(localized: "Count the characters in a post")
        case "create_box": String(localized: "Create a computer for your Agents")
        case "create_connector": String(localized: "Connect a cloud account")
        case "create_thread": String(localized: "Hand part of the work to a helper")
        case "desenhar_telas": String(localized: "Create images for a post")
        case "drop_pack": String(localized: "Put away a set of tools")
        case "fal_key_use": String(localized: "Use your fal.ai key")
        case "get_credential": String(localized: "Use one of your access keys")
        case "get_kubeconfig": String(localized: "Get access to your Kubernetes clusters")
        case "image_create": String(localized: "Ask to create an image")
        case "lark_list_destinations": String(localized: "See where it can post in Lark")
        case "lark_post": String(localized: "Send a message in Lark")
        case "list_agent_runtimes": String(localized: "See which AIs are available")
        case "list_boxes": String(localized: "See your Agents’ computers")
        case "list_credentials": String(localized: "See which access keys it can use")
        case "list_session_resources": String(localized: "See the items linked to this conversation")
        case "list_tasks": String(localized: "See the work it handed out")
        case "list_user_decisions": String(localized: "See the questions waiting for you")
        case "listar_fotos": String(localized: "See your photos and logos")
        case "local_browser": String(localized: "Use the Mexerica browser")
        case "local_cua": String(localized: "Control your computer")
        case "local_download": String(localized: "Save a file on your computer")
        case "local_exec": String(localized: "Run a command on your computer")
        case "local_terminal": String(localized: "Use the terminal on your computer")
        case "local_upload": String(localized: "Get a file from your computer")
        case "loop_list": String(localized: "See the scheduled checks")
        case "loop_report": String(localized: "Note how a scheduled check went")
        case "loop_resolve": String(localized: "End a scheduled check")
        case "loop_schedule": String(localized: "Schedule a check for later")
        case "mcp_call": String(localized: "Use a tool from a connected app")
        case "mcp_search": String(localized: "Look for a tool in the connected apps")
        case "meeting_chat": String(localized: "Write in the meeting chat")
        case "meeting_join": String(localized: "Join a meeting")
        case "meeting_leave": String(localized: "Leave the meeting")
        case "meeting_speak": String(localized: "Speak in the meeting")
        case "meeting_transcript_read": String(localized: "Read what was said in the meeting")
        case "memory_get": String(localized: "Look in its memory")
        case "message_react": String(localized: "React to a message")
        case "method_search": String(localized: "Look for a way of working you saved")
        case "mexerica_docs": String(localized: "Read the Mexerica guide")
        case "mexerica_report_problem": String(localized: "Report a problem to Mexerica")
        case "mexerica_settings_propose": String(localized: "Suggest a change to your settings")
        case "mexerica_settings_read": String(localized: "See your Mexerica settings")
        case "notebook_save": String(localized: "Save to the notebook")
        case "notebook_search": String(localized: "Search the notebook")
        case "nuphos_tool": String(localized: "Use a Mexerica tool")
        case "one_time_check_propose": String(localized: "Suggest a check of a web page")
        case "otto_accounts": String(localized: "See your Otto accounts")
        case "otto_calendar": String(localized: "See posting calendar")
        case "otto_create_post": String(localized: "Write post with Otto")
        case "otto_delete_draft": String(localized: "Delete Otto draft")
        case "otto_drafts": String(localized: "See Otto drafts")
        case "otto_edit_post": String(localized: "Adjust post with Otto")
        case "otto_publish_now": String(localized: "Publish post")
        case "otto_radar": String(localized: "See post radar")
        case "otto_schedule": String(localized: "Schedule post")
        case "otto_suggest_times": String(localized: "Suggest posting times")
        case "otto_unschedule": String(localized: "Unschedule post")
        case "personal_note_create": String(localized: "Add a note to your notes")
        case "personal_note_update": String(localized: "Change one of your notes")
        case "personal_notes_find": String(localized: "Search your notes")
        case "personal_people_find": String(localized: "Search your contacts")
        case "personal_person_create": String(localized: "Add someone to your contacts")
        case "personal_person_update": String(localized: "Change one of your contacts")
        case "personal_task_create": String(localized: "Add a task to your list")
        case "personal_task_update": String(localized: "Change one of your tasks")
        case "personal_tasks_list": String(localized: "See your tasks")
        case "plugin_destinations": String(localized: "See where it can send coding work")
        case "plugin_local_finish": String(localized: "Finish a step of the plan")
        case "plugin_project_overview": String(localized: "See the work going on in a project")
        case "plugin_project_thread": String(localized: "Read a conversation from a project")
        case "plugin_propose": String(localized: "Suggest a coding plan")
        case "plugin_result": String(localized: "Read the result of a coding plan")
        case "plugin_status": String(localized: "See how the coding plans are going")
        case "port_forward_list": String(localized: "See the open links to your servers")
        case "port_forward_start": String(localized: "Open a link to one of your servers")
        case "port_forward_stop": String(localized: "Close a link to one of your servers")
        case "project_deliverables": String(localized: "See or change what the project will deliver")
        case "project_wiki_search": String(localized: "Search the project wiki")
        case "read_automation_agenda": String(localized: "See your next automations")
        case "render_artifact": String(localized: "Show a document or a page")
        case "render_chart": String(localized: "Show a chart")
        case "report_task": String(localized: "Report on its work")
        case "request_user_decision": String(localized: "Ask you a question")
        case "research_read_page": String(localized: "Read a web page")
        case "research_search": String(localized: "Search the web")
        case "routine_connection": String(localized: "Use one of your connected apps")
        case "save_memory": String(localized: "Save something to its memory")
        case "send_bot_topic_note": String(localized: "Post a note in the main chat")
        case "send_message_to_thread": String(localized: "Send a message to another conversation")
        case "send_sticker": String(localized: "Send a sticker")
        case "set_thread_parent": String(localized: "Put one conversation under another")
        case "skill_create": String(localized: "Create a skill")
        case "skill_delete": String(localized: "Delete a skill")
        case "skill_list": String(localized: "See the skills")
        case "skill_upsert": String(localized: "Create or change a skill")
        case "skyberga_act": String(localized: "Click or type on your computer")
        case "skyberga_browser": String(localized: "Use a browser tab on your computer")
        case "skyberga_ink": String(localized: "Draw on your screen")
        case "skyberga_show": String(localized: "Point to something on your screen")
        case "skyberga_steps": String(localized: "Do a few steps on your computer")
        case "slack_list_destinations": String(localized: "See where it can post in Slack")
        case "slack_post": String(localized: "Send a message in Slack")
        case "social_search": String(localized: "Search social networks")
        case "stop_thread": String(localized: "Stop another conversation")
        case "team_directory": String(localized: "See who is in the team")
        case "todos": String(localized: "Update its to-do list")
        case "unlink_session_resource": String(localized: "Unlink an item from this conversation")
        case "update_box": String(localized: "Start, stop or delete a computer")
        case "update_session_checkpoint": String(localized: "Note how the work is going")
        case "update_task": String(localized: "Change a conversation or an Agent")
        case "update_thread": String(localized: "Change a conversation or an Agent")
        case "update_user_decision": String(localized: "Correct a question it asked you")
        case "use_pack": String(localized: "Get a set of tools")
        case "use_saved_answer": String(localized: "Use an answer you saved")
        case "voice_audio_guide": String(localized: "Read the audio tools guide")
        case "voice_clean_audio": String(localized: "Clean up a recording")
        case "voice_sound_effect": String(localized: "Make a sound effect")
        case "voice_speech": String(localized: "Make speech audio")
        case "web_fetch": String(localized: "Open a web page")
        case "web_search": String(localized: "Search the web")
        case "whatsapp_contacts": String(localized: "See your WhatsApp chats")
        case "whatsapp_messages": String(localized: "Read a WhatsApp chat")
        case "whatsapp_reply": String(localized: "Reply on WhatsApp")
        case "wiki_read": String(localized: "Read a wiki page")
        case "wiki_search": String(localized: "Search the wiki")
        case "withdraw_user_decision": String(localized: "Withdraw a question it asked you")
        case "workflow_list": String(localized: "See the workflows")
        case "workflow_save_draft": String(localized: "Save a workflow as a draft")
        case "workflow_stage_report": String(localized: "Report on a workflow step")
        case "workflow_start": String(localized: "Start a workflow")
        default: nil
        }
    }
}
