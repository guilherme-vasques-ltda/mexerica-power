import SwiftUI

/// What a Bot does, read from its face: a Mexeriquinha is a role of the shared catalog.
enum BotRole {
    /// The role in the app's language, or nil for a Bot whose face names none (`base`, a photo, a
    /// face from before the roles, or one picked only for its looks).
    static func title(of bot: AgentConversation?) -> String? {
        guard let bot, bot.visualOnlyAvatar != true, let avatar = bot.avatar, MexeriquinhaCatalog.names[avatar] != nil else { return nil }
        let key = "bot.role.\(avatar)"
        let title = Bundle.main.localizedString(forKey: key, value: nil, table: nil)
        return title == key ? nil : title
    }
}

/// A Bot's function beside its name.
struct BotRoleTag: View {
    let title: String

    var body: some View {
        Text(title)
            .font(.caption2.weight(.medium))
            .foregroundStyle(Theme.body)
            .lineLimit(1)
            .padding(.horizontal, 7)
            .padding(.vertical, 2.5)
            .background(Theme.sunken, in: RoundedRectangle(cornerRadius: 6))
    }
}

/// What a Bot's row says at a glance. A question is the Inbox's, so it is never one of these.
enum BotActivity: CaseIterable {
    case working, ready, quiet

    var title: LocalizedStringKey {
        switch self {
        case .working: "Working now"
        case .ready: "Ready to see"
        case .quiet: "Nothing new"
        }
    }
}

extension AgentStore {
    func activity(of row: AgentConversation) -> BotActivity {
        let team = row.teamId ?? selectedTeam?.id ?? ""
        if row.botTyping(in: observations, team: team) || bot(of: row).map(inTurn) == true { return .working }
        return unread.contains(team: team, session: row.sessionId) ? .ready : .quiet
    }
}

/// How the Bots list is grouped, kept on this device.
enum BotGrouping: String, CaseIterable {
    case status, section
    static let key = "mexerica.bots.grouping"
}
