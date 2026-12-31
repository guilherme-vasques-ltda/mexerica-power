import Foundation

/// Reads and indents HTML and XML.
enum MarkupShape {
    private static let void = codeWords("area base br col embed hr img input link meta source track wbr")
    private static let inline = codeWords("a abbr b bdi bdo cite code del dfn em i ins kbd label mark q s samp small span strong sub sup time u var")
    private static let page = codeWords("html head body script style svg")
    private static let layout = codeWords("article aside button div fieldset footer form header input label link main meta nav ol section select template textarea ul")
    private static let html = void.union(inline).union(page).union(layout).union(codeWords("audio blockquote canvas caption center colgroup datalist dd details dialog dl dt figcaption figure font h1 h2 h3 h4 h5 h6 iframe legend li noscript object optgroup option p picture pre progress summary table tbody td tfoot th thead title tr video"))
    /// Their text is not markup, and its space counts.
    private static let raw = codeWords("script style pre textarea")
    private static let tagName = CodeShape(#"^[A-Za-z][\w:.-]*"#)
    private static let codeAttribute = CodeShape(#"\s(?:class|id|on[a-z]+|data-[\w-]+|type|name|for|action)\s*="#)
    private static let declaredKind = CodeShape(#"^<(?:\?xml|!doctype)\b"#, .caseInsensitive)
    private static let nextElement = CodeShape(#"^[ \t]*\r?\n?[ \t]*(?=<[A-Za-z!])"#)
    private static let written = CodeShape(#"\*\*|\]\("#)
    private static let declarations = [("<!--", "-->"), ("<![CDATA[", "]]>"), ("<?xml", "?>"), ("<!", ">")]
    private static let angle = UInt16(60)
    private static let nameLimit = 200

    private struct Tag { let name: String, end: Int, close: Bool, alone: Bool, attributes: Range<Int> }

    private static func readTag(_ text: CodeUnits, _ start: Int) -> Tag? {
        let close = text.at(start + 1) == "/"
        let nameAt = start + (close ? 2 : 1)
        guard nameAt < text.count, let name = tagName.find(text.text(nameAt, min(text.count, nameAt + nameLimit)))?[0] else { return nil }
        let from = nameAt + name.utf16.count
        var quote: Character?
        for i in from..<max(from, text.count) {
            guard let char = text.at(i) else { continue }
            if let open = quote {
                if char == open { quote = nil }
            } else if char == "\"" || char == "'" {
                quote = char
            } else if char == "<" {
                return nil
            } else if char == ">" {
                return Tag(name: name, end: i + 1, close: close, alone: text.at(i - 1) == "/", attributes: from..<i)
            }
        }
        return nil
    }

    /// After a comment, declaration or CDATA; 0 when `start` opens none, -1 when it never closes.
    private static func afterDeclaration(_ text: CodeUnits, _ start: Int) -> Int {
        guard text.at(start + 1) == "!" || text.at(start + 1) == "?",
              let (_, close) = declarations.first(where: { text.starts(with: $0.0, at: start) }) else { return 0 }
        return text.first(close, from: start).map { $0 + close.utf16.count } ?? -1
    }

    /// Reads the balanced elements from `start`. A language comes back only for what is surely source: the
    /// simple HTML a reply may use to lay out its text (details, a table, a centred image) stays as it is.
    static func scan(_ text: CodeUnits, _ start: Int) -> (end: Int, language: String?) {
        var open: [String] = [], names: Set<String> = []
        let declared = declaredKind.find(text.text(start, min(text.count, start + 12)))?[0]?.lowercased()
        var count = 0, depth = 0, done = -1, at = start
        var marked = false, prose = false
        while at < text.count {
            if open.isEmpty, done >= 0 {
                // Another element may follow, on the next line at most.
                guard let gap = nextElement.find(text.text(at, min(text.count, at + 200)))?[0] else { break }
                at += gap.utf16.count
            }
            guard let next = text[at...].firstIndex(of: angle) else { break }
            if open.isEmpty, !text.isBlank(at, next) { break }
            prose = prose || next - at > 200 || (next > at && written.isIn(text.text(at, next)))
            let skipped = afterDeclaration(text, next)
            if skipped < 0 { break }
            if skipped > 0 { at = skipped; continue }
            guard let tag = readTag(text, next) else {
                if open.isEmpty { break }
                at = next + 1
                continue
            }
            let lower = tag.name.lowercased()
            let name = html.contains(lower) ? lower : tag.name
            at = tag.end
            if tag.close {
                if open.popLast() != name { return (max(at, done), nil) }
            } else {
                count += 1
                names.insert(name)
                marked = marked || codeAttribute.isIn(text.text(tag.attributes.lowerBound, tag.attributes.upperBound))
                if !tag.alone, !void.contains(name) {
                    open.append(name)
                    depth = max(depth, open.count)
                    if raw.contains(name) {
                        guard let close = text.first("</" + tag.name, from: at) else { break }
                        at = close
                    }
                }
            }
            if open.isEmpty { done = at }
        }
        if done < 0 { return (text.count, nil) }
        if !open.isEmpty { return (done, nil) }
        if let declared { return (done, declared.contains("xml") ? "xml" : "html") }
        if !names.isDisjoint(with: page) { return (done, "html") }
        let known = names.intersection(html).count
        // Tags around written text are a reply's own layout.
        if known == 0, count >= 3, depth >= 2, !prose { return (done, "xml") }
        if known == names.count, count >= 2, marked, !names.isDisjoint(with: layout) { return (done, "html") }
        return (done, nil)
    }

    /// Adds lines only between two tags that touch, never beside text or inline tags.
    static func indented(_ source: String, _ language: String) -> String {
        let text = CodeUnits(of: source), isHtml = language == "html"
        var out: CodeUnits = [], depth = 0, at = 0
        var last: Tag?
        while at < text.count, let next = text[at...].firstIndex(of: angle) {
            let skipped = afterDeclaration(text, next)
            let tag = skipped == 0 ? readTag(text, next) : nil
            if skipped < 0 || (skipped == 0 && tag == nil) { break }
            let name = tag?.name.lowercased() ?? ""
            let empty = tag?.close == true && last.map { !$0.close && !$0.alone && $0.name == tag?.name } == true
            let beside = isHtml && (inline.contains(name) || inline.contains(last?.name.lowercased() ?? ""))
            if tag?.close == true { depth = max(0, depth - 1) }
            out += text[at..<next]
            if next == at, at > 0, !empty, !beside {
                out.append(10)
                out += repeatElement(32, count: 2 * depth)
            }
            at = tag?.end ?? skipped
            out += text[next..<at]
            last = tag
            guard let tag, !tag.close, !tag.alone, !(isHtml && void.contains(name)) else { continue }
            depth += 1
            guard isHtml, raw.contains(name) else { continue }
            guard let close = text.first("</" + tag.name, from: at) else { break }
            out += text[at..<close]
            at = close
            depth -= 1
            guard let end = readTag(text, at) else { break }
            out += text[at..<end.end]
            at = end.end
            last = end
        }
        out += text[at...]
        return out.text(0, out.count)
    }
}
