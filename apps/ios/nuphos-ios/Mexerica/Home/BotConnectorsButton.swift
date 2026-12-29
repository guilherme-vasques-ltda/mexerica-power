import SwiftUI

/// Show services, never account names. The same action opens Connectors from Areas and the Bot switcher.
struct BotConnectorsButton: View {
    var compact = false
    let action: () -> Void

    @Environment(AgentStore.self) private var store
    @Environment(ConnectorsStore.self) private var connectors: ConnectorsStore?

    var body: some View {
        if let team = store.selectedTeam {
            let sections = connectors?.inventory(for: team.id)?.boundSections ?? []
            let services = sections.flatMap { $0.connectors }.prefix(3)
            Button(action: action) {
                HStack(spacing: 10) {
                    if !compact {
                        Text("Connectors")
                            .font(Theme.Text.label.weight(.semibold))
                            .multilineTextAlignment(.leading)
                            .fixedSize(horizontal: false, vertical: true)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    if services.isEmpty {
                        MexericaIcon("plugins", size: 18).foregroundStyle(Theme.brandAccent)
                    } else {
                        ForEach(services) { service in
                            BrandLogo(name: service.logo, size: 18)
                        }
                    }
                    if team.isAdministrator {
                        LucideIcon("plus", size: 17).foregroundStyle(Theme.brandAccent)
                    } else {
                        Image(systemName: "chevron.forward").font(.footnote.weight(.semibold))
                            .foregroundStyle(Theme.muted)
                    }
                }
                .foregroundStyle(Theme.heading)
                .padding(.horizontal, 12)
                .padding(.vertical, 6)
                .frame(minHeight: compact ? 44 : 52)
                .background(Theme.surface, in: RoundedRectangle(cornerRadius: compact ? 22 : 14))
                .overlay(RoundedRectangle(cornerRadius: compact ? 22 : 14).strokeBorder(Theme.outline))
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityIdentifier(compact ? "bot.switch.connectors" : "areas.connectors")
            .accessibilityLabel("Connectors")
            .accessibilityValue(Text(verbatim: services.map(\.title).formatted(.list(type: .and))))
            .task(id: team.id) { await connectors?.load(teamId: team.id) }
        }
    }
}
