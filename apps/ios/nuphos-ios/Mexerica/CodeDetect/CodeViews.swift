import Foundation

/// What a block can show besides its code.
enum CodeSight: Equatable {
    case data(DataNode)
    case table([[String]])
    case text

    /// The best way to see "source", or nil when the code is all there is. Pages and drawings stay as code.
    static func of(_ source: String, _ language: String) -> CodeSight? {
        guard source.utf16.count <= CodeDetect.longest else { return nil }
        switch language {
        case "json", "jsonl", "ndjson": return DataReader.json(source).map { .data($0) }
        case "yaml", "yml": return DataReader.yaml(source).map { .data($0) }
        case "xml": return DataReader.xml(source).map { .data($0) }
        case "csv", "tsv":
            let rows = DataReader.table(source)
            return rows.count > 1 && rows[0].count > 1 ? .table(rows) : nil
        case "markdown", "md": return isBlankLine(source) ? nil : .text
        default: return nil
        }
    }
}

extension CodeDetect {
    private static let opening = CodeShape(#"^(`{3,}|~{3,})([\w-]*)\s*$"#)

    /// Sets apart the finished fences that have something to see, for the switch to go over them.
    static func fences(in text: String) -> [MessagePart] {
        guard text.utf16.count <= longest, text.contains("```") || text.contains("~~~") else { return [MessagePart(text: text)] }
        let lines = text.components(separatedBy: "\n")
        var parts: [MessagePart] = [], words: [String] = [], i = 0
        func endWords() {
            let text = words.joined(separator: "\n").trimmingCharacters(in: .newlines)
            if !isBlankLine(text) { parts.append(MessagePart(text: text)) }
            words = []
        }
        while i < lines.count {
            guard let marker = fence.find(lines[i])?[1] else { words.append(lines[i]); i += 1; continue }
            let close = lines[(i + 1)...].firstIndex {
                guard let end = fence.find($0)?[1] else { return false }
                return end.hasPrefix(marker) && trimmedLine($0) == end
            } ?? lines.count
            let code = lines[min(i + 1, lines.count)..<close].joined(separator: "\n")
            if close < lines.count, let language = opening.find(lines[i])?[2]?.lowercased(), CodeSight.of(code, language) != nil {
                endWords()
                parts.append(MessagePart(text: code, language: language, isFence: true))
            } else {
                words += lines[i...min(close, lines.count - 1)]
            }
            i = close + 1
        }
        if parts.isEmpty { return [MessagePart(text: text)] }
        endWords()
        return parts
    }
}
