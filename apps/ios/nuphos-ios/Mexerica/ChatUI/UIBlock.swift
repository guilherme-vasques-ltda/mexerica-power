import Foundation

/// `info-card@1` from `packages/chat-ui` (MEP-1106): a title and up to six headline numbers.
struct InfoCard: Equatable, Sendable {
    enum Direction: String, Sendable { case up, down, flat }
    enum Tone: Sendable { case good, bad, neutral }

    struct Delta: Equatable, Sendable {
        var value: String
        var direction: Direction
        var good: Direction?

        var tone: Tone {
            guard direction != .flat, let good else { return .neutral }
            return direction == good ? .good : .bad
        }
    }

    struct Stat: Equatable, Sendable {
        var label: String
        var value: JSONValue
        var unit: String?
        var delta: Delta?
    }

    var title: String
    var subtitle: String?
    var stats: [Stat]
    var source: String?
    var asOf: String?
}

/// What the chat shows for a block: a card this app draws, or its Markdown fallback.
enum UIBlock: Equatable, Sendable {
    case card(InfoCard)
    case draft(MessageDraft)
    case statusList(StatusList)
    case fallback(String)

    static let fence = "mexerica-ui"
    private static let maxFallback = 8_000
    static let maxBlockBytes = 64 * 1024
    static let maxBlocksPerMessage = 10
    private static let fenceBlock = try! NSRegularExpression(
        pattern: "^(`{3,}|~{3,})\(fence)[ \\t]*\\r?\\n([\\s\\S]*?)\\r?\\n\\1[ \\t]*$", options: [.anchorsMatchLines])
    private static let isoDate = try! NSRegularExpression(
        pattern: #"^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-](\d{2}):(\d{2})))?$"#)
    private static let envelope: Set<String> = ["v", "type", "props", "fallback"]
    private static let propKeys: Set<String> = ["title", "subtitle", "stats", "source", "asOf"]
    private static let statKeys: Set<String> = ["label", "value", "unit", "delta"]
    private static let deltaKeys: Set<String> = ["value", "direction", "good"]

    /// The block is validated again here against the catalog's limits; only the blocks in
    /// `MexericaUICatalog` are drawn. Any other block, or an invalid one, shows the fallback the server stored.
    static func resolve(_ value: JSONValue?) -> UIBlock? {
        if let card = infoCard(value) { return .card(card) }
        if let draft = MessageDraft(value) { return .draft(draft) }
        if let list = StatusList(value) { return .statusList(list) }
        guard let fallback = value?["fallback"]?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines),
              !fallback.isEmpty else { return nil }
        return .fallback(String(fallback.prefix(maxFallback)))
    }

    static func fromFence(_ code: String) -> UIBlock? {
        code.utf8.count > maxBlockBytes ? nil : resolve(JSONValue.parse(code))
    }

    /// A Bot message's parts with the server's per-message cap applied again, for a message still
    /// streaming or from an older server: past `maxBlocksPerMessage` cards, each block shows its
    /// fallback instead.
    static func capped(_ parts: [ChatPart]) -> [ChatPart] {
        var drawn = 0
        func admit(_ block: UIBlock?) -> Bool {
            switch block {
            case .none, .fallback: return true
            case .card, .draft, .statusList: drawn += 1
            }
            return drawn <= maxBlocksPerMessage
        }
        func fallback(_ value: JSONValue?) -> String {
            let text = value?["fallback"]?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            return String(text.prefix(maxFallback))
        }
        return parts.map { part in
            switch part {
            case .text(var text) where text.text.contains(fence):
                let source = text.text as NSString
                var result = ""
                var last = 0
                for match in fenceBlock.matches(in: text.text, range: NSRange(location: 0, length: source.length)) {
                    let code = source.substring(with: match.range(at: 2))
                    guard !admit(fromFence(code)) else { continue }
                    result += source.substring(with: NSRange(location: last, length: match.range.location - last))
                    result += fallback(JSONValue.parse(code))
                    last = NSMaxRange(match.range)
                }
                guard last > 0 else { return part }
                text.text = result + source.substring(from: last)
                return .text(text)
            case .tool(var tool) where !admit(UIBlock(tool: tool)):
                let shown = fallback(tool.output)
                tool.output = shown.isEmpty ? nil : .object(["fallback": .string(shown)])
                return .tool(tool)
            default:
                return part
            }
        }
    }

    /// A finished `render_ui` call's block; nil keeps the usual tool row.
    init?(tool part: ChatPart.ToolPart) {
        guard part.toolName == "render_ui" || part.toolName.hasSuffix("__render_ui"),
              part.state == .outputAvailable, var output = part.output?.objectValue else { return nil }
        output.removeValue(forKey: "label")
        guard let block = Self.resolve(.object(output)) else { return nil }
        self = block
    }

    /// The props of a block of `type` in a valid envelope, with no key the catalog does not know.
    static func props(of value: JSONValue?, type: String, keys: Set<String>) -> [String: JSONValue]? {
        guard let block = value?.objectValue, Set(block.keys).isSubset(of: envelope),
              block["v"]?.numberValue == 1, block["type"]?.stringValue == type else { return nil }
        if let fallback = block["fallback"] {
            guard let text = fallback.stringValue, text.utf16.count <= maxFallback else { return nil }
        }
        guard let props = block["props"]?.objectValue, Set(props.keys).isSubset(of: keys) else { return nil }
        return props
    }

    static func infoCard(_ value: JSONValue?) -> InfoCard? {
        guard let props = props(of: value, type: "info-card", keys: propKeys),
              let stats = props["stats"]?.arrayValue, (1...6).contains(stats.count),
              let title = text(props["title"], max: 120) else { return nil }
        var parsed: [InfoCard.Stat] = []
        for value in stats {
            guard let stat = stat(value) else { return nil }
            parsed.append(stat)
        }
        guard let subtitle = optional(props["subtitle"], max: 500),
              let source = optional(props["source"], max: 120),
              let asOf = Self.asOf(props["asOf"]) else { return nil }
        return InfoCard(title: title, subtitle: subtitle, stats: parsed, source: source, asOf: asOf)
    }

    private static func stat(_ value: JSONValue) -> InfoCard.Stat? {
        guard let stat = value.objectValue, Set(stat.keys).isSubset(of: statKeys),
              let label = text(stat["label"], max: 120), let shown = stat["value"] else { return nil }
        if let number = shown.numberValue { guard number.isFinite else { return nil } }
        else if text(shown, max: 80) == nil { return nil }
        guard let unit = optional(stat["unit"], max: 24) else { return nil }
        var delta: InfoCard.Delta?
        if let raw = stat["delta"] {
            guard let parsed = Self.delta(raw) else { return nil }
            delta = parsed
        }
        return InfoCard.Stat(label: label, value: shown, unit: unit, delta: delta)
    }

    private static func delta(_ value: JSONValue) -> InfoCard.Delta? {
        guard let delta = value.objectValue, Set(delta.keys).isSubset(of: deltaKeys),
              let shown = text(delta["value"], max: 32),
              let direction = delta["direction"]?.stringValue.flatMap(InfoCard.Direction.init(rawValue:)) else { return nil }
        var good: InfoCard.Direction?
        if let raw = delta["good"] {
            guard let parsed = raw.stringValue.flatMap(InfoCard.Direction.init(rawValue:)), parsed != .flat else { return nil }
            good = parsed
        }
        return InfoCard.Delta(value: shown, direction: direction, good: good)
    }

    /// Trimmed before it is measured, as the catalog does; blank is invalid. Lengths count UTF-16
    /// units, as the catalog's Zod schema does.
    static func text(_ value: JSONValue?, max: Int) -> String? {
        guard let string = value?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines),
              (1...max).contains(string.utf16.count) else { return nil }
        return string
    }

    /// `.some(nil)` when absent, `.some(text)` when valid, nil when present but invalid.
    static func optional(_ value: JSONValue?, max: Int, read: (JSONValue?, Int) -> String? = { text($0, max: $1) }) -> String?? {
        guard let value else { return .some(nil) }
        guard let string = read(value, max) else { return nil }
        return .some(string)
    }

    /// An ISO 8601 date (`YYYY-MM-DD`) or a timestamp with its zone, as the catalog accepts.
    private static func asOf(_ value: JSONValue?) -> String?? {
        guard let value else { return .some(nil) }
        guard let raw = value.stringValue, (10...40).contains(raw.utf16.count),
              let match = isoDate.firstMatch(in: raw, range: NSRange(location: 0, length: raw.utf16.count)) else { return nil }
        let n = (0..<match.numberOfRanges).map { index -> Int? in
            let range = match.range(at: index)
            return range.location == NSNotFound ? nil : Int((raw as NSString).substring(with: range))
        }
        guard (1...12).contains(n[2] ?? 0), (1...31).contains(n[3] ?? 0) else { return nil }
        guard let hour = n[4] else { return .some(raw) }
        let minute = n[5] ?? -1, second = n[6] ?? 0, fraction = n[7] ?? 0
        let midnight = hour == 24 && minute == 0 && second == 0 && fraction == 0
        guard (0...23).contains(hour) || midnight, (0...59).contains(minute), (0...59).contains(second),
              (0...23).contains(n[9] ?? 0), (0...59).contains(n[10] ?? 0) else { return nil }
        return .some(raw)
    }
}

/// A Bot's text split at its top-level `mexerica-ui` fences, so each one draws as its block.
enum MexericaUIBlocks {
    enum Segment: Equatable, Sendable {
        case markdown(String)
        case block(UIBlock)
    }

    static func segments(of text: String) -> [Segment] {
        guard text.contains(UIBlock.fence) else { return [.markdown(text)] }
        var segments: [Segment] = []
        var prose: [Substring] = []
        var fence: (mark: Character, run: Int)?
        var other: (mark: Character, run: Int)?
        var body: [Substring] = []
        var opener: Substring = ""
        func flush() {
            let chunk = prose.joined(separator: "\n")
            if !chunk.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { segments.append(.markdown(chunk)) }
            prose = []
        }
        for line in text.split(separator: "\n", omittingEmptySubsequences: false) {
            let trimmed = line.trimmingCharacters(in: .whitespaces)
            let mark = trimmed.first.flatMap { $0 == "`" || $0 == "~" ? $0 : nil }
            let run = mark.map { m in trimmed.prefix { $0 == m }.count } ?? 0
            if let open = fence {
                if mark == open.mark, run >= open.run, trimmed.allSatisfy({ $0 == open.mark }) {
                    let code = body.joined(separator: "\n")
                    if let block = UIBlock.fromFence(code) {
                        flush()
                        segments.append(.block(block))
                    } else {
                        prose.append(opener)
                        prose.append(contentsOf: body)
                        prose.append(line)
                    }
                    fence = nil
                    body = []
                } else {
                    body.append(line)
                }
                continue
            }
            if let open = other {
                if mark == open.mark, run >= open.run, trimmed.allSatisfy({ $0 == open.mark }) { other = nil }
                prose.append(line)
                continue
            }
            if let mark, run >= 3 {
                if trimmed.dropFirst(run).trimmingCharacters(in: .whitespaces) == UIBlock.fence {
                    fence = (mark, run)
                    opener = line
                    continue
                }
                other = (mark, run)
            }
            prose.append(line)
        }
        flush()
        return segments.isEmpty ? [.markdown("")] : segments
    }
}
