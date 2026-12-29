import SwiftUI

/// The iPhone's Areas tab keeps each destination reachable even when it is not pinned.
struct MexericaAreasPage: View {
    let go: (MexericaAccountSheet.Destination) -> Void
    var select: (HomePage) -> Void
    var inboxCount: Int

    @Environment(AgentStore.self) private var store
    @Environment(MexericaHome.self) private var home
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        ScrollView {
            if let team = store.selectedTeam {
                VStack(spacing: 10) {
                    BotConnectorsButton { go(.plugins) }
                    shortcuts(team: team.id)
                }
                .padding(18)
                .padding(.bottom, MexericaHomeBar.room)
            }
        }
        .background(Theme.surface)
        .accessibilityIdentifier("home.areas")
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
            if home.showsDrive { tile("drive", icon: "drive", title: Text("Drive")) { go(.drive) } }
            if home.showsMail { tile("mail", icon: "mail", title: Text("mail.title")) { go(.mail) } }
            tile("people", icon: "people", title: Text("People")) { go(.people) }
            tile("tower", icon: "tower", title: Text("Control Tower")) { go(.tower) }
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
        Button(action: action) {
            HStack(spacing: 7) {
                MexericaIcon(icon, size: 17).foregroundStyle(Theme.brandAccent)
                title
                    .font(Theme.Text.label.weight(.medium))
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                if count > 0 {
                    Spacer(minLength: 0)
                    Text(count, format: .number)
                        .font(Theme.Text.caption.weight(.medium).monospacedDigit())
                        .foregroundStyle(countColor)
                        .contentTransition(.numericText())
                }
            }
            .foregroundStyle(Theme.heading)
            .padding(.horizontal, 12)
            .padding(.vertical, 9)
            .frame(maxWidth: .infinity, minHeight: 56, alignment: .leading)
            .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(Theme.outline))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("areas.\(id)")
        .accessibilityLabel(title)
    }

    private func countValue(_ count: Int, for tab: MexericaBarTab) -> Text {
        guard count > 0 else { return Text(verbatim: "") }
        switch tab {
        case .inbox: return Text("\(count) waiting")
        case .tasks: return Text(verbatim: "\(String(localized: "Unread")), \(count.formatted())")
        default: return Text(count, format: .number)
        }
    }
}
