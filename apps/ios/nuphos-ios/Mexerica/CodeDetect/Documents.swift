import Foundation
#if canImport(FoundationXML)
import FoundationXML
#endif

extension DataReader {
    /// The system's parser reads it without loading anything.
    static func xml(_ source: String) -> DataNode? {
        // Entities of its own could repeat themselves into a huge text.
        if source.range(of: "<!ENTITY", options: .caseInsensitive) != nil { return nil }
        let reader = XmlReader()
        let parser = XMLParser(data: Data(source.trimmingCharacters(in: .whitespacesAndNewlines).utf8))
        parser.delegate = reader
        return parser.parse() ? reader.root.map { .group([$0]) } : nil
    }

    /// The plain part of YAML: names, lists and values of one line, as written. Anything else stays as code.
    static func yaml(_ source: String) -> DataNode? {
        guard var reader = YamlReader(source), let node = reader.read(), !node.isValue else { return nil }
        return node
    }
}

private final class XmlReader: NSObject, XMLParserDelegate {
    private struct Element { let name: String; var entries: [DataNode.Entry]; let attributes: Int; var text = "" }
    private static let maxDepth = 100
    private var open: [Element] = []
    private(set) var root: DataNode.Entry?

    func parser(_ parser: XMLParser, didStartElement name: String, namespaceURI: String?, qualifiedName: String?, attributes: [String: String]) {
        if open.count > Self.maxDepth { return parser.abortParsing() }
        endText()
        // The parser gives the attributes without their order.
        let entries = attributes.sorted { $0.key < $1.key }.map { DataNode.Entry(name: $0.key, node: .value($0.value, bare: false)) }
        open.append(Element(name: name, entries: entries, attributes: entries.count))
    }

    func parser(_ parser: XMLParser, foundCharacters text: String) {
        if !open.isEmpty { open[open.count - 1].text += text }
    }

    func parser(_ parser: XMLParser, foundCDATA block: Data) {
        if !open.isEmpty { open[open.count - 1].text += String(decoding: block, as: UTF8.self) }
    }

    func parser(_ parser: XMLParser, didEndElement name: String, namespaceURI: String?, qualifiedName: String?) {
        endText()
        guard let element = open.popLast() else { return }
        let entry = DataNode.Entry(name: element.name, node: Self.node(element))
        if open.isEmpty { root = entry } else { open[open.count - 1].entries.append(entry) }
    }

    private func endText() {
        guard let last = open.last, !last.text.isEmpty else { return }
        let text = trimmedLine(last.text)
        open[open.count - 1].text = ""
        if !text.isEmpty { open[open.count - 1].entries.append(.init(name: "", node: .value(text, bare: false))) }
    }

    /// Elements with the same name in a row are a list; one with only text is a value.
    private static func node(_ element: Element) -> DataNode {
        let entries = element.entries
        guard let first = entries.first else { return .value("", bare: false) }
        guard element.attributes == 0 else { return .group(entries) }
        if entries.count == 1, first.name.isEmpty { return first.node }
        if entries.count > 1, !first.name.isEmpty, entries.allSatisfy({ $0.name == first.name }) {
            return .items(entries.map(\.node), of: first.name)
        }
        return .group(entries)
    }
}

private struct YamlReader {
    private static let entry = CodeShape(#"^("(?:[^"\\])*"|'[^']*'|[^\s"'\[\]{}&*!|>%@,?:#-][^:#]*?)\s*:(?:\s+(.*))?$"#)
    private static let list = CodeShape(#"^\[([^\[\]{}"'#:&*!]*)\]$"#)
    private static let comment = CodeShape(#"(?:^|\s)#.*$"#)
    private static let maxDepth = 100
    private var lines: [(indent: Int, text: String)] = []
    private var at = 0

    init?(_ source: String) {
        for (i, raw) in source.components(separatedBy: "\n").enumerated() {
            let text = trimmedLine(raw)
            if text.isEmpty || text.hasPrefix("#") || (text == "---" && lines.isEmpty) { continue }
            let indent = raw.prefix { $0 == " " }.count
            if raw.dropFirst(indent).first == "\t" || text == "---" || text == "..." || i > 20_000 { return nil }
            lines.append((indent, text))
        }
        if lines.isEmpty { return nil }
    }

    mutating func read() -> DataNode? {
        guard let node = block(depth: 0), at == lines.count else { return nil }
        return node
    }

    private static func isItem(_ text: String) -> Bool { text == "-" || text.hasPrefix("- ") }

    private mutating func block(depth: Int) -> DataNode? {
        guard at < lines.count, depth <= Self.maxDepth else { return nil }
        let indent = lines[at].indent
        if Self.isItem(lines[at].text) {
            var items: [DataNode] = []
            while at < lines.count, lines[at].indent == indent, Self.isItem(lines[at].text) {
                guard let item = item(indent: indent, depth: depth) else { return nil }
                items.append(item)
            }
            return at < lines.count && lines[at].indent > indent ? nil : .items(items, of: nil)
        }
        var entries: [DataNode.Entry] = []
        while at < lines.count, lines[at].indent == indent {
            guard let found = Self.entry.find(lines[at].text), let name = Self.value(found[1] ?? "") else { return nil }
            at += 1
            let rest = Self.comment.replacing(found[2] ?? "", with: "")
            guard case .value(let name, _) = name, let node = rest.isEmpty ? nested(indent: indent, depth: depth) : Self.value(rest) else { return nil }
            entries.append(.init(name: name, node: node))
        }
        return at < lines.count && lines[at].indent > indent ? nil : .group(entries)
    }

    /// What comes under a name: a deeper block, a list that starts at the name's own column, or nothing.
    private mutating func nested(indent: Int, depth: Int) -> DataNode? {
        guard at < lines.count else { return .value("", bare: true) }
        let next = lines[at]
        return next.indent > indent || (next.indent == indent && Self.isItem(next.text)) ? block(depth: depth + 1) : .value("", bare: true)
    }

    private mutating func item(indent: Int, depth: Int) -> DataNode? {
        let after = lines[at].text.dropFirst(), text = trimmedLine(String(after))
        if text.isEmpty {
            at += 1
            return at < lines.count && lines[at].indent > indent ? block(depth: depth + 1) : .value("", bare: true)
        }
        if Self.isItem(text) || Self.entry.isIn(text) {
            lines[at] = (indent + 1 + after.prefix { $0 == " " }.count, text)
            return block(depth: depth + 1)
        }
        at += 1
        return Self.value(Self.comment.replacing(text, with: ""))
    }

    /// One value of one line; nil for what this reader leaves as code.
    private static func value(_ written: String) -> DataNode? {
        let text = trimmedLine(written)
        guard let first = text.first else { return .value("", bare: true) }
        if first == "\"" || first == "'" {
            guard text.count >= 2, text.last == first else { return nil }
            let inside = String(text.dropFirst().dropLast())
            return inside.contains(first) || (first == "\"" && inside.contains("\\")) ? nil : .value(inside, bare: false)
        }
        if text == "{}" { return .group([]) }
        if first == "[" {
            guard let inside = list.find(text)?[1] else { return nil }
            return .items(isBlankLine(inside) ? [] : inside.components(separatedBy: ",").map { .value(trimmedLine($0), bare: true) }, of: nil)
        }
        if "|>&*!%@`{}],?".contains(first) || text.contains(": ") || text.hasSuffix(":") { return nil }
        return .value(text, bare: true)
    }
}
