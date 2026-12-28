import SwiftUI

/// The content of the Areas tab, and the destinations it shares with the Atalhos drawer: every
/// working mobile destination wired directly to its real screen.
struct MexericaAccountSheet: View {
    enum Destination: Identifiable, Hashable {
        case automations, agenda, runtimes, plugins, mcp, mail, drive, notes, people, tower, vault, switchTeam, settings, signOut

        var id: Self { self }
    }

    let user: NuphosUser
    let go: (Destination) -> Void
    @Environment(AgentStore.self) private var store
    @Environment(MexericaHome.self) private var home

    var body: some View {
        List {
            Section {
                HStack(spacing: 12) {
                    AvatarView(user: user, size: 32).accessibilityHidden(true)
                    Text(user.displayName)
                        .font(Theme.Text.body.weight(.semibold))
                        .foregroundStyle(Theme.heading)
                }
                .frame(minHeight: 44)
                .listRowInsets(EdgeInsets(top: 4, leading: 16, bottom: 4, trailing: 16))
                row("swap", Text("Switch workspace"), .switchTeam, value: store.selectedTeam.map { Text(verbatim: $0.name) })
                row("settings", Text("Settings"), .settings)
            }
            .listRowBackground(Theme.surface)

            if store.selectedTeam != nil {
                Section {
                    if home.showsMail { row("mail", Text("mail.title"), .mail) }
                    if home.showsDrive { row("drive", Text("Drive"), .drive) }
                    row("notes", Text("Notes"), .notes)
                    row("people", Text("People"), .people)
                    row("tower", Text("Control Tower"), .tower)
                    if home.showsAgenda {
                        row("repeat", Text("Automations"), .automations)
                            .accessibilityIdentifier("areas.automations")
                    }
                }
                .listRowBackground(Theme.surface)
            }

            Section {
                row("computer", Text("Computers & runtimes"), .runtimes)
                row("vault", Text("Vault"), .vault)
                if store.selectedTeam != nil {
                    row("plugins", Text("Mexerica Plugins"), .plugins)
                    row("mcp", Text(verbatim: "MCP"), .mcp)
                }
            }
            .listRowBackground(Theme.surface)

            Section {
                row("logout", Text("Sign out"), .signOut)
            }
            .listRowBackground(Theme.surface)
        }
        #if os(iOS)
        .listStyle(.insetGrouped)
        .listSectionSpacing(.compact)
        #endif
        .scrollContentBackground(.hidden)
        .background(Theme.canvas)
    }

    private func row(_ icon: String, _ title: Text, _ destination: Destination, value: Text? = nil) -> some View {
        Button { go(destination) } label: {
            HStack(spacing: 12) {
                MexericaIcon(icon, size: 18)
                AccountRowText(title: title, value: value)
                if destination != .signOut {
                    Image(systemName: "chevron.forward")
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(Theme.muted)
                }
            }
            .foregroundStyle(destination == .signOut ? Theme.danger : Theme.heading)
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .accessibilityLabel(title)
        .accessibilityValue(value ?? Text(verbatim: ""))
        .listRowInsets(EdgeInsets(top: 0, leading: 16, bottom: 0, trailing: 16))
    }
}

/// Keep the current choice alongside its setting. A long team name or larger text
/// can use a second line without shortening the tap target or hiding the label.
struct AccountRowText: View {
    let title: Text
    let value: Text?

    var body: some View {
        Group {
            if let value {
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 8) {
                        title.fixedSize()
                        Spacer(minLength: 0)
                        value.font(.subheadline).foregroundStyle(Theme.muted).fixedSize()
                    }
                    VStack(alignment: .leading, spacing: 2) {
                        title
                        value.font(.subheadline).foregroundStyle(Theme.muted)
                    }
                }
            } else {
                title
            }
        }
        .font(Theme.Text.body)
        .multilineTextAlignment(.leading)
        .lineLimit(nil)
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.vertical, 6)
    }
}
