import Foundation

/// A piece of a message: its words, or code when it has a language.
struct MessagePart: Equatable, Sendable {
    var text: String
    var language: String?
    /// Written as a code block by its author, so it stays as written.
    var isFence = false
}

/// Finds the code in a message by the rule and examples of packages/code-detect.
enum CodeDetect {
    // Lists, quotes, headings, tables and indented blocks belong to Markdown.
    fileprivate static let markdown = CodeShape(#"^(?: {4}|\t| {0,3}(?:[-*+]\s|\d{1,9}[.)]\s|>|#{1,6}\s|\|))"#)
    static let fence = CodeShape(#"^ {0,3}(`{3,}|~{3,})"#)
    private static let anyCode = CodeShape(#"[{[<]|[;:=(\t]|,\S|^(?:\$ |[a-z][\w-]* )"#, .anchorsMatchLines)
    private static let indented = CodeShape(#"\n[ \t]+\S"#)
    private static let stray = CodeShape(#"^[.,;:]+(?=\s|$)"#)
    /// Past this a message stays text: the code block lays out every line at once and would hold the screen.
    static let longest = 60_000
    private static let ticks = CodeShape("`+")

    /// Splits a message into its words and the code in it. Joined again, the parts are the exact message.
    static func parts(of text: String, streaming: Bool = false) -> [MessagePart] {
        guard text.utf16.count <= longest, anyCode.isIn(text) else { return [MessagePart(text: text)] }
        let units = CodeUnits(of: text)
        var finder = CodeFinder(units: units, text: text, streaming: streaming)
        var parts: [MessagePart] = [], at = 0
        for found in finder.find() {
            if found.start > at { parts.append(MessagePart(text: units.text(at, found.start))) }
            parts.append(MessagePart(text: units.text(found.start, found.end), language: found.language))
            at = found.end
        }
        if parts.isEmpty { return [MessagePart(text: text)] }
        if at < units.count { parts.append(MessagePart(text: units.text(at, units.count))) }
        return parts
    }

    /// The code with line breaks and indentation. What its author already indented stays as written.
    static func formatted(_ source: String, _ language: String) -> String {
        if indented.isIn(source) { return source }
        switch language {
        case "json": return JsonShape.indented(source)
        case "html", "xml": return MarkupShape.indented(source, language)
        case "sql": return SqlShape.broken(source)
        default: return source
        }
    }

    /// The parts for display: the comma or period right after a block, alone at the start of the next line,
    /// would read as a mistake, so it is left out. Empty words go too.
    static func shown(_ parts: [MessagePart]) -> [MessagePart] {
        guard parts.count > 1 else { return parts }
        return parts.indices.compactMap { i in
            var part = parts[i]
            if part.language != nil { return part }
            if i > 0, parts[i - 1].language != nil { part.text = stray.replacing(part.text, with: "") }
            part.text = part.text.trimmingCharacters(in: .whitespacesAndNewlines)
            return part.text.isEmpty ? nil : part
        }
    }

    /// The code as a fence no run of backticks inside it can close.
    static func fenced(_ code: String, _ language: String) -> String {
        let longest = ticks.ranges(in: code).map(\.length).max() ?? 0
        let fence = String(repeating: "`", count: max(2, longest) + 1)
        return "\(fence)\(language)\n\(code)\n\(fence)"
    }
}

private struct FoundCode { let start: Int; var end: Int; let language: String }

private struct CodeFinder {
    typealias Reader = (language: String?, read: ([String], Int) -> CodeLineScan)
    static let readers: [Reader] = [("bash", ShellShape.lines), ("sql", SqlShape.lines), ("yaml", SourceShape.yaml),
                                    ("csv", TableShape.csv), ("tsv", TableShape.tsv), (nil, SourceShape.lines)]

    let units: CodeUnits
    let streaming: Bool
    let lines: [String]
    let starts: [Int]
    var found: [FoundCode] = []
    // Each reader stays quiet up to where it last gave up, so no text is read twice by it.
    var jsonFrom = 0, markupFrom = 0
    var readFrom = readers.map { _ in 0 }

    init(units: CodeUnits, text: String, streaming: Bool) {
        self.units = units
        self.streaming = streaming
        // By unit, since Swift reads a carriage return and a line feed as one character.
        let pieces = units.split(separator: 10, omittingEmptySubsequences: false)
        lines = pieces.map { String(decoding: $0, as: UTF16.self) }
        starts = pieces.map(\.startIndex)
    }

    private func end(of line: Int) -> Int { line + 1 < starts.count ? starts[line + 1] - 1 : units.count }

    private func line(at offset: Int, from: Int) -> Int {
        var i = from
        while i + 1 < lines.count, starts[i + 1] <= offset { i += 1 }
        return i
    }

    private func unsettled(_ line: Int) -> Bool { streaming && line >= lines.count - 1 }

    private mutating func block(at from: Int) -> (count: Int, language: String)? {
        for (r, reader) in Self.readers.enumerated() where from >= readFrom[r] {
            let scan = reader.read(lines, from)
            readFrom[r] = scan.next
            guard scan.count > 0 else { continue }
            return (scan.count, reader.language ?? SourceShape.language(lines[from..<from + scan.count].joined(separator: "\n")))
        }
        return nil
    }

    private mutating func add(_ item: FoundCode) {
        // While the reply is being written, what touches its end may still change.
        if streaming, item.end >= units.count { return }
        if let last = found.last, last.language == item.language, units.isBlank(last.end, item.start) {
            let gap = units.text(last.end, item.start)
            if item.language != "json" || gap.utf16.elementsEqual([10]) || gap.utf16.elementsEqual([13, 10]) {
                found[found.count - 1].end = item.end
                return
            }
        }
        found.append(item)
    }

    mutating func find() -> [FoundCode] {
        var fence = "", math = false, i = -1
        while i + 1 < lines.count {
            i += 1
            let line = lines[i]
            let marker = CodeDetect.fence.find(line)?[1] ?? ""
            if !fence.isEmpty {
                if marker.hasPrefix(fence), trimmedLine(line).count == marker.count { fence = "" }
                continue
            }
            if !marker.isEmpty { fence = marker; continue }
            if line.components(separatedBy: "$$").count % 2 == 0 { math.toggle() }
            if math || isBlankLine(line) || CodeDetect.markdown.isIn(line) { continue }
            let start = starts[i]
            let head = units[start]
            var column = 0
            if head == 60, start >= markupFrom {
                let markup = MarkupShape.scan(units, start)
                markupFrom = markup.end
                if let language = markup.language {
                    add(FoundCode(start: start, end: markup.end, language: language))
                    i = self.line(at: markup.end, from: i)
                    column = markup.end - starts[i]
                }
            }
            if column == 0, !CodeUnits.isSpace(head), head != 123, head != 91 {
                if let block = block(at: i) {
                    let last = i + block.count - 1
                    if unsettled(last + 1) { break }
                    add(FoundCode(start: start, end: end(of: last), language: block.language))
                    i = last
                    continue
                }
                // Lines still being written may turn out to be one block of code.
                if unsettled(readFrom.max() ?? 0) { break }
            }
            i = findJson(from: i, column: column)
        }
        return found
    }

    /// JSON inside the line, from `at`: whole values with named fields, set apart from the words around.
    private func json(at: Int, lineStart: Int) -> (found: FoundCode?, next: Int) {
        let scan = JsonShape.scan(units, at)
        if scan.status == .unfinished { return (nil, units.count) }
        if scan.status == .invalid { return (nil, max(scan.end, at + 1)) }
        let before = at == lineStart ? 32 : units[at - 1]
        let after = scan.end < units.count ? units[scan.end] : 32
        // "field={…}" counts; the query of a web address does not.
        let word = units[max(lineStart, at - 200)..<at].reversed().prefix { !CodeUnits.isSpace($0) }
        let alone = units.isBlank(lineStart, at) && CodeUnits.isSpace(after)
        let apart = (CodeUnits.isSpace(before) || before == 58 || before == 61) && !word.contains(47)
            && (CodeUnits.isSpace(after) || CodeUnits(of: ".,;:!?)").contains(after))
        guard apart, scan.keys >= (alone ? 1 : 2) else { return (nil, scan.end) }
        return (FoundCode(start: at, end: scan.end, language: "json"), scan.end)
    }

    /// Adds the JSON in line `from` after `column` and in the lines it ends on. Returns the last line read.
    private mutating func findJson(from: Int, column: Int) -> Int {
        var i = from, column = column
        // Inside inline code it is already shown as code.
        var ticks = false, ticksTo = 0
        while true {
            let start = starts[i], from = min(max(start + column, jsonFrom), end(of: i))
            guard let open = units[from..<end(of: i)].firstIndex(where: { $0 == 123 || $0 == 91 }) else { return i }
            while start + ticksTo < open {
                if units[start + ticksTo] == 96 { ticks.toggle() }
                ticksTo += 1
            }
            column = open - start + 1
            if ticks { continue }
            let (json, next) = json(at: open, lineStart: start)
            jsonFrom = next
            guard let json else { continue }
            add(json)
            let last = line(at: json.end, from: i)
            if last == i { continue }
            i = last
            column = 0
            ticks = false
            ticksTo = json.end - starts[i]
        }
    }
}
