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
    @ScaledMetric(relativeTo: .body) private var height: CGFloat = 62

    var body: some View {
        HStack(spacing: 4) {
            item("bots", "Bots", selected: !home.searchOpen && page == .chats) { open(.chats) }
            item("tasks", "Tasks", selected: !home.searchOpen && page == .agent) { open(.agent) }
            item("inbox", "Inbox", selected: !home.searchOpen && page == .inbox, badge: inboxCount) { open(.inbox) }
            Button { home.showAccount = true } label: {
                AvatarView(user: user, size: 34)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Account")
            item("search", "Search", selected: home.searchOpen) { home.searchOpen = true }
        }
        .padding(6)
        .frame(height: height)
        .background(Theme.raised, in: Capsule())
        .overlay(Capsule().strokeBorder(Theme.outline, lineWidth: 0.5))
        .shadow(color: .black.opacity(0.12), radius: 18, y: 6)
        .padding(.horizontal, 20)
        .padding(.bottom, 6)
        .frame(maxWidth: 520)
    }

    private func open(_ page: HomePage) {
        home.searchOpen = false
        select(page)
    }

    private func item(_ icon: String, _ title: LocalizedStringKey, selected: Bool, badge: Int = 0, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            MexericaIcon(icon, size: 24)
                .foregroundStyle(selected ? Theme.heading : Theme.body)
                .overlay(alignment: .topTrailing) {
                    if badge > 0 {
                        Text(badge, format: .number)
                            .font(.caption2.weight(.semibold).monospacedDigit())
                            .foregroundStyle(Theme.canvas)
                            .padding(.horizontal, 5)
                            .frame(minWidth: 18, minHeight: 18)
                            .background(Theme.heading, in: Capsule())
                            .offset(x: 10, y: -8)
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background { if selected { Capsule().fill(Theme.sunken) } }
                .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(title)
        .accessibilityValue(badge > 0 ? Text("\(badge) waiting") : Text(""))
        .accessibilityAddTraits(selected ? .isSelected : [])
        .contextMenu { Button(action: action) { Text(title) } }
    }
}
