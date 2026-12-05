import Foundation

/// What the chat shows for a tool call: a plain label in the app's language,
/// never `mcp__<server>__<tool>`.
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
        isInternal(toolName) ? String(localized: "\(label) failed") : PluginsCopy.errorMessage(errorText)
    }

    static func plain(_ tool: String) -> String {
        let words = tool.replacingOccurrences(of: "nuphos", with: "", options: .caseInsensitive)
            .replacingOccurrences(of: "[_-]+", with: " ", options: .regularExpression)
            .trimmingCharacters(in: .whitespaces)
        return words.prefix(1).uppercased() + words.dropFirst()
    }

    private static func known(_ tool: String) -> String? {
        switch tool {
        case "rename_conversation": String(localized: "Rename conversation")
        case "list_recent_conversations": String(localized: "List recent conversations")
        case "read_conversation": String(localized: "Read conversation")
        case "update_self": String(localized: "Update this Bot")
        case "create_bot": String(localized: "Create a Bot")
        default: nil
        }
    }
}
