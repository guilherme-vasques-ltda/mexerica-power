import Foundation

/// Tells SQL statements from sentences that start like one.
enum SqlShape {
    private static let maxStatement = 50_000
    private static let name = ##"[\w."`\[\]]+"##
    private static func shape(_ pattern: String) -> CodeShape { CodeShape(pattern, .caseInsensitive) }
    private static let start = shape(##"^(?:select|with|insert\s+into|update|delete\s+from|create|alter\s+table|drop\s+table)\b"##)
    private static let clause = shape(##"^\s*(?:select|from|where|(?:left|right|inner|outer|full|cross)\b.*\bjoin|join|on|and|or|group\s+by|order\s+by|having|limit|offset|union|values|set|returning|as|case|when|else|end|--|[()])"##)
    private static let breaks = shape(##"\s+(?=(?:from|where|(?:(?:left|right|inner|full|cross)\s+)?(?:outer\s+)?join|group\s+by|order\s+by|having|limit|union(?:\s+all)?|values|set|returning)\b)"##)
    private static let item = shape(##"^\s*(?:distinct\s+)?(?:\*|\##(name)(?:\.\*)?(?:\(\))?(?:\s*[-+*/|]+\s*\##(name))*)(?:\s+as\s+\##(name))?\s*$"##)
    private static let afterTable = shape(##"^(?:\##(name)|\(\))(?:\s+(?:as\s+)?(?!where|join|on)\w+)?\s*(?:$|;|,|\b(?:where|join|left|right|inner|full|cross|group|order|having|limit|union)\b)"##)
    private static let with = shape(##"^with (?:recursive )?\w+ ?(?:\(\) ?)?as \(\)(?: ?, ?\w+ as \(\))* ?"##)
    private static let select = shape(##"^(SELECT|select) (.+?) from (.+)$"##)
    private static let evidence = shape(##"[*,(.]|;$|[=<>]"##)
    private static let goesOn = shape(##"(?:[,(=]|\b(?:select|from|where|set|values|by))\s*$"##)
    private static let ends = shape(##";\s*$"##)
    private static let spaces = CodeShape(#"\s+"#)
    private static let others = [
        ##"^insert\s+into\s+\##(name)\s*(?:\(\))?\s*(?:values\s*\(|select\b|default\s+values)"##,
        ##"^update\s+\##(name)\s+set\s+\##(name)\s*="##,
        ##"^delete\s+from\s+\##(name)\s*(?:;|where\s+\##(name)\s*(?:=|<|>|!=|in\b|like\b|is\b))"##,
        ##"^create\s+(?:or\s+replace\s+)?(?:temp(?:orary)?\s+|unique\s+)*(?:table|index|view)\s+(?:if\s+not\s+exists\s+)?\##(name)\s*(?:\(|as\b|on\s+\##(name)\s*\()"##,
        ##"^alter\s+table\s+\##(name)\s+(?:add|drop|rename|alter|modify)\s+\w+"##,
        ##"^drop\s+table\s+(?:if\s+exists\s+)?\##(name)\s*;"##,
    ].map(shape)

    /// The statement without strings, comments and what is inside parentheses.
    private static func outline(_ sql: String) -> String {
        let text = CodeUnits(of: sql)
        var out: CodeUnits = [], depth = 0, i = 0
        while i < text.count {
            let char = text.at(i)
            if char == "'" {
                guard let end = text.first("'", from: i + 1) else { return "" }
                if depth == 0 { out.append(48) }
                i = end
            } else if char == "-", text.at(i + 1) == "-" {
                i = (text.first("\n", from: i) ?? text.count + 1) - 1
            } else if char == "(" {
                if depth == 0 { out.append(text[i]) }
                depth += 1
            } else if char == ")" {
                depth -= 1
                if depth == 0 { out.append(text[i]) }
                if depth < 0 { return "" }
            } else if depth == 0 {
                out.append(text[i])
            }
            i += 1
        }
        return depth == 0 ? trimmedLine(spaces.replacing(out.text(0, out.count), with: " ")) : ""
    }

    private static func isStatement(_ sql: String) -> Bool {
        guard sql.utf16.count <= maxStatement else { return false }
        let outline = outline(sql)
        if others.contains(where: { $0.isIn(outline) }) { return true }
        // A sentence starts with "Select"; a query is all in capitals or all in small letters.
        guard let parts = select.find(with.replacing(outline, with: "")), let word = parts[1], word == "SELECT" || word == "select",
              let list = parts[2], let tables = parts[3] else { return false }
        return list.split(separator: ",", omittingEmptySubsequences: false).allSatisfy { item.isIn(String($0)) }
            && afterTable.isIn(tables) && evidence.isIn(list + tables)
    }

    /// How many lines from `from` are one SQL statement, if any.
    static func lines(_ lines: [String], _ from: Int) -> CodeLineScan {
        guard start.isIn(lines[from]) else { return CodeLineScan(count: 0, next: from + 1) }
        var end = from, depth = 0
        while end < lines.count {
            let line = lines[end]
            if isBlankLine(line) { break }
            if end > from, depth <= 0, line.first?.isWhitespace == false, !clause.isIn(line), !goesOn.isIn(lines[end - 1]) { break }
            for char in line.utf8 { depth += char == 40 ? 1 : char == 41 ? -1 : 0 }
            end += 1
            if depth <= 0, ends.isIn(line) { break }
        }
        let sure = isStatement(lines[from..<end].joined(separator: "\n"))
        return CodeLineScan(count: sure ? end - from : 0, next: max(end, from + 1))
    }

    /// Starts a line at each main clause, outside strings, names in quotes and parentheses.
    static func broken(_ sql: String) -> String {
        if sql.contains("\n") || sql.contains("--") || sql.contains("/*") { return sql }
        let text = CodeUnits(of: sql)
        var out: CodeUnits = [], depth = 0, i = 0
        while i < text.count {
            let char = text.at(i)
            if let char, char == "'" || char == "\"" || char == "`" {
                guard let end = text.first(String(char), from: i + 1) else { return sql }
                out += text[i...end]
                i = end + 1
                continue
            }
            if char == "(" { depth += 1 }
            if char == ")" { depth -= 1 }
            let space = depth == 0 && char == " " ? breaks.length(in: sql, at: i) : nil
            out.append(space == nil ? text[i] : 10)
            i += space ?? 1
        }
        return out.text(0, out.count)
    }
}
