import SwiftUI

/// Leading-edge "Atalhos" drawer opened by swiping left-to-right on Meus Agentes or tapping the
/// top-left menu button (works on iPhone, iPhone Duo, and iPad). Uses Mexerica's flat monochrome
/// exclusive icons in calm neutral squircles with warm brand accent solely on the active tile.
struct MexericaRailDrawer: View {
    let page: HomePage
    let user: NuphosUser
    let inboxCount: Int
    let select: (HomePage) -> Void
    let account: (MexericaAccountSheet.Destination) -> Void
    let close: () -> Void

    @Environment(AgentStore.self) private var store
    @Environment(MexericaHome.self) private var home
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.layoutDirection) private var layoutDirection
    @State private var dragOffset: CGFloat = 0

    private let panelShape = UnevenRoundedRectangle(
        topLeadingRadius: 0,
        bottomLeadingRadius: 0,
        bottomTrailingRadius: 28,
        topTrailingRadius: 28,
        style: .continuous
    )

    private let columns = [
        GridItem(.flexible(), spacing: 8),
        GridItem(.flexible(), spacing: 8),
        GridItem(.flexible(), spacing: 8),
    ]

    var body: some View {
        ZStack(alignment: .leading) {
            Color.black.opacity(0.28)
                .ignoresSafeArea()
                .onTapGesture(perform: close)
                .accessibilityLabel("Close")
                .accessibilityAddTraits(.isButton)

            VStack(alignment: .leading, spacing: 12) {
                header
                ScrollView {
                    VStack(alignment: .leading, spacing: 14) {
                        accountsSection
                        shortcutsSection
                    }
                    .padding(.horizontal, 12)
                    .padding(.bottom, 12)
                }
                .scrollIndicators(.hidden)
                footerPills
            }
            .frame(width: 318)
            .frame(maxHeight: .infinity, alignment: .top)
            .background(Theme.canvas, in: panelShape)
            .overlay(panelShape.strokeBorder(Theme.hairline, lineWidth: 0.75))
            .offset(x: layoutDirection == .rightToLeft ? max(0, dragOffset) : min(0, dragOffset))
            .gesture(
                DragGesture(minimumDistance: 12)
                    .onChanged { value in
                        dragOffset = layoutDirection == .rightToLeft
                            ? max(0, value.translation.width)
                            : min(0, value.translation.width)
                    }
                    .onEnded { value in
                        let towardEdge = layoutDirection == .rightToLeft ? value.translation.width : -value.translation.width
                        let predictedTowardEdge = layoutDirection == .rightToLeft
                            ? value.predictedEndTranslation.width
                            : -value.predictedEndTranslation.width
                        let shouldClose = towardEdge > 64 || predictedTowardEdge > 120
                        if shouldClose {
                            close()
                        } else if reduceMotion {
                            dragOffset = 0
                        } else {
                            withAnimation(.snappy(duration: 0.22)) { dragOffset = 0 }
                        }
                    }
            )
            .ignoresSafeArea(edges: .bottom)
            .accessibilityElement(children: .contain)
            .accessibilityAddTraits(.isModal)
            .accessibilityIdentifier("mexerica.rail.drawer")
        }
    }

    private var header: some View {
        HStack(spacing: 10) {
            Image("NuphosMark")
                .resizable()
                .scaledToFit()
                .frame(width: 26, height: 26)
                .accessibilityHidden(true)
            Text(verbatim: "Mexerica")
                .font(.headline.weight(.semibold))
                .foregroundStyle(Theme.heading)
            Spacer(minLength: 4)
            Button(action: close) {
                MexericaIcon("x", size: 15)
                    .foregroundStyle(Theme.heading)
                    .frame(width: 36, height: 36)
                    .glass(interactive: true, in: Circle())
                    .overlay(Circle().strokeBorder(Theme.hairline, lineWidth: 0.6))
                    .frame(width: 44, height: 44)
                    .contentShape(Circle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Close")
        }
        .padding(.horizontal, 14)
        .padding(.top, 12)
    }

    private var accountsSection: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("My accounts")
                .font(.footnote.weight(.semibold))
                .foregroundStyle(Theme.muted)
                .padding(.horizontal, 4)

            VStack(spacing: 0) {
                let teams = Array(store.teams.prefix(3))
                if teams.isEmpty {
                    Button {
                        close()
                        account(.switchTeam)
                    } label: {
                        accountRow(title: user.name, subtitle: user.email, initials: initials(user.name), selected: true)
                    }
                    .buttonStyle(.plain)
                } else {
                    ForEach(Array(teams.enumerated()), id: \.element.id) { index, team in
                        let isSelected = team.id == store.selectedTeam?.id
                        Button {
                            if !isSelected { store.select(team: team) }
                            close()
                        } label: {
                            accountRow(
                                title: team.name,
                                subtitle: user.email,
                                initials: initials(team.name),
                                selected: isSelected
                            )
                        }
                        .buttonStyle(.plain)
                        if index < teams.count - 1 {
                            Theme.separator.frame(height: 1).padding(.leading, 54)
                        }
                    }
                    if store.teams.count > 3 {
                        Theme.separator.frame(height: 1).padding(.leading, 54)
                        Button {
                            close()
                            account(.switchTeam)
                        } label: {
                            HStack {
                                Text("Switch workspace")
                                    .font(.footnote.weight(.medium))
                                    .foregroundStyle(Theme.link)
                                Spacer()
                                MexericaIcon("chev-r", size: 14)
                                    .foregroundStyle(Theme.muted)
                            }
                            .padding(.horizontal, 12)
                            .frame(minHeight: 40)
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            .background(Theme.raised, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(Theme.hairline, lineWidth: 0.75))
        }
    }

    private func accountRow(title: String, subtitle: String, initials: String, selected: Bool) -> some View {
        HStack(spacing: 10) {
            Text(verbatim: initials)
                .font(.caption.weight(.semibold))
                .foregroundStyle(Theme.heading)
                .frame(width: 34, height: 34)
                .background(Theme.sunken, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
            VStack(alignment: .leading, spacing: 1) {
                Text(verbatim: title)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(Theme.heading)
                    .lineLimit(1)
                if !subtitle.isEmpty {
                    Text(verbatim: subtitle)
                        .font(.caption)
                        .foregroundStyle(Theme.muted)
                        .lineLimit(1)
                }
            }
            Spacer(minLength: 4)
            if selected {
                MexericaIcon("check", size: 16)
                    .foregroundStyle(Theme.actionPrimary)
            }
        }
        .padding(.horizontal, 12)
        .frame(minHeight: 56)
        .contentShape(Rectangle())
    }

    private var shortcutsSection: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Shortcuts")
                .font(.footnote.weight(.semibold))
                .foregroundStyle(Theme.muted)
                .padding(.horizontal, 4)

            let hasTeam = store.selectedTeam != nil
            LazyVGrid(columns: columns, spacing: 8) {
                shortcutTile(icon: "bots", title: "Agents", active: !home.searchOpen && page == .chats) {
                    close()
                    home.searchOpen = false
                    select(.chats)
                }
                shortcutTile(icon: "inbox", title: "Inbox", active: !home.searchOpen && page == .inbox, badge: inboxCount) {
                    close()
                    home.searchOpen = false
                    select(.inbox)
                }
                shortcutTile(icon: "calendar", title: "Calendar", active: false, enabled: home.showsAgenda) {
                    close()
                    account(.agenda)
                }
                shortcutTile(icon: "tasks", title: "Tasks", active: !home.searchOpen && page == .agent) {
                    close()
                    home.searchOpen = false
                    select(.agent)
                }
                shortcutTile(icon: "people", title: "People", active: false, enabled: hasTeam) {
                    close()
                    account(.people)
                }
                if home.showsMail {
                    shortcutTile(icon: "mail", title: "mail.title", active: false, enabled: hasTeam) {
                        close()
                        account(.mail)
                    }
                }
                if home.showsDrive {
                    shortcutTile(icon: "drive", title: "Drive", active: false, enabled: hasTeam) {
                        close()
                        account(.drive)
                    }
                }
                shortcutTile(icon: "notes", title: "Notes", active: false, enabled: hasTeam) {
                    close()
                    account(.notes)
                }
                shortcutTile(icon: "tower", title: "Tower", active: false, enabled: hasTeam) {
                    close()
                    account(.tower)
                }
                shortcutTile(icon: "plugins", title: "Plugins", active: false, enabled: hasTeam) {
                    close()
                    account(.plugins)
                }
                shortcutTile(icon: "mcp", title: LocalizedStringKey("MCP"), active: false, enabled: hasTeam) {
                    close()
                    account(.mcp)
                }
            }
        }
    }

    private func shortcutTile(
        icon: String,
        title: LocalizedStringKey,
        active: Bool,
        badge: Int = 0,
        enabled: Bool = true,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            VStack(spacing: 8) {
                MexericaIcon(icon, size: 22)
                    .foregroundStyle(active ? Theme.textInverse : Theme.heading)
                    .frame(width: 40, height: 40)
                    .background(
                        active ? Theme.actionPrimary : Theme.sunken,
                        in: RoundedRectangle(cornerRadius: 12, style: .continuous)
                    )
                Text(title)
                    .font(.caption.weight(active ? .semibold : .medium))
                    .foregroundStyle(active ? Theme.actionPrimary : Theme.heading)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(minHeight: 26)
            }
            .padding(.horizontal, 6)
            .padding(.vertical, 12)
            .frame(maxWidth: .infinity, minHeight: 96)
            .background(
                active ? Theme.actionPrimary.opacity(0.08) : Theme.raised,
                in: RoundedRectangle(cornerRadius: 16, style: .continuous)
            )
            .overlay(
                RoundedRectangle(cornerRadius: 16, style: .continuous)
                    .strokeBorder(active ? Theme.actionPrimary.opacity(0.45) : Theme.hairline, lineWidth: active ? 1.25 : 0.75)
            )
            .overlay(alignment: .topTrailing) {
                if badge > 0 {
                    Text(badge > 99 ? "99+" : "\(badge)")
                        .font(.caption2.weight(.semibold).monospacedDigit())
                        .foregroundStyle(Theme.textInverse)
                        .padding(.horizontal, 5)
                        .frame(minWidth: 18, minHeight: 18)
                        .background(Theme.attention, in: Capsule())
                        .padding(6)
                }
            }
            .opacity(enabled ? 1 : 0.42)
            .contentShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
        }
        .buttonStyle(.plain)
        .disabled(!enabled)
        .accessibilityIdentifier("home.shortcut.\(icon)")
        .accessibilityAddTraits(active ? .isSelected : [])
        .accessibilityValue(badge > 0 ? Text("\(badge) waiting") : Text(""))
    }

    private var footerPills: some View {
        HStack(spacing: 8) {
            footerPill(icon: "computer", title: "Computers") {
                close()
                account(.runtimes)
            }
            footerPill(icon: "vault", title: "Vault") {
                close()
                account(.vault)
            }
            Button {
                close()
                account(.settings)
            } label: {
                MexericaIcon("settings", size: 19)
                    .foregroundStyle(Theme.heading)
                    .frame(width: 48, height: 48)
                    .background(Theme.raised, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(Theme.hairline, lineWidth: 0.75))
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Settings")
        }
        .padding(.horizontal, 12)
        .padding(.bottom, 26)
    }

    private func footerPill(icon: String, title: LocalizedStringKey, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            VStack(spacing: 4) {
                MexericaIcon(icon, size: 18)
                    .foregroundStyle(Theme.body)
                Text(title)
                    .font(.footnote.weight(.medium))
                    .foregroundStyle(Theme.heading)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .padding(4)
            .frame(maxWidth: .infinity, minHeight: 48)
            .background(Theme.raised, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(Theme.hairline, lineWidth: 0.75))
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("home.footer.\(icon)")
        .accessibilityLabel(title)
    }

    private func initials(_ text: String) -> String {
        let parts = text.split(whereSeparator: \.isWhitespace)
        let letters = parts.prefix(2).compactMap(\.first)
        return letters.isEmpty ? "M" : String(letters).uppercased()
    }
}
