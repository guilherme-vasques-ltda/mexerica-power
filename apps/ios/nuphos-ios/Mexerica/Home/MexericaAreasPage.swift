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
                .padding(.horizontal, 14)
                .padding(.top, 6)
                .padding(.bottom, MexericaHomeBar.room)
            }
        }
        // The orchard fills the transparent navigation bar and only the first
        // eight points of the original top inset. It stays put as the grid scrolls.
        .safeAreaInset(edge: .top, spacing: 0) {
            Image("mx-orchard")
                .renderingMode(.original)
                .resizable()
                .scaledToFill()
                .frame(minWidth: 0, maxWidth: .infinity, minHeight: 0, maxHeight: .infinity, alignment: .bottom)
                .clipped()
                .ignoresSafeArea(.container, edges: .top)
                .frame(height: 8)
                .accessibilityHidden(true)
                .allowsHitTesting(false)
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
                tile("agenda", title: Text("Agenda")) { go(.agenda) }
            }
            tile("notes", title: Text("Notes")) { go(.notes) }
            if home.showsDrive { tile("drive", title: Text("Drive")) { go(.drive) } }
            tile("people", title: Text("People")) { go(.people) }
            if home.showsMail { tile("mail", title: Text("mail.title")) { go(.mail) } }
            tile("tower", title: Text("Control Tower")) { go(.tower) }
        }
    }

    private func shortcut(_ tab: MexericaBarTab, count: Int = 0, action: @escaping () -> Void) -> some View {
        tile(tab.rawValue, title: tab == .inbox ? Text("home.bar.inbox") : tab.title, count: count,
             countColor: tab == .inbox ? Theme.attention : Theme.body, action: action)
            .accessibilityLabel(tab.title)
            .accessibilityValue(countValue(count, for: tab))
            .contextMenu { MexericaBarPin(tab: tab) }
            .accessibilityActions { MexericaBarPin(tab: tab) }
    }

    private func tile(
        _ id: String, title: Text, count: Int = 0, countColor: Color = Theme.body,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            HStack(spacing: 8) {
                AreaIllustration(id: id)
                if count > 0 {
                    let value = Text(count, format: .number)
                        .modifier(MexericaType(14, relativeTo: .footnote, weight: 750))
                        .foregroundStyle(countColor)
                        .contentTransition(.numericText())
                    ViewThatFits(in: .horizontal) {
                        HStack(spacing: 4) {
                            title.fixedSize()
                            Spacer(minLength: 0)
                            value.fixedSize()
                        }
                        VStack(alignment: .leading, spacing: 2) {
                            title
                            value
                        }
                    }
                } else {
                    title
                }
            }
            .modifier(MexericaType(16, relativeTo: .callout, weight: 760, spacing: -0.018))
            .multilineTextAlignment(.leading)
            .fixedSize(horizontal: false, vertical: true)
            .foregroundStyle(Theme.heading)
            .padding(.horizontal, 10)
            .padding(.vertical, 8)
            .frame(maxWidth: .infinity, minHeight: 80, alignment: .leading)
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

/// The compact bar keeps its monochrome symbols. Areas has room for full-color illustrations.
struct AreaIllustration: View {
    let id: String
    var size: CGFloat = 36

    var body: some View {
        Image("mx-area-\(id)")
            .renderingMode(.original)
            .resizable()
            .scaledToFit()
            .frame(width: size, height: size)
            .accessibilityHidden(true)
    }
}
