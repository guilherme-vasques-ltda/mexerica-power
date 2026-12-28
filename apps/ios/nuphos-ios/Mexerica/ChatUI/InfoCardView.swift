import SwiftUI

/// A block in a Bot's reply (MEP-1106): the card this app draws, or its Markdown fallback.
struct UIBlockView: View {
    let block: UIBlock
    var onLink: ((URL) -> Void)?

    var body: some View {
        switch block {
        case .card(let card): InfoCardView(card: card)
        case .draft(let draft): MessageDraftView(draft: draft)
        case .statusList(let list): StatusListView(list: list)
        case .fallback(let markdown): AssistantMarkdown(text: markdown, onLink: onLink, drawsBlocks: false)
        }
    }
}

struct InfoCardView: View {
    let card: InfoCard
    @Environment(\.locale) private var locale
    @Environment(\.dynamicTypeSize) private var textSize
    @ScaledMetric(relativeTo: .title2) private var columnWidth: CGFloat = 130

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(card.title).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.heading)
                if let subtitle = card.subtitle {
                    Text(subtitle).font(.footnote).foregroundStyle(Theme.muted)
                }
            }
            .accessibilityElement(children: .combine)
            .accessibilityAddTraits(.isHeader)
            let size: GridItem.Size = textSize.isAccessibilitySize ? .flexible() : .adaptive(minimum: columnWidth)
            LazyVGrid(columns: [GridItem(size, alignment: .topLeading)], alignment: .leading, spacing: Theme.Space.medium) {
                ForEach(Array(card.stats.enumerated()), id: \.offset) { _, stat in
                    StatView(stat: stat, locale: locale)
                }
            }
            let footer = [card.source, card.asOf.map { InfoCardFormat.asOf($0, locale: locale) }].compactMap { $0 }
            if !footer.isEmpty {
                Text(footer.joined(separator: " · ")).font(.caption).foregroundStyle(Theme.muted)
            }
        }
        .replyCard()
        .accessibilityIdentifier("chat.infoCard")
    }
}

private struct StatView: View {
    let stat: InfoCard.Stat
    let locale: Locale

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(stat.label).font(.footnote).foregroundStyle(Theme.muted)
            let value = Text(InfoCardFormat.value(stat.value, locale: locale))
                .font(.title2.weight(.semibold).monospacedDigit()).foregroundStyle(Theme.heading)
            if let unit = stat.unit {
                let suffix = Text(unit).font(.footnote).foregroundStyle(Theme.muted)
                ViewThatFits(in: .horizontal) {
                    HStack(alignment: .firstTextBaseline, spacing: 4) { value; suffix }
                    VStack(alignment: .leading, spacing: 2) { value; suffix }
                }
            } else {
                value
            }
            if let delta = stat.delta { DeltaBadge(delta: delta) }
        }
        .accessibilityElement(children: .combine)
    }
}

private struct DeltaBadge: View {
    let delta: InfoCard.Delta

    var body: some View {
        HStack(spacing: 2) {
            Image(systemName: symbol).font(.caption2.weight(.semibold)).accessibilityHidden(true)
            Text(delta.value).font(.caption.weight(.medium))
        }
        .foregroundStyle(color)
        .accessibilityLabel(Text("\(said) \(delta.value)"))
    }

    private var symbol: String {
        switch delta.direction {
        case .up: "arrow.up"
        case .down: "arrow.down"
        case .flat: "arrow.right"
        }
    }

    private var said: String {
        switch delta.direction {
        case .up: String(localized: "Up", comment: "A headline number rose")
        case .down: String(localized: "Down", comment: "A headline number fell")
        case .flat: String(localized: "No change", comment: "A headline number stayed the same")
        }
    }

    private var color: Color {
        switch delta.tone {
        case .good: Theme.success
        case .bad: Theme.attention
        case .neutral: Theme.muted
        }
    }
}

/// Numbers and dates in the app's language; text the Bot wrote stays as it wrote it.
enum InfoCardFormat {
    static func value(_ value: JSONValue, locale: Locale) -> String {
        guard let number = value.numberValue else { return value.stringValue ?? "" }
        return number.formatted(.number.precision(.fractionLength(0...2)).locale(locale))
    }

    static func asOf(_ value: String, locale: Locale, timeZone: TimeZone = .current) -> String {
        var style = Date.FormatStyle(date: .abbreviated, time: .omitted).locale(locale)
        if value.count == 10, let day = try? Date(value, strategy: .iso8601.year().month().day()) {
            style.timeZone = TimeZone(identifier: "UTC")!
            return day.formatted(style)
        }
        if let date = try? Date(value, strategy: .iso8601) {
            style.timeZone = timeZone
            return date.formatted(style)
        }
        return value
    }
}
