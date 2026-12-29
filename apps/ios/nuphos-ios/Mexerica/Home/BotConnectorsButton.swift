import SwiftUI

/// Show services, never account names. The same action opens Connectors from Areas and the Bot switcher.
struct BotConnectorsButton: View {
    var compact = false
    let action: () -> Void

    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(AgentStore.self) private var store
    @Environment(ConnectorsStore.self) private var connectors: ConnectorsStore?

    var body: some View {
        if let team = store.selectedTeam {
            let service = compact ? connectors?.inventory(for: team.id)?.boundSections.first?.connectors.first : nil
            let stack = !compact && typeSize.isAccessibilitySize
                ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
                : AnyLayout(HStackLayout(spacing: 10))
            Button(action: action) {
                stack {
                    if !compact {
                        HStack(spacing: 8) {
                            AreaIllustration(id: "connectors", size: 40)
                            Text("Connectors")
                                .modifier(MexericaType(17, relativeTo: .body, weight: 800, spacing: -0.023))
                                .multilineTextAlignment(.leading)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    HStack(spacing: compact ? 6 : 7) {
                        if !compact {
                            // Examples in Areas, independent of which accounts are connected.
                            ForEach(["logo-gmail", "logo-instagram", "logo-linear", "logo-google-calendar"], id: \.self) { logo in
                                BrandLogo(name: logo, size: 18)
                            }
                        } else if let service {
                            BrandLogo(name: service.logo, size: 18)
                        } else {
                            MexericaIcon("plugins", size: 18).foregroundStyle(Theme.brandAccent)
                        }
                        if team.isAdministrator {
                            LucideIcon("plus", size: 17).foregroundStyle(Theme.brandAccent)
                        } else {
                            Image(systemName: "chevron.forward").font(.footnote.weight(.semibold))
                                .foregroundStyle(Theme.muted)
                        }
                    }
                    .fixedSize(horizontal: true, vertical: false)
                }
                .foregroundStyle(Theme.heading)
                .padding(.horizontal, compact ? 8 : 12)
                .padding(.vertical, 6)
                .frame(minWidth: 44, minHeight: compact ? 44 : 72)
                .background(compact ? Theme.surface : Theme.sunken, in: RoundedRectangle(cornerRadius: compact ? 22 : 14))
                .overlay(RoundedRectangle(cornerRadius: compact ? 22 : 14).strokeBorder(compact ? Theme.outline : Color.clear))
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityIdentifier(compact ? "bot.switch.connectors" : "areas.connectors")
            .accessibilityLabel("Connectors")
            .accessibilityValue(Text(verbatim: service?.title ?? ""))
            .task(id: team.id) {
                if compact { await connectors?.load(teamId: team.id) }
            }
        }
    }
}
