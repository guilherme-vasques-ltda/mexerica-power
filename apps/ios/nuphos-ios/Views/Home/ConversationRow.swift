// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import SwiftUI

/// A Task row: its runtime on a tile, the title, then a dot-separated meta line,
/// with its state in the gutter.
struct ConversationRow<Accessory: View>: View {
    let conversation: AgentConversation
    /// Threads a folded parent hides; the row shows the most pressing of their states.
    var hidden: [AgentConversation] = []
    var depth = 0
    /// The thread count, under the time.
    @ViewBuilder var accessory: Accessory
    @Environment(AgentStore.self) private var store
    private var observations: RuntimeObservations { store.observations }
    private var team: String { conversation.teamId ?? store.selectedTeam?.id ?? "" }
    private var observation: RuntimeObservation? { observations.value(team: team, session: conversation.sessionId) }
    private var indicator: ConversationIndicator { indicator(for: conversation) }
    private var shownIndicator: ConversationIndicator {
        ([conversation] + hidden).map(indicator(for:)).max { $0.urgency < $1.urgency } ?? .none
    }

    private func indicator(for row: AgentConversation) -> ConversationIndicator { store.indicator(for: row, team: team) }

    var body: some View {
        let owner = store.workOwner(of: conversation)
        ListRow(title: conversation.displayTitle, time: conversation.lastActiveAt, depth: depth) {
            if shownIndicator == .none {
                if conversation.isNativeRuntime, observation?.unavailable != false {
                    LucideIcon("circle-alert")
                        .font(.footnote)
                        .foregroundStyle(Theme.muted)
                        .accessibilityLabel("Runtime status unavailable")
                } else if observation?.paused == true {
                    LucideIcon("circle-alert")
                        .font(.footnote)
                        .foregroundStyle(Theme.muted)
                        .accessibilityLabel(observation?.status ?? String(localized: "Automatic continuation paused"))
                }
            }
        } avatar: {
            // A task a Bot started leads with that Bot; any other, with its runtime.
            if let owner {
                AgentAvatar(agentId: owner.sessionId, runtime: owner.agentRuntime, size: ListRowMetrics.avatar)
                    .background(Circle().fill(Theme.raised))
            } else {
                RuntimeMark(runtime: conversation.agentRuntime, size: 22)
                    .frame(width: ListRowMetrics.avatar, height: ListRowMetrics.avatar)
                    .background(Theme.sunken, in: Circle())
                    .opacity(conversation.owner?.deactivated == true ? 0.5 : 1)
            }
        } detail: {
            Text(meta(owner))
                .foregroundStyle(Theme.preview)
                .lineLimit(1)
        } accessory: {
            HStack(spacing: 8) {
                accessory
                state
            }
        }
    }

    /// The state, at the end of the row as on Bots; the gutter keeps only what is wrong with the computer.
    @ViewBuilder
    private var state: some View {
        switch shownIndicator {
        case .waiting:
            LucideIcon("circle-help", size: 17).foregroundStyle(Theme.attention).accessibilityLabel("Needs your input")
        case .turn:
            TypingDots(size: 5, color: Theme.link).accessibilityLabel("Running")
        case .background:
            TypingDots(size: 5, color: Theme.link).accessibilityLabel("Background task running")
        case .unread:
            MexericaIcon("check", size: 18).foregroundStyle(Theme.success).accessibilityLabel("Unread reply")
        case .none:
            EmptyView()
        }
    }

    private func meta(_ owner: AgentConversation?) -> String {
        var parts: [String] = []
        if let owner { parts.append(store.title(of: owner)) }
        if indicator == .waiting {
            parts.append(String(localized: "Needs your input"))
        } else if [.turn, .background].contains(indicator) || observation?.paused == true {
            parts.append(observation?.status ?? String(localized: "Working…"))
        }
        if let origin = conversation.activitySource?.origin, origin != "nuphos", origin != "unknown" {
            parts.append(origin.capitalized)
        }
        if owner == nil { parts.append(RuntimeInstance.Provider.detail(conversation.agentRuntime, instance: conversation.runtimeLabel)) }
        return parts.joined(separator: " · ")
    }
}

extension ConversationRow where Accessory == EmptyView {
    init(conversation: AgentConversation, hidden: [AgentConversation] = []) {
        self.init(conversation: conversation, hidden: hidden) { EmptyView() }
    }
}

/// The same columns for Bots and Tasks, including conversations with no last activity yet.
struct ListRow<Gutter: View, Avatar: View, Detail: View, Accessory: View>: View {
    let title: String
    /// A Bot's function, as a tag after its name.
    var tag: String?
    var time: Date? = nil
    var depth = 0
    /// A spinner while the chat is made.
    var busy = false
    @ViewBuilder var gutter: Gutter
    @ViewBuilder var avatar: Avatar
    @ViewBuilder var detail: Detail
    @ViewBuilder var accessory: Accessory
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    var body: some View {
        HStack(spacing: 0) {
            // Held open when empty, so a state never moves the row.
            Color.clear.frame(width: ListRowMetrics.gutter).overlay { gutter }
            HStack(spacing: 11) {
                // The text sets the row's height; the avatar centres on it, so a
                // Task's one meta line keeps the shorter pitch.
                Color.clear.frame(width: ListRowMetrics.avatar).overlay {
                    avatar.frame(width: ListRowMetrics.avatar, height: ListRowMetrics.avatar)
                }
                VStack(alignment: .leading, spacing: 1.5) {
                    // At accessibility text sizes the stamp goes under the title, so neither is cut.
                    if dynamicTypeSize.isAccessibilitySize {
                        VStack(alignment: .leading, spacing: 1) {
                            Text(title)
                                .font(.callout.weight(.semibold))
                                .foregroundStyle(Theme.heading)
                                .fixedSize(horizontal: false, vertical: true)
                            if let tag { BotRoleTag(title: tag) }
                            stamp
                        }
                    } else {
                        HStack(alignment: .firstTextBaseline, spacing: 0) {
                            Text(title)
                                .font(.callout.weight(.semibold))
                                .foregroundStyle(Theme.heading)
                                .lineLimit(1)
                                .layoutPriority(1)
                            if let tag { BotRoleTag(title: tag).padding(.leading, 7) }
                            Spacer(minLength: 8)
                            stamp.fixedSize()
                        }
                    }
                    HStack(spacing: 8) {
                        detail
                            .font(.footnote)
                            .frame(maxWidth: .infinity, alignment: .leading)
                        // Drawn at its size, but never taller than the line it ends.
                        accessory.frame(maxHeight: 18)
                    }
                }
            }
            .padding(.leading, CGFloat(depth) * ThreadTree.indent)
        }
        .padding(.vertical, 9)
        .frame(minHeight: 52)
        .contentShape(Rectangle())
    }

    @ViewBuilder
    private var stamp: some View {
        if busy {
            ProgressView().controlSize(.small)
        } else if let time {
            Text(HistoryTime.stamp(time))
                .font(.footnote.monospacedDigit())
                .foregroundStyle(Theme.stamp)
                .lineLimit(1)
        }
    }
}

enum ListRowMetrics {
    static let avatar: CGFloat = 32
    /// The state's column, before the avatar.
    static let gutter: CGFloat = 24
}

/// Which agent answers in a conversation, as the desktop sidebar's
/// `RuntimeChatIcon` shows it: the provider's mark for a runtime, a message
/// glyph for the built-in agent. An unknown provider leaves the space empty.
/// It sits at the head of the meta line, so
/// the trailing indicators can come and go without moving it.
struct RuntimeMark: View {
    let runtime: String?
    var size: CGFloat = 14

    var body: some View {
        Group {
            if runtime == "nuphos" {
                LucideIcon("message-circle").font(.system(size: size))
                    .frame(width: size, height: size)
            } else {
                BrandLogo(name: RuntimeInstance.Provider.logo(runtime), size: size)
            }
        }
        .foregroundStyle(Theme.muted)
        .accessibilityHidden(true)
    }
}

#Preview {
    List {
        ConversationRow(conversation: AgentConversation(
            sessionId: "1", title: "Check the staging cluster", messageCount: 14,
            createdAt: .now.addingTimeInterval(-86400 * 3), lastActiveAt: .now.addingTimeInterval(-3600 * 5),
            owner: .init(id: "u", name: "Bruce Wayne", email: "bruce@example.com", avatarURL: nil, deactivated: nil)
        ))
        ConversationRow(conversation: AgentConversation(
            sessionId: "2", title: "", firstMessage: "why is the api pod restarting", messageCount: 0,
            createdAt: .now, lastActiveAt: .now
        ))
    }
    .listStyle(.plain)
}
