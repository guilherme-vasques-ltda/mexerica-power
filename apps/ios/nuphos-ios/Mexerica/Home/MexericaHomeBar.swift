import SwiftUI

/// The home's floating bar on iPhone (MEP-413): Bots, Tasks, Inbox, the account and Search, icons
/// only, with the open one marked. It takes the place of the system tab bar; its names are read
/// aloud and shown on a long press.
struct MexericaHomeBar: View {
    let page: HomePage
    let user: NuphosUser
    let inboxCount: Int
    let select: (HomePage) -> Void
    @Environment(MexericaHome.self) private var home
    @ScaledMetric(relativeTo: .body) private var height: CGFloat = 50

    var body: some View {
        HStack(spacing: 2) {
            item("bots", "Bots", selected: !home.searchOpen && page == .chats) { open(.chats) }
            item("tasks", "Tasks", selected: !home.searchOpen && page == .agent) { open(.agent) }
            item("inbox", "Inbox", selected: !home.searchOpen && page == .inbox, badge: inboxCount) { open(.inbox) }
            Button { home.showAccount = true } label: {
                AvatarView(user: user, size: 28)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Account")
            item("search", "Search", selected: home.searchOpen) { home.searchOpen = true }
        }
        .padding(4)
        .frame(height: height)
        .glass(interactive: true, in: Capsule())
        .overlay(Capsule().strokeBorder(Theme.hairline, lineWidth: 0.5))
        .padding(.horizontal, 18)
        .padding(.bottom, 4)
        .frame(maxWidth: 420)
    }

    private func open(_ page: HomePage) {
        home.searchOpen = false
        select(page)
    }

    private func item(_ icon: String, _ title: LocalizedStringKey, selected: Bool, badge: Int = 0, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            MexericaIcon(icon, size: 20)
                .foregroundStyle(selected ? Theme.actionPrimary : Theme.body)
                .overlay(alignment: .topTrailing) {
                    if badge > 0 {
                        Text(badge, format: .number)
                            .font(.caption2.weight(.semibold).monospacedDigit())
                            .foregroundStyle(Theme.textInverse)
                            .padding(.horizontal, 4)
                            .frame(minWidth: 16, minHeight: 16)
                            .background(Theme.attention, in: Capsule())
                            .offset(x: 9, y: -7)
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background { if selected { Capsule().fill(Theme.sunken.opacity(0.85)) } }
                .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(title)
        .accessibilityValue(badge > 0 ? Text("\(badge) waiting") : Text(""))
        .accessibilityAddTraits(selected ? .isSelected : [])
        .contextMenu { Button(action: action) { Text(title) } }
    }
}
