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
        default: nil
        }
    }
}
