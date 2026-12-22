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
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 130), alignment: .topLeading)], alignment: .leading, spacing: 12) {
                ForEach(Array(card.stats.enumerated()), id: \.offset) { _, stat in
                    StatView(stat: stat, locale: locale)
                }
            }
            let footer = [card.source, card.asOf.map { InfoCardFormat.asOf($0, locale: locale) }].compactMap { $0 }
            if !footer.isEmpty {
                Text(footer.joined(separator: " · ")).font(.caption).foregroundStyle(Theme.muted)
            }
        }
        .padding(16)
        .frame(maxWidth: 520, alignment: .leading)
        .background(Theme.raised, in: RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(Theme.outline))
        .accessibilityIdentifier("chat.infoCard")
    }
}

private struct StatView: View {
    let stat: InfoCard.Stat
    let locale: Locale

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(stat.label).font(.footnote).foregroundStyle(Theme.muted)
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                Text(InfoCardFormat.value(stat.value, locale: locale)).font(.title2.weight(.bold)).foregroundStyle(Theme.heading)
                if let unit = stat.unit {
                    Text(unit).font(.footnote).foregroundStyle(Theme.muted)
                }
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
