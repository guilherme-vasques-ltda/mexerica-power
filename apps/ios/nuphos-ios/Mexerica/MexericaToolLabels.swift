import Foundation

/// What the chat calls a tool when its call carries no title or description of its own, in the app's
/// language: never the raw tool name nor the `mcp__` prefix a runtime gives it. The same rule as Desktop.
enum MexericaToolLabels {
    private static let read: Set = ["read", "read_file", "view", "notebookread"]
    private static let edit: Set = ["edit", "multiedit", "write", "write_file", "str_replace_editor", "apply_patch", "notebookedit"]
    private static let run: Set = ["bash", "shell", "local_exec", "exec", "run_command", "bashoutput", "killshell"]
    private static let find: Set = ["grep", "glob", "ls", "find", "list_files", "search_files"]
    private static let fetch: Set = ["webfetch", "web_fetch", "fetch"]
    private static let search: Set = ["websearch", "web_search"]
    private static let subtask: Set = ["task", "agent"]
    private static let todos: Set = ["todowrite", "todos"]

    static func label(_ toolName: String) -> String {
        if let settings = MexericaChatSettings.toolLabel(toolName) { return settings }
        let lower = toolName.lowercased()
        if lower.hasPrefix("mcp__") {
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

    /// A label that goes before the call's own title: a settings tool's, or the generic one for a
    /// title that is only a raw `mcp__` name.
    static func override(toolName: String, title: String?) -> String? {
        if let settings = MexericaChatSettings.toolLabel(toolName) { return settings }
        guard let title else { return nil }
        if let settings = MexericaChatSettings.toolLabel(title) { return settings }
        return title.lowercased().hasPrefix("mcp__") ? label(title) : nil
    }
}
