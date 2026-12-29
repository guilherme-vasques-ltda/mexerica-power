// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import AppIntents
import SwiftUI
import WidgetKit

// Home Screen widgets that show what the viewer's Bots just posted (#5803), and a Lock Screen
// widget that shows only how many Bots need the viewer, run or have something new: a locked phone
// never shows a Bot's name, face or post. They read only `BotWidgetSnapshot`, which the app and
// pushes keep current, and each reload lists the Bots first (#6057).

typealias WidgetBot = BotWidgetSnapshot.Bot

// MARK: - Configuration

struct BotEntity: AppEntity {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Bot"
    static let defaultQuery = BotQuery()

    let id: String
    let name: String
    let avatar: String?

    init(_ bot: WidgetBot) {
        id = bot.id
        name = bot.name
        avatar = bot.avatar
    }

    var displayRepresentation: DisplayRepresentation {
        let image = avatar.flatMap(BotAvatars.asset(named:)).map { DisplayRepresentation.Image(named: $0) }
        return DisplayRepresentation(title: LocalizedStringResource(stringLiteral: name), image: image)
    }
}

/// The Bots the app last listed, most recently active first.
struct BotQuery: EntityQuery {
    func entities(for identifiers: [BotEntity.ID]) async throws -> [BotEntity] {
        let bots = BotWidgetSnapshot.load()?.bots ?? []
        return identifiers.compactMap { id in bots.first { $0.id == id }.map(BotEntity.init) }
    }

    func suggestedEntities() async throws -> [BotEntity] {
        (BotWidgetSnapshot.load()?.recent ?? []).map(BotEntity.init)
    }
}

struct BotIntent: WidgetConfigurationIntent {
    static let title: LocalizedStringResource = "Bot"
    static let description = IntentDescription("Leave empty to show the Bot that needs you.")

    @Parameter(title: "Bot")
    var bot: BotEntity?
}

struct BotsIntent: WidgetConfigurationIntent {
    static let title: LocalizedStringResource = "Bots"
    static let description = IntentDescription("Leave empty to show the Bots that need you first.")

    @Parameter(title: "Bots", size: 3)
    var bots: [BotEntity]?
}

// MARK: - Timeline

struct BotEntry: TimelineEntry {
    enum Content {
        case signedOut, noBots, missing
        case bot(WidgetBot)
        case caughtUp([WidgetBot])
        case bots([WidgetBot])
    }

    let date: Date
    let content: Content
}

/// One entry per reload. Each reload lists the Bots again (#6057), so a force-quit app or a push
/// without an alert cannot leave it stale; the snapshot file is the fallback when that fails.
struct BotProvider: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> BotEntry { BotEntry(date: .now, content: .bot(WidgetBot.samples[0])) }

    func snapshot(for configuration: BotIntent, in context: Context) async -> BotEntry {
        context.isPreview ? placeholder(in: context) : entry(configuration)
    }

    func timeline(for configuration: BotIntent, in context: Context) async -> Timeline<BotEntry> {
        Timeline(entries: [entry(configuration, snapshot: await BotWidgetFeed.snapshot())], policy: .after(.now.addingTimeInterval(30 * 60)))
    }

    /// A picked Bot always, read or not; otherwise the Bot that needs the viewer, or All caught up.
    func entry(_ configuration: BotIntent, snapshot: BotWidgetSnapshot? = BotWidgetSnapshot.load()) -> BotEntry {
        guard let snapshot else { return BotEntry(date: .now, content: .signedOut) }
        guard !snapshot.bots.isEmpty else { return BotEntry(date: .now, content: .noBots) }
        if let picked = configuration.bot {
            let bot = snapshot.bots.first { $0.id == picked.id }
            return BotEntry(date: .now, content: bot.map { .bot($0) } ?? .missing)
        }
        let content: BotEntry.Content = snapshot.automaticBot.map { .bot($0) } ?? .caughtUp(Array(snapshot.recent.prefix(5)))
        return BotEntry(date: .now, content: content)
    }
}

struct BotsProvider: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> BotEntry { BotEntry(date: .now, content: .bots(WidgetBot.samples)) }

    func snapshot(for configuration: BotsIntent, in context: Context) async -> BotEntry {
        context.isPreview ? placeholder(in: context) : entry(configuration)
    }

    func timeline(for configuration: BotsIntent, in context: Context) async -> Timeline<BotEntry> {
        Timeline(entries: [entry(configuration, snapshot: await BotWidgetFeed.snapshot())], policy: .after(.now.addingTimeInterval(30 * 60)))
    }

    /// Picked Bots in the order picked, then the Bots that need the viewer first, three in all.
    func entry(_ configuration: BotsIntent, snapshot: BotWidgetSnapshot? = BotWidgetSnapshot.load()) -> BotEntry {
        guard let snapshot else { return BotEntry(date: .now, content: .signedOut) }
        guard !snapshot.bots.isEmpty else { return BotEntry(date: .now, content: .noBots) }
        return BotEntry(date: .now, content: .bots(snapshot.columns(picked: (configuration.bots ?? []).map(\.id))))
    }
}

// MARK: - Widgets

/// One Bot on the Home Screen (Small). The Lock Screen has BotStatusWidget instead.
struct BotWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: BotWidgetSnapshot.kinds[0], intent: BotIntent.self, provider: BotProvider()) { entry in
            BotWidgetView(entry: entry)
        }
        .configurationDisplayName("Bot")
        .description("A Bot's latest post. Shows the Bot that needs you, or pick one.")
        .supportedFamilies([.systemSmall])
        // A fixed background keeps it out of StandBy and an iPad's Lock Screen: only BotStatusWidget shows there.
        .containerBackgroundRemovable(false)
        .contentMarginsDisabled()
        // It shows a Bot's words, which nobody should read at the wheel: the car has BotCarWidget.
        .disfavoredLocations(Self.notInTheCar, for: [.systemSmall])
    }

    private static var notInTheCar: [WidgetLocation] {
        if #available(iOS 26.0, *) { [.carPlay] } else { [] }
    }
}

/// Three Bots side by side.
struct BotsWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: BotWidgetSnapshot.kinds[1], intent: BotsIntent.self, provider: BotsProvider()) { entry in
            BotsWidgetView(entry: entry)
        }
        .configurationDisplayName("Bots")
        .description("Your Bots' latest posts, the ones that need you first.")
        .supportedFamilies([.systemMedium])
        .containerBackgroundRemovable(false)
        .contentMarginsDisabled()
    }
}

// MARK: - Views

extension WidgetBot {
    var link: URL? { SessionLink.url(teamId: teamId, sessionId: sessionId) }

    /// Fictional Bots for the gallery and the placeholder.
    static let samples = [
        WidgetBot(teamId: "", sessionId: "research", botId: "research", name: "Research Desk", avatar: "16-athena",
                  avatarBackground: "lilac", runtime: nil, lastActiveAt: .now,
                  lastMessage: "Q4 pricing brief is ready: 3 rivals raised prices.", state: .unread),
        WidgetBot(teamId: "", sessionId: "leads", botId: "leads", name: "Lead Scout", avatar: "09-frida",
                  avatarBackground: "peach", runtime: nil, lastActiveAt: .now,
                  lastMessage: "14 new leads at Acme Inc. accounts.", state: .read),
        WidgetBot(teamId: "", sessionId: "release", botId: "release", name: "Release Captain", avatar: "29-amelia-earhart",
                  avatarBackground: "sky", runtime: nil, lastActiveAt: .now,
                  lastMessage: "Ship 2.4 to the App Store today?", state: .waiting),
    ]
}

/// A Bot's character on its tint, or its runtime's mark when faces are turned off.
struct WidgetFace: View {
    let bot: WidgetBot
    let size: CGFloat
    @Environment(\.redactionReasons) private var redaction

    var body: some View {
        let shielded = WidgetText.shielded(redaction)
        Circle()
            .fill(shielded ? Theme.widgetBubble : (bot.avatarBackground.flatMap { BotAvatars.backgrounds[$0] } != nil ? Theme.avatarBackground(bot.avatarBackground) : Color.clear))
            .overlay {
                if shielded {
                    EmptyView()
                } else if BotAvatars.enabled, let asset = bot.avatar.map({ BotAvatars.asset(named: $0) ?? BotAvatars.asset(for: bot.botId) }) {
                    Image(asset).resizable().widgetAccentedRenderingMode(.desaturated)
                        .scaledToFit().padding(size * 0.075)
                } else if let logo = BotAvatars.runtimeMark(bot.runtime) {
                    Image(logo).resizable().widgetAccentedRenderingMode(.desaturated)
                        .scaledToFit().padding(size * 0.25)
                } else if !BotAvatars.brandLogos {
                    Text(verbatim: bot.name.prefix(1).uppercased())
                        .font(.system(size: size * 0.45, weight: .heavy, design: .rounded))
                        .foregroundStyle(Theme.brandAccent)
                }
            }
            .frame(width: size, height: size)
            // A face tells which Bot it is: locked, the system redacts it with the name and the post.
            .privacySensitive()
            .accessibilityHidden(true)
    }
}

/// The Bot's newest post in a white bubble. Locked, the post gives way to what it is.
private struct PostBubble: View {
    let bot: WidgetBot
    let lines: Int
    @Environment(\.redactionReasons) private var redaction

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 4) {
            Text(text)
                .privacySensitive()
                .font(.system(size: 13.5))
                .foregroundStyle(bot.state == .read ? Theme.body : bot.state == .running ? Theme.muted : Theme.heading)
                .lineLimit(lines)
                .multilineTextAlignment(.center)
                .widgetAccentable()
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 6)
        .frame(maxWidth: .infinity)
        .background(Theme.widgetBubble, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        .shadow(color: .black.opacity(0.10), radius: 2, y: 1)
    }

    private var text: String { WidgetText.post(bot, locked: WidgetText.shielded(redaction)) }
}

enum WidgetText {
    /// Locked, a widget shows only state.
    static func shielded(_ redaction: RedactionReasons) -> Bool {
        redaction.contains(.privacy)
    }

    static func status(_ bot: WidgetBot) -> String {
        switch bot.state {
        case .waiting: String(localized: "Needs your input")
        case .running: String(localized: "Working…")
        case .unread: String(localized: "New post")
        case .read: String(localized: "No new posts")
        }
    }

    /// Replies can hold customer data, so a locked device shows only what kind of post it is.
    /// Without a post from the Bot, such as when the viewer wrote last, the bubble says how the Bot is.
    static func post(_ bot: WidgetBot, locked: Bool) -> String {
        (locked || bot.state == .running ? nil : bot.lastMessage) ?? status(bot)
    }

    /// What VoiceOver reads, redacted the same way as the bubble.
    static func label(_ bot: WidgetBot, locked: Bool) -> Text {
        let parts = locked ? [status(bot)] : [bot.name, status(bot), bot.lastMessage].compactMap { $0 }
        return Text(verbatim: parts.joined(separator: ", "))
    }
}

struct BotWidgetView: View {
    let entry: BotEntry
    var body: some View {
        small
    }

    @ViewBuilder
    private var small: some View {
        switch entry.content {
        case .bot(let bot): SmallBot(bot: bot).widgetURL(bot.link)
        case .caughtUp(let bots): CaughtUp(bots: bots)
        case .missing:
            EmptyCard(circles: 1, title: "Bot not found", message: "Touch and hold to pick another Bot.")
        case .signedOut: SignedOut(message: nil)
        default: EmptyCard(circles: 1, title: "No Bots yet", message: nil)
        }
    }
}

struct BotsWidgetView: View {
    let entry: BotEntry
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        switch entry.content {
        case .bots(let bots):
            HStack(spacing: 6) {
                ForEach(bots) { bot in
                    Link(destination: bot.link ?? SessionLink.conversations) { Column(bot: bot) }
                }
            }
            .padding(.horizontal, 8)
            .padding(.vertical, 10)
            .frame(maxWidth: .infinity, alignment: .leading)
            // One step darker than the bubbles.
            .containerBackground(scheme == .dark ? Theme.surface : Theme.canvas, for: .widget)
        case .signedOut:
            SignedOut(message: "Your Bots and their latest posts show up here.")
        default:
            EmptyCard(circles: 3, title: "No Bots yet", message: "Create a Bot in Mexerica to see its latest posts here.")
        }
    }
}

/// Small: the post on top, the Bot's face rising from the bottom edge.
private struct SmallBot: View {
    let bot: WidgetBot
    @Environment(\.redactionReasons) private var redaction

    var body: some View {
        PostBubble(bot: bot, lines: 4)
            .padding(.horizontal, 10)
            .padding(.top, 12)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
            // The face sits under the bubble, a third of it below the edge.
            .background(alignment: .bottom) { WidgetFace(bot: bot, size: 120).offset(y: 40) }
            .clipped()
            .containerBackground(Theme.widgetCard, for: .widget)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(WidgetText.label(bot, locked: WidgetText.shielded(redaction)))
    }
}

/// Medium: one Bot per column, its post over its face, its name below.
private struct Column: View {
    let bot: WidgetBot
    @Environment(\.redactionReasons) private var redaction

    var body: some View {
        VStack(spacing: 4) {
            PostBubble(bot: bot, lines: 3)
                .frame(maxHeight: .infinity, alignment: .bottom)
                .padding(.bottom, -10)
                .zIndex(1)
            WidgetFace(bot: bot, size: 56)
                .overlay(alignment: .bottomTrailing) {
                    if let dot = dot {
                        Circle().fill(dot).frame(width: 10, height: 10)
                            .overlay(Circle().strokeBorder(Theme.widgetBubble, lineWidth: 2))
                            .widgetAccentable()
                    }
                }
            Text(verbatim: WidgetText.shielded(redaction) ? " " : bot.name)
                .privacySensitive()
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(Theme.heading)
                .lineLimit(1)
                .truncationMode(.tail)
        }
        // 112pt as designed, narrower where three would not fit inside the 8pt edges.
        .frame(maxWidth: 112)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(WidgetText.label(bot, locked: WidgetText.shielded(redaction)))
    }

    private var dot: Color? {
        switch bot.state {
        case .waiting, .unread: Theme.unread
        default: nil
        }
    }
}

/// Nothing waits on the viewer: the most recent faces, scattered.
private struct CaughtUp: View {
    let bots: [WidgetBot]
    private static let spots: [(x: CGFloat, y: CGFloat, angle: Double)] = [
        (22, 30, -8), (67, 26, 4), (112, 34, 10), (42, 76, 6), (92, 74, -6),
    ]

    var body: some View {
        ZStack(alignment: .topLeading) {
            ForEach(Array(zip(bots.prefix(5), Self.spots)), id: \.0.id) { bot, spot in
                WidgetFace(bot: bot, size: 36)
                    .rotationEffect(.degrees(spot.angle))
                    .offset(x: spot.x, y: spot.y)
            }
            Text("All caught up")
                .font(.footnote)
                .foregroundStyle(Theme.muted)
                .frame(width: 170)
                .offset(y: 136)
        }
        .frame(width: 170, height: 170, alignment: .topLeading)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .containerBackground(Theme.surface, for: .widget)
        .accessibilityElement(children: .combine)
    }
}

private struct EmptyCard: View {
    let circles: Int
    let title: LocalizedStringKey
    let message: LocalizedStringKey?

    var body: some View {
        VStack(spacing: 6) {
            HStack(spacing: 14) {
                ForEach(0..<circles, id: \.self) { _ in
                    Circle().strokeBorder(Theme.muted, style: StrokeStyle(lineWidth: 1, dash: [3, 3]))
                        .frame(width: circles == 1 ? 56 : 40, height: circles == 1 ? 56 : 40)
                }
            }
            .padding(.bottom, 6)
            .accessibilityHidden(true)
            Text(title).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.heading)
            if let message {
                Text(message).font(.caption).foregroundStyle(Theme.body).multilineTextAlignment(.center)
            }
        }
        .padding(14)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .containerBackground(Theme.surface, for: .widget)
    }
}

private struct SignedOut: View {
    let message: LocalizedStringKey?

    var body: some View {
        VStack(spacing: 8) {
            Text("Sign in to Mexerica").font(.subheadline.weight(.semibold)).foregroundStyle(Theme.heading)
            if let message {
                Text(message).font(.caption).foregroundStyle(Theme.body).multilineTextAlignment(.center)
            }
        }
        .padding(14)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .containerBackground(Theme.surface, for: .widget)
    }
}

// MARK: - Lock Screen

struct StatusEntry: TimelineEntry {
    let date: Date
    /// Nil when signed out.
    let summary: BotWidgetLockSummary?
}

struct StatusProvider: TimelineProvider {
    func placeholder(in context: Context) -> StatusEntry {
        StatusEntry(date: .now, summary: BotWidgetLockSummary(waiting: 1, running: 1, unread: 2))
    }

    func getSnapshot(in context: Context, completion: @escaping (StatusEntry) -> Void) {
        completion(context.isPreview ? placeholder(in: context) : entry())
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<StatusEntry>) -> Void) {
        completion(Timeline(entries: [entry()], policy: .after(.now.addingTimeInterval(30 * 60))))
    }

    func entry() -> StatusEntry {
        let summary = BotWidgetSnapshot.load().map { BotWidgetLockSummary(states: $0.bots.map(\.state.rawValue)) }
        return StatusEntry(date: .now, summary: summary)
    }
}

/// The Lock Screen: counts and state only, never a Bot's name, face or post. Remove it from the
/// Lock Screen to show nothing there at all.
struct BotStatusWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: BotWidgetSnapshot.kinds[2], provider: StatusProvider()) { entry in
            StatusWidgetView(entry: entry)
        }
        .configurationDisplayName("Bots status")
        .description("How many Bots need you, are working or have new posts. No names or messages.")
        .supportedFamilies([.accessoryRectangular, .accessoryCircular, .accessoryInline])
    }
}

enum StatusText {
    static func headline(_ summary: BotWidgetLockSummary) -> String {
        switch summary.headline {
        case .needsYou(let count): String(localized: "\(count) Bots need you")
        case .working(let count): String(localized: "\(count) Bots working")
        case .unread(let count): String(localized: "\(count) new posts")
        case .caughtUp: String(localized: "All caught up")
        }
    }

    static func details(_ summary: BotWidgetLockSummary) -> String {
        String(localized: "Waiting \(summary.waiting) · Working \(summary.running) · New \(summary.unread)")
    }
}

struct StatusWidgetView: View {
    let entry: StatusEntry
    @Environment(\.widgetFamily) private var family

    var body: some View {
        Group {
            if let summary = entry.summary {
                switch family {
                case .accessoryCircular:
                    ZStack {
                        AccessoryWidgetBackground()
                        Text(verbatim: "\(summary.badge)").font(.title2.weight(.semibold)).widgetAccentable()
                    }
                    .accessibilityLabel(StatusText.headline(summary))
                case .accessoryInline:
                    Text(StatusText.headline(summary))
                default:
                    VStack(alignment: .leading, spacing: 1) {
                        Text(StatusText.headline(summary)).font(.headline).lineLimit(1).widgetAccentable()
                        Text(StatusText.details(summary)).font(.footnote).lineLimit(2)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
            } else {
                switch family {
                case .accessoryCircular:
                    ZStack { AccessoryWidgetBackground(); Image(systemName: "person.crop.circle.badge.questionmark") }
                        .accessibilityLabel(Text("Sign in to Mexerica"))
                default:
                    Text("Sign in to Mexerica").font(.headline)
                }
            }
        }
        .widgetURL(SessionLink.conversations)
        .containerBackground(.clear, for: .widget)
    }
}
