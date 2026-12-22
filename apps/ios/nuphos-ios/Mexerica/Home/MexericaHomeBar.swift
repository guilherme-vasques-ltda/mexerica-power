import SwiftUI

/// Compact iOS 26 Liquid Glass bottom dock (with iOS 18 `.regularMaterial` fallback):
/// 50 pt capsule giving each item a full 44 pt touch target (`Agents · Tasks · Inbox · Account`)
/// beside a separated circular Search lens.
struct MexericaHomeBar: View {
    let page: HomePage
    let user: NuphosUser
    let inboxCount: Int
    let select: (HomePage) -> Void
    @Environment(MexericaHome.self) private var home
    @ScaledMetric(relativeTo: .footnote) private var height: CGFloat = 50

    var body: some View {
        HStack(spacing: 8) {
            HStack(spacing: 2) {
                item("bots", "Agents", selected: !home.searchOpen && page == .chats) { open(.chats) }
                item("tasks", "Tasks", selected: !home.searchOpen && page == .agent) { open(.agent) }
                item("inbox", "Inbox", selected: !home.searchOpen && page == .inbox, badge: inboxCount) { open(.inbox) }
                accountItem
            }
            .padding(3)
            .frame(minHeight: height)
            .glass(interactive: true, in: Capsule())
            .overlay(Capsule().strokeBorder(Theme.hairline, lineWidth: 0.5))

            Button { home.searchOpen.toggle() } label: {
                MexericaIcon("search", size: 19)
                    .foregroundStyle(home.searchOpen ? Theme.actionPrimary : Theme.heading)
                    .frame(width: max(44, height), height: max(44, height))
                    .contentShape(Circle())
            }
            .buttonStyle(.plain)
            .glass(interactive: true, in: Circle())
            .overlay(Circle().strokeBorder(home.searchOpen ? Theme.actionPrimary.opacity(0.45) : Theme.hairline, lineWidth: 0.6))
            .accessibilityLabel("Search")
            .accessibilityAddTraits(home.searchOpen ? .isSelected : [])
        }
        .padding(.horizontal, 15)
        .padding(.bottom, 4)
        .frame(maxWidth: 420)
    }

    private var accountItem: some View {
        Button { home.showAccount = true } label: {
            VStack(spacing: 1) {
                AvatarView(user: user, size: 19)
                Text("Account")
                    .font(.system(size: 10, weight: .medium))
                    .foregroundStyle(Theme.body)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(minWidth: 44, maxWidth: .infinity, minHeight: 44)
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Account")
    }

    private func open(_ page: HomePage) {
        home.searchOpen = false
        select(page)
    }

    private func item(
        _ icon: String,
        _ title: LocalizedStringKey,
        selected: Bool,
        badge: Int = 0,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            VStack(spacing: 1) {
                MexericaIcon(icon, size: 18)
                    .foregroundStyle(selected ? Theme.actionPrimary : Theme.body)
                    .overlay(alignment: .topTrailing) {
                        if badge > 0 {
                            Text(badge > 99 ? "99+" : "\(badge)")
                                .font(.system(size: 9.5, weight: .semibold).monospacedDigit())
                                .foregroundStyle(Theme.textInverse)
                                .padding(.horizontal, 3.5)
                                .frame(minWidth: 14, minHeight: 14)
                                .background(Theme.attention, in: Capsule())
                                .offset(x: 9, y: -4)
                        }
                    }
                Text(title)
                    .font(.system(size: 10, weight: selected ? .semibold : .medium))
                    .foregroundStyle(selected ? Theme.actionPrimary : Theme.body)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(minWidth: 44, maxWidth: .infinity, minHeight: 44)
            .background {
                if selected {
                    Capsule().fill(Theme.sunken.opacity(0.92))
                }
            }
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("home.dock.\(icon)")
        .accessibilityLabel(title)
        .accessibilityValue(badge > 0 ? Text("\(badge) waiting") : Text(""))
        .accessibilityAddTraits(selected ? .isSelected : [])
        .contextMenu { Button(action: action) { Text(title) } }
    }
}
