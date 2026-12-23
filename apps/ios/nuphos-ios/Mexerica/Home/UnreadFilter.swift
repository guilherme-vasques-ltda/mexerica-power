import SwiftUI

/// The "Unread" view of the Bots and Tasks lists (MEP-1743): the rows with something new, and nothing else.
/// The chat on screen keeps its row until it closes, so reading it does not pull the row away.
extension AgentStore {
    func unreadBots(keeping open: String?) -> [NestedConversation] {
        botsList.filter { hasUnread($0) || $0.sessionId == open }.map(Self.flat)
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

/// "All | Unread", the first row of a list.
struct UnreadFilterRow: View {
    @Binding var unread: Bool

    var body: some View {
        HStack(spacing: 8) {
            MexericaChip(title: Text("All"), selected: !unread) { unread = false }
            MexericaChip(title: Text("Unread"), selected: unread) { unread = true }
            Spacer(minLength: 0)
        }
        .listRowInsets(EdgeInsets(top: 8, leading: 16, bottom: 8, trailing: 16))
        .listRowBackground(Color.clear)
        .listRowSeparator(.hidden)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("unread-filter")
    }
}
