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

/// "Your Bots" over the list, with the menu that says how they are grouped.
struct BotsHeader: View {
    @AppStorage(BotGrouping.key) private var grouping = BotGrouping.section
    let canSection: Bool

    var body: some View {
        MexericaGroupHeader(title: "Your Bots", menu: "Group Bots", identifier: "bots.grouping", selection: $grouping,
                            options: canSection ? [(.status, "By status"), (.section, "By section")] : [])
    }
}

/// A list's name with the menu that says how it is grouped; no options, no menu.
struct MexericaGroupHeader<Value: Hashable>: View {
    let title: LocalizedStringKey
    let menu: LocalizedStringKey
    let identifier: String
    @Binding var selection: Value
    let options: [(Value, LocalizedStringKey)]

    var body: some View {
        HStack(spacing: 8) {
            Text(title)
                .font(.title3.weight(.semibold))
                .foregroundStyle(Theme.heading)
                .accessibilityAddTraits(.isHeader)
            Spacer(minLength: 8)
            if let chosen = options.first(where: { $0.0 == selection })?.1 {
                Menu {
                    Picker(menu, selection: $selection) {
                        ForEach(options.indices, id: \.self) { i in Text(options[i].1).tag(options[i].0) }
                    }
                } label: {
                    HStack(spacing: 4) {
                        Text(chosen).font(.subheadline)
                        MexericaIcon("chev-d", size: 14)
                    }
                    .foregroundStyle(Theme.body)
                    .frame(minHeight: 44)
                    .contentShape(Rectangle())
                }
                .accessibilityLabel(Text(menu))
                .accessibilityValue(Text(chosen))
                .accessibilityIdentifier(identifier)
            }
        }
        .padding(.horizontal, 16)
        .padding(.top, 8)
    }
}
