import SwiftUI

/// The "Unread" view of the Bots and Tasks lists (MEP-1743): the rows with something new, and nothing else.
/// The chat on screen keeps its row until it closes, so reading it does not pull the row away.
extension AgentStore {
    func matchesBot(_ row: AgentConversation, query: String, home: MexericaHome?) -> Bool {
        HomeSearch.normalized(query).isEmpty || HomeSearch.matches(query, [title(of: row), row.previewLine, home?.section(of: row.sessionId)?.name])
    }

    func visibleBots(in home: MexericaHome?, keeping open: String?) -> [NestedConversation] {
        guard let home else { return nestedBots }
        let filter = home.botFilter
        let query = HomeSearch.normalized(home.botQuery)
        if filter == .all && query.isEmpty { return nestedBots }
        return nestedBots.filter { item in
            let row = item.conversation
            guard filter.includes(row) else { return false }
            if filter == .unread, row.sessionId != open, !hasUnread(row) { return false }
            return matchesBot(row, query: query, home: home)
        }
    }

    /// What the Tasks badge counts: an open question waits in the Inbox instead.
    func unreadTasks(keeping open: String?) -> [NestedConversation] {
        listedConversations.filter { !$0.isWaiting && hasUnread($0) || $0.sessionId == open }.map(Self.flat)
    }

    private func hasUnread(_ row: AgentConversation) -> Bool {
        unread.contains(team: row.teamId ?? selectedTeam?.id ?? "", session: row.sessionId)
    }

    /// One row for each, so a folded parent or project never hides one.
    private static func flat(_ row: AgentConversation) -> NestedConversation {
        NestedConversation(conversation: row, trail: [], threads: 0, hidden: [])
    }
}

/// Keep the conversations close to the top, even when grouping is available.
struct UnreadFilterRow: View {
    let bots: Bool
    @Bindable var home: MexericaHome
    @Environment(AgentStore.self) private var store
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @AppStorage(BotGrouping.key) private var botGrouping = BotGrouping.section
    @AppStorage(WorkGrouping.key) private var workGrouping = WorkGrouping.status
    @Namespace private var filter

    var body: some View {
        HStack(spacing: 8) {
            if bots {
                BotListFilters(selection: $home.botFilter, includeUnread: true)
                if home.showsSections, home.botFilter != .unread, HomeSearch.normalized(home.botQuery).isEmpty {
                    groupMenu("Group Bots", id: "bots.grouping", selection: $botGrouping,
                              options: [(.status, "By status"), (.section, "By section")])
                }
            } else {
                option("All", value: false)
                option("Unread", value: true)
                Spacer(minLength: 0)
                if !home.unreadTasks, store.canGroupWork(in: home) {
                    groupMenu("Group jobs", id: "work.grouping", selection: $workGrouping,
                              options: [(.status, "By status"), (.project, "By project")])
                }
            }
        }
        .listRowInsets(EdgeInsets(top: 4, leading: 16, bottom: 4, trailing: 16))
        .listRowBackground(Color.clear)
        .listRowSeparator(.hidden)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("unread-filter")
    }

    private func option(_ label: LocalizedStringKey, value: Bool) -> some View {
        let selected = home.unreadTasks == value
        return Button { home.unreadTasks = value } label: {
            Text(label)
                .font(.subheadline.weight(selected ? .semibold : .medium))
                .foregroundStyle(selected ? Theme.heading : Theme.muted)
                .padding(.horizontal, 12)
                .padding(.vertical, 7)
                .background {
                    if selected {
                        Capsule().fill(Theme.sunken)
                            .matchedGeometryEffect(id: "selection", in: filter)
                    }
                }
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .animation(reduceMotion ? nil : .easeOut(duration: 0.18), value: home.unreadTasks)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    private func groupMenu<Value: Hashable>(_ name: LocalizedStringKey, id: String,
                                             selection: Binding<Value>, options: [(Value, LocalizedStringKey)]) -> some View {
        Menu {
            Picker(name, selection: selection) {
                ForEach(options.indices, id: \.self) { i in Text(options[i].1).tag(options[i].0) }
            }
        } label: {
            Image(systemName: "line.3.horizontal.decrease")
                .font(.body.weight(.medium))
                .foregroundStyle(Theme.body)
                .frame(width: 44, height: 44)
                .contentShape(Rectangle())
        }
        .accessibilityLabel(Text(name))
        .accessibilityValue(Text(options.first { $0.0 == selection.wrappedValue }?.1 ?? name))
        .accessibilityIdentifier(id)
    }
}
