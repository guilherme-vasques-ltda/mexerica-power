import Foundation

/// Tells rows of values set apart by commas, semicolons or tabs from ordinary writing.
enum TableShape {
    // A number, a date, a time, an amount, an e-mail, an address or a yes or no: what a table's column holds.
    private static let typed = CodeShape(
        #"^"?(?:[-+]?(?:[A-Z]{0,3}[$€£] ?)?\d[\d.,]*%?|\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}(?:[T ][\d:.]+Z?)?|\d{1,2}:\d{2}(?::\d{2})?|[^\s@"]+@[^\s@"]+\.\w+|https?:\/\/\S+|true|false)"?$"#,
        .caseInsensitive)
    private static let quoted = CodeShape(#""[^"]*""#)
    private static let sentenceComma = CodeShape("[,;] ")
    private static let maxLine = 2000

    /// A name: it starts with a letter and has at most 40 characters.
    private static func isName(_ cell: String) -> Bool {
        var name = Substring(cell)
        if name.first == "\"" { name = name.dropFirst() }
        if name.last == "\"" { name = name.dropLast() }
        guard let first = name.first, first.isLetter || first == "_" else { return false }
        return name.utf16.count <= 40 && !name.contains("\"")
    }

    /// The cells of one line, or nil when a quote stays open.
    private static func cells(_ line: String, _ separator: UInt16) -> [String]? {
        let units = CodeUnits(of: line)
        var out: [String] = [], isQuoted = false, from = 0
        for (i, unit) in units.enumerated() {
            if unit == 34 { isQuoted.toggle() } else if unit == separator, !isQuoted {
                out.append(units.text(from, i))
                from = i + 1
            }
        }
        return isQuoted ? nil : out + [units.text(from, units.count)]
    }

    private static func row(_ written: String, _ separator: UInt16) -> [String]? {
        var units = CodeUnits(of: written)
        if units.last == 13 { units.removeLast() }
        let line = units.text(0, units.count)
        // A sentence puts a space after its commas; a table does not.
        if isBlankLine(line) || units.count > maxLine { return nil }
        if separator != 9, sentenceComma.isIn(quoted.replacing(line, with: "\"\"")) { return nil }
        return cells(line, separator)
    }

    private static func header(_ line: String, _ separator: UInt16) -> [String]? {
        guard let header = row(line, separator), header.count >= (separator == 9 ? 2 : 3),
              header.allSatisfy(isName), Set(header).count == header.count else { return nil }
        return header
    }

    private static func rows(_ lines: [String], _ from: Int, _ separator: UInt16) -> Int {
        func read(_ i: Int) -> [String]? { i < lines.count ? row(lines[i], separator) : nil }
        guard let header = header(lines[from], separator),
              let first = read(from + 1), let second = read(from + 2),
              first.count == header.count, second.count == header.count else { return 0 }
        // Decided by the first rows alone, so a table being written never goes back to text.
        let isTyped = header.indices.contains { typed.isIn(first[$0]) && typed.isIn(second[$0]) }
        if !isTyped, !(separator == 9 && header.count >= 3) { return 0 }
        var end = from + 3
        while end < lines.count, read(end)?.count == header.count { end += 1 }
        return end - from
    }

    private static func lines(_ lines: [String], _ from: Int, _ separators: String) -> CodeLineScan {
        for separator in separators.utf16 {
            let count = rows(lines, from, separator)
            if count > 0 { return CodeLineScan(count: count, next: from + count) }
        }
        // While its first rows are still being written, a header alone is not yet decided.
        let undecided = lines.count - from < 4 && separators.utf16.contains { header(lines[from], $0) != nil }
        return CodeLineScan(count: 0, next: undecided ? lines.count : from + 1)
    }

    static func csv(_ lines: [String], _ from: Int) -> CodeLineScan { Self.lines(lines, from, ",;") }
    static func tsv(_ lines: [String], _ from: Int) -> CodeLineScan { Self.lines(lines, from, "\t") }
}
