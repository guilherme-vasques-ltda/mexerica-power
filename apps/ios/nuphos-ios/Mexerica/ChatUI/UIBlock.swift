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

/// What the chat shows for a block: the card this app draws, or its Markdown fallback.
enum UIBlock: Equatable, Sendable {
    case card(InfoCard)
    case fallback(String)

    static let fence = "mexerica-ui"
    private static let maxFallback = 8_000
    private static let envelope: Set<String> = ["v", "type", "props", "fallback"]
    private static let propKeys: Set<String> = ["title", "subtitle", "stats", "source", "asOf"]
    private static let statKeys: Set<String> = ["label", "value", "unit", "delta"]
    private static let deltaKeys: Set<String> = ["value", "direction", "good"]

    /// The block is validated again here against the catalog's limits; only an `info-card` is drawn.
    /// Any other block, or an invalid one, shows the fallback the server stored.
    static func resolve(_ value: JSONValue?) -> UIBlock? {
        if let card = infoCard(value) { return .card(card) }
        guard let fallback = value?["fallback"]?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines),
              !fallback.isEmpty else { return nil }
        return .fallback(String(fallback.prefix(maxFallback)))
    }

    static func fromFence(_ code: String) -> UIBlock? { resolve(JSONValue.parse(code)) }

    /// A finished `render_ui` call's block; nil keeps the usual tool row.
    init?(tool part: ChatPart.ToolPart) {
        guard part.toolName == "render_ui" || part.toolName.hasSuffix("__render_ui"),
              part.state == .outputAvailable, var output = part.output?.objectValue else { return nil }
        output.removeValue(forKey: "label")
        guard let block = Self.resolve(.object(output)) else { return nil }
        self = block
    }

    static func infoCard(_ value: JSONValue?) -> InfoCard? {
        guard let block = value?.objectValue, Set(block.keys).isSubset(of: envelope),
              block["v"]?.numberValue == 1, block["type"]?.stringValue == "info-card" else { return nil }
        if let fallback = block["fallback"] {
            guard let text = fallback.stringValue, text.utf16.count <= maxFallback else { return nil }
        }
        guard let props = block["props"]?.objectValue, Set(props.keys).isSubset(of: propKeys),
              let stats = props["stats"]?.arrayValue, (1...6).contains(stats.count),
              let title = text(props["title"], max: 120) else { return nil }
        var parsed: [InfoCard.Stat] = []
        for value in stats {
            guard let stat = stat(value) else { return nil }
            parsed.append(stat)
        }
        guard let subtitle = optional(props["subtitle"], max: 500),
              let source = optional(props["source"], max: 120),
              let asOf = optional(props["asOf"], max: 40, min: 10) else { return nil }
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

    /// Lengths count UTF-16 units, as the catalog's Zod schema does.
    private static func text(_ value: JSONValue?, max: Int, min: Int = 1) -> String? {
        guard let string = value?.stringValue, (min...max).contains(string.utf16.count) else { return nil }
        return string
    }

    /// `.some(nil)` when absent, `.some(text)` when valid, nil when present but invalid.
    private static func optional(_ value: JSONValue?, max: Int, min: Int = 1) -> String?? {
        guard let value else { return .some(nil) }
        guard let string = text(value, max: max, min: min) else { return nil }
        return .some(string)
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
