import SwiftUI

/// On Home, for the selected team. Read again when the team changes and when the app comes back to the front.
struct TeamNoticeBanner: View {
    @Environment(AgentStore.self) private var store
    @Environment(\.scenePhase) private var scenePhase
    @State private var model: TeamNoticeModel?
    @State private var team: String?

    var body: some View {
        // A stack, not a Group: an empty view runs no task, so it would never ask.
        VStack(spacing: 0) {
            if let model, let notice = model.notice, team == store.selectedTeam?.id {
                HStack(alignment: .top, spacing: 8) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Team notice").font(.caption.weight(.medium)).foregroundStyle(Theme.muted)
                        Text(verbatim: notice.text).font(.callout).foregroundStyle(Theme.heading)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.vertical, 12)
                    .accessibilityElement(children: .combine)
                    .accessibilityIdentifier("team-notice")
                    Button { model.dismiss() } label: {
                        LucideIcon("x", size: 16).foregroundStyle(Theme.muted).frame(width: 44, height: 44).contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Dismiss")
                    .accessibilityIdentifier("team-notice-dismiss")
                }
                .padding(.leading, 16)
                .raisedCard()
                .padding(.horizontal, 16).padding(.vertical, 8)
            } else {
                Color.clear.frame(height: 0)
            }
        }
        .task(id: "\(store.selectedTeam?.id ?? "")|\(scenePhase == .active)") {
            guard scenePhase == .active, let id = store.selectedTeam?.id else { return }
            if team != id || model == nil {
                let token = store.token, key = "mexerica.teamNotice.closed.\(id)"
                model = TeamNoticeModel(
                    read: { try await AgentChatAPI.send("GET", "teams/\(id)/notice", token: token, body: JSONValue?.none, timeout: 20) },
                    closed: { UserDefaults.standard.string(forKey: key) },
                    close: { UserDefaults.standard.set($0, forKey: key) })
                team = id
            }
            await model?.load()
        }
    }
}
