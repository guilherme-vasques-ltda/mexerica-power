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
    var select: (HomePage) -> Void
    var inboxCount: Int
    @Environment(AgentStore.self) private var store
    @Environment(MexericaHome.self) private var home
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        List {
            if let team = store.selectedTeam {
                Section {
                    shortcuts(team: team.id)
                        .listRowInsets(EdgeInsets())
                }
                .listRowBackground(Color.clear)
            }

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
                MexericaBarSettings()
                row("settings", Text("Settings"), .settings)
            }
            .listRowBackground(Theme.surface)

            if store.selectedTeam != nil {
                Section {
                    if home.showsMail { row("mail", Text("mail.title"), .mail) }
                    if home.showsDrive { row("drive", Text("Drive"), .drive) }
                    row("people", Text("People"), .people)
                    row("tower", Text("Control Tower"), .tower)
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

    private func shortcuts(team: String) -> some View {
        let columns = typeSize.isAccessibilitySize ? 1 : 2
        return LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: columns), spacing: 8) {
            if home.projects.available, home.projects.teamId == team {
                shortcut(.projects, count: home.projects.projects.count) {
                    home.projectsRoute = .list
                }
            }
            shortcut(.tasks, count: store.unreadTaskCount) {
                home.tasksView = .list
                select(.agent)
            }
            shortcut(.inbox, count: inboxCount) { select(.inbox) }
            if home.showsAgenda {
                shortcut(.automations) { go(.automations) }
                tile("agenda", icon: "calendar", title: Text("Agenda")) { go(.agenda) }
            }
            tile("notes", icon: "notes", title: Text("Notes")) { go(.notes) }
        }
    }

    private func shortcut(_ tab: MexericaBarTab, count: Int = 0, action: @escaping () -> Void) -> some View {
        tile(tab.rawValue, icon: tab.icon, title: tab.title, count: count,
             countColor: tab == .inbox ? Theme.attention : Theme.muted, action: action)
            .accessibilityValue(countValue(count, for: tab))
            .contextMenu { MexericaBarPin(tab: tab) }
            .accessibilityActions { MexericaBarPin(tab: tab) }
    }

    private func tile(
        _ id: String, icon: String, title: Text, count: Int = 0, countColor: Color = Theme.muted,
        action: @escaping () -> Void
    ) -> some View {
        let large = typeSize.isAccessibilitySize
        let layout = large ? AnyLayout(HStackLayout(spacing: 12)) : AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
        return Button(action: action) {
            layout {
                HStack(spacing: 5) {
                    MexericaIcon(icon, size: 19).foregroundStyle(tint(id))
                    if count > 0 {
                        Text(count, format: .number)
                            .font(Theme.Text.caption.weight(.semibold).monospacedDigit())
                            .foregroundStyle(countColor)
                            .contentTransition(.numericText())
                    }
                }
                title
                    .font(Theme.Text.label.weight(.medium))
                    .multilineTextAlignment(.leading)
                    .lineLimit(nil)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .foregroundStyle(Theme.heading)
            .padding(.horizontal, 14)
            .padding(.vertical, 10)
            .frame(maxWidth: .infinity, minHeight: large ? 54 : 78, alignment: .leading)
            .background(Theme.surface, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(Theme.separator, lineWidth: 0.5))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("areas.\(id)")
        .accessibilityLabel(title)
    }

    private func tint(_ id: String) -> Color {
        switch id {
        case "projects", "agenda": Theme.link
        case "tasks": Theme.success
        case "inbox": Theme.attention
        default: Theme.actionPrimary
        }
    }

    private func countValue(_ count: Int, for tab: MexericaBarTab) -> Text {
        guard count > 0 else { return Text(verbatim: "") }
        switch tab {
        case .inbox: return Text("\(count) waiting")
        case .tasks: return Text(verbatim: "\(String(localized: "Unread")), \(count.formatted())")
        default: return Text(count, format: .number)
        }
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
