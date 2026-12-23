import SwiftUI
import WidgetKit

// The small widget made for the CarPlay Dashboard: one face, one number and what it means. Never a
// Bot's post, a conversation's title or what a request asks, because it is seen at the wheel.

struct CarEntry: TimelineEntry {
    let date: Date
    /// Nil when signed out.
    let snapshot: BotWidgetSnapshot?
}

/// Each reload lists the Bots again, as the Home Screen widgets do, with the snapshot file as the fallback.
struct CarProvider: TimelineProvider {
    func placeholder(in context: Context) -> CarEntry {
        CarEntry(date: .now, snapshot: BotWidgetSnapshot(bots: WidgetBot.samples))
    }

    func getSnapshot(in context: Context, completion: @escaping (CarEntry) -> Void) {
        completion(context.isPreview ? placeholder(in: context) : CarEntry(date: .now, snapshot: BotWidgetSnapshot.load()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<CarEntry>) -> Void) {
        Task {
            let entry = CarEntry(date: .now, snapshot: await BotWidgetFeed.snapshot())
            completion(Timeline(entries: [entry], policy: .after(.now.addingTimeInterval(30 * 60))))
        }
    }
}

struct BotCarWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: BotWidgetSnapshot.kinds[3], provider: CarProvider()) { entry in
            BotCarWidgetView(entry: entry)
        }
        .configurationDisplayName("In the car")
        .description("Which Bot needs you, by face and name. Made for the CarPlay Dashboard. No messages.")
        .supportedFamilies([.systemSmall])
    }
}

struct BotCarWidgetView: View {
    let entry: CarEntry
    @Environment(\.redactionReasons) private var redaction

    var body: some View {
        Group {
            if let snapshot = entry.snapshot {
                card(snapshot)
            } else {
                Text("Sign in to Mexerica").font(.headline).foregroundStyle(Theme.heading)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomLeading)
            }
        }
        .containerBackground(Theme.widgetCard, for: .widget)
    }

    private func card(_ snapshot: BotWidgetSnapshot) -> some View {
        let summary = BotWidgetLockSummary(states: snapshot.bots.map(\.state.rawValue))
        let bot = snapshot.carBot
        let count = bot?.state == .waiting ? summary.waiting : summary.running
        // Locked, only the count and what it means are left, as on the Lock Screen.
        let name = WidgetText.shielded(redaction) ? nil : bot?.name
        let state = bot == nil ? String(localized: "All caught up") : StatusText.headline(summary)
        return VStack(alignment: .leading, spacing: 2) {
            HStack(alignment: .center) {
                if let bot { WidgetFace(bot: bot, size: 52) }
                Spacer(minLength: 4)
                if bot != nil {
                    Text(verbatim: "\(count)")
                        .font(.system(size: 40, weight: .semibold, design: .rounded))
                        .foregroundStyle(bot?.state == .waiting ? Theme.unread : Theme.heading)
                        .minimumScaleFactor(0.6)
                        .lineLimit(1)
                        .widgetAccentable()
                }
            }
            Spacer(minLength: 4)
            if let name {
                Text(verbatim: name).font(.headline).foregroundStyle(Theme.heading).lineLimit(1).privacySensitive()
            }
            Text(state).font(.subheadline).foregroundStyle(Theme.body).lineLimit(2)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: [name, state].compactMap { $0 }.joined(separator: ", ")))
        .widgetURL(bot?.link ?? SessionLink.conversations)
    }
}
