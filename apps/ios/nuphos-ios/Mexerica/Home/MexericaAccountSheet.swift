import SwiftUI

/// What the account in the floating bar opens (MEP-413): the Agenda, computers and runtimes,
/// Mexerica Plugins, another team, the settings and signing out. Each one reuses the screen the
/// home already had; this sheet only reaches them.
struct MexericaAccountSheet: View {
    enum Destination { case agenda, runtimes, plugins, switchTeam, settings, signOut }

    let user: NuphosUser
    let go: (Destination) -> Void
    @Environment(AgentStore.self) private var store
    @Environment(MexericaHome.self) private var home

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 16) {
                    AvatarView(user: user, size: 52)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(user.name).font(.title3.weight(.medium)).foregroundStyle(Theme.heading).lineLimit(1)
                        if let team = store.selectedTeam?.name {
                            Text(team).font(.subheadline).foregroundStyle(Theme.muted).lineLimit(1)
                        }
                    }
                }
                .padding(.vertical, 18)
                Theme.separator.frame(height: 1)
                VStack(spacing: 0) {
                    if home.showsAgenda {
                        row("calendar", Text("Automations agenda"), .agenda)
                    }
                    row("computer", Text("Computers & runtimes"), .runtimes)
                    row("plugins", Text("Mexerica Plugins"), .plugins)
                    if store.teams.count > 1 {
                        row("swap", Text("Switch team"), .switchTeam)
                    }
                    row("settings", Text("Settings"), .settings)
                }
                .padding(.vertical, 6)
                Theme.separator.frame(height: 1)
                MexericaActionRow(icon: "logout", title: Text("Sign out")) { go(.signOut) }
                    .padding(.vertical, 6)
            }
            .padding(.horizontal, 20)
        }
        .background(Theme.raised)
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .presentationBackground(Theme.raised)
    }

    private func row(_ icon: String, _ title: Text, _ destination: Destination) -> some View {
        MexericaActionRow(icon: icon, title: title, action: { go(destination) }) {
            MexericaIcon("chev-r", size: 16)
        }
    }
}
