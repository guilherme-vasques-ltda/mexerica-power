import Foundation

/// What the chat shows for a tool call: a plain label in the app's language,
/// never `mcp__<server>__<tool>`.
enum MexericaToolLabels {
    static func text(_ raw: String) -> String {
        if raw == "Naming this task" { return String(localized: "Naming this task") }
        guard let tools = tools(raw) else { return raw }
        return tools.map { known($0) ?? plain($0) }.joined(separator: ", ")
    }

    static func tools(_ raw: String) -> [String]? {
        let names = raw.hasPrefix("select:") ? String(raw.dropFirst("select:".count)) : raw
        let parts = names.split(separator: ",", omittingEmptySubsequences: false).map { part -> String? in
            let name = part.trimmingCharacters(in: .whitespaces)
            guard name.hasPrefix("mcp__"), let range = name.range(of: "__", range: name.index(name.startIndex, offsetBy: 5)..<name.endIndex) else { return nil }
            return String(name[range.upperBound...])
        }
        return parts.isEmpty || parts.contains(where: { $0 == nil }) ? nil : parts.compactMap { $0 }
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
