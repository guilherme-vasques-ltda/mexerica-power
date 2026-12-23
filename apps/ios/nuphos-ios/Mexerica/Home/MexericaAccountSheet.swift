import SwiftUI

/// What the Account tab and the Atalhos drawer open: every working mobile destination wired
/// directly to its real screen.
struct MexericaAccountSheet: View {
    enum Destination: Identifiable, Hashable {
        case agenda, runtimes, plugins, mcp, mail, drive, notes, people, tower, vault, switchTeam, settings, signOut

        var id: Self { self }
    }

    let user: NuphosUser
    let go: (Destination) -> Void
    @Environment(AgentStore.self) private var store
    @Environment(MexericaHome.self) private var home

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                groupedCard {
                    HStack(spacing: 12) {
                        AvatarView(user: user, size: 42)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(user.name)
                                .font(.body.weight(.semibold))
                                .foregroundStyle(Theme.heading)
                                .lineLimit(1)
                            if let team = store.selectedTeam?.name {
                                Text(team)
                                    .font(.footnote)
                                    .foregroundStyle(Theme.muted)
                                    .lineLimit(1)
                            }
                        }
                        Spacer(minLength: 0)
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 12)
                    divider
                    row("swap", Text("Switch workspace"), .switchTeam)
                }

                if store.selectedTeam != nil {
                    groupedCard {
                        if home.showsMail {
                            row("mail", Text("mail.title"), .mail)
                            divider
                        }
                        if home.showsDrive {
                            row("drive", Text("Drive"), .drive)
                            divider
                        }
                        row("notes", Text("Notes"), .notes)
                        divider
                        row("people", Text("People"), .people)
                        divider
                        row("tower", Text("Control Tower"), .tower)
                        if home.showsAgenda {
                            divider
                            row("calendar", Text("Automations agenda"), .agenda)
                        }
                    }
                }

                groupedCard {
                    row("computer", Text("Computers & runtimes"), .runtimes)
                    divider
                    row("vault", Text("Vault"), .vault)
                    if store.selectedTeam != nil {
                        divider
                        row("plugins", Text("Mexerica Plugins"), .plugins)
                        divider
                        row("mcp", Text(verbatim: "MCP"), .mcp)
                    }
                    divider
                    row("settings", Text("Settings"), .settings)
                }

                groupedCard {
                    MexericaActionRow(icon: "logout", title: Text("Sign out"), destructive: true) { go(.signOut) }
                        .padding(.horizontal, 16)
                }
            }
            .padding(.horizontal, 16)
            .padding(.top, 20)
            .padding(.bottom, 16)
        }
        .background(Theme.canvas)
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .presentationBackground(Theme.canvas)
    }

    private var divider: some View {
        Theme.separator.frame(height: 1).padding(.leading, 50)
    }

    private func groupedCard<Content: View>(@ViewBuilder content: () -> Content) -> some View {
        VStack(spacing: 0, content: content)
            .background(Theme.raised, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(Theme.hairline, lineWidth: 0.75))
    }

    private func row(_ icon: String, _ title: Text, _ destination: Destination) -> some View {
        MexericaActionRow(icon: icon, title: title, action: { go(destination) }) {
            MexericaIcon("chev-r", size: 15)
        }
        .padding(.horizontal, 16)
    }
}
