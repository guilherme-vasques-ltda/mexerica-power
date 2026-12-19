import SwiftUI

/// Compact Liquid Glass quick-rail drawer opened by swiping left from the trailing edge on the Bots
/// tab. Mirrors Desktop's slim `AppRail` using only destinations that already exist on iOS, plus a
/// clean swipe-right / tap-outside dismiss.
struct MexericaRailDrawer: View {
    let page: HomePage
    let inboxCount: Int
    let select: (HomePage) -> Void
    let account: (MexericaAccountSheet.Destination) -> Void
    let close: () -> Void

    @Environment(MexericaHome.self) private var home
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var dragOffset: CGFloat = 0

    private let panelShape = UnevenRoundedRectangle(
        topLeadingRadius: 28,
        bottomLeadingRadius: 28,
        bottomTrailingRadius: 0,
        topTrailingRadius: 0,
        style: .continuous
    )

    var body: some View {
        ZStack(alignment: .trailing) {
            Color.black.opacity(0.18)
                .ignoresSafeArea()
                .onTapGesture(perform: close)
                .accessibilityLabel("Close")
                .accessibilityAddTraits(.isButton)

            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 10) {
                    Image("NuphosMark")
                        .resizable()
                        .scaledToFit()
                        .frame(width: 22, height: 22)
                        .accessibilityHidden(true)
                    Text(verbatim: "Mexerica")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(Theme.heading)
                    Spacer(minLength: 4)
                    Button(action: close) {
                        MexericaIcon("x", size: 16)
                            .foregroundStyle(Theme.muted)
                            .frame(width: 44, height: 44)
                            .contentShape(Circle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Close")
                }
                .padding(.horizontal, 12)
                .padding(.top, 12)
                .padding(.bottom, 6)

                ScrollView {
                    VStack(alignment: .leading, spacing: 2) {
                        railRow(icon: "bots", title: "Bots", selected: !home.searchOpen && page == .chats) {
                            close()
                            home.searchOpen = false
                            select(.chats)
                        }
                        railRow(icon: "tasks", title: "Tasks", selected: !home.searchOpen && page == .agent) {
                            close()
                            home.searchOpen = false
                            select(.agent)
                        }
                        railRow(
                            icon: "inbox",
                            title: "Inbox",
                            selected: !home.searchOpen && page == .inbox,
                            badge: inboxCount
                        ) {
                            close()
                            home.searchOpen = false
                            select(.inbox)
                        }
                        if home.showsAgenda {
                            railRow(icon: "calendar", title: "Automations agenda", selected: false) {
                                close()
                                account(.agenda)
                            }
                        }

                        Theme.separator
                            .frame(height: 1)
                            .padding(.vertical, 8)
                            .padding(.horizontal, 8)

                        railRow(icon: "computer", title: "Computers & runtimes", selected: false) {
                            close()
                            account(.runtimes)
                        }
                        railRow(icon: "plugins", title: "Mexerica Plugins", selected: false) {
                            close()
                            account(.plugins)
                        }
                        railRow(icon: "settings", title: "Settings", selected: false) {
                            close()
                            account(.settings)
                        }
                    }
                    .padding(.horizontal, 8)
                    .padding(.bottom, 16)
                }
                .scrollIndicators(.hidden)
            }
            .frame(width: 272)
            .frame(maxHeight: .infinity, alignment: .top)
            .glass(interactive: true, in: panelShape)
            .overlay(panelShape.strokeBorder(Theme.hairline, lineWidth: 0.75))
            .overlay(alignment: .leading) {
                Capsule()
                    .fill(Theme.muted.opacity(0.45))
                    .frame(width: 4, height: 34)
                    .padding(.leading, 5)
                    .accessibilityHidden(true)
            }
            .offset(x: max(0, dragOffset))
            .gesture(
                DragGesture(minimumDistance: 12)
                    .onChanged { value in
                        dragOffset = max(0, value.translation.width)
                    }
                    .onEnded { value in
                        let shouldClose = value.translation.width > 64 || value.predictedEndTranslation.width > 120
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

    private func railRow(
        icon: String,
        title: LocalizedStringKey,
        selected: Bool,
        badge: Int = 0,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            HStack(spacing: 12) {
                MexericaIcon(icon, size: 19)
                    .foregroundStyle(selected ? Theme.actionPrimary : Theme.body)
                Text(title)
                    .font(.subheadline.weight(selected ? .semibold : .regular))
                    .foregroundStyle(selected ? Theme.actionPrimary : Theme.heading)
                    .lineLimit(2)
                Spacer(minLength: 4)
                if badge > 0 {
                    Text(badge, format: .number)
                        .font(.caption2.weight(.semibold).monospacedDigit())
                        .foregroundStyle(Theme.textInverse)
                        .padding(.horizontal, 6)
                        .frame(minWidth: 20, minHeight: 20)
                        .background(Theme.attention, in: Capsule())
                }
            }
            .padding(.horizontal, 12)
            .frame(minHeight: 44)
            .background {
                if selected {
                    RoundedRectangle(cornerRadius: 12, style: .continuous)
                        .fill(Theme.actionPrimary.opacity(0.14))
                }
            }
            .contentShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selected ? .isSelected : [])
        .accessibilityValue(badge > 0 ? Text("\(badge) waiting") : Text(""))
    }
}
