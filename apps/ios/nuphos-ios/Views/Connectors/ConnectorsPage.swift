// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import SwiftUI

/// The team's connectors: what is bound, grouped the way the desktop's
/// catalog groups it, plus the "Add connector" entry point. Administrators
/// can connect from here; everyone else reads.
struct ConnectorsPage: View {
    @Environment(AgentStore.self) private var store
    @Environment(ConnectorsStore.self) private var connectors

    @State private var adding = false
    @State private var catalog = MexericaCatalogModel()
    @State private var platform = MexericaPlatformModel()

    private var team: Team? { store.selectedTeam }
    private var canConnect: Bool { team?.isAdministrator == true }

    var body: some View {
        @Bindable var connectors = connectors

        content
            .mexericaSkillPacks(team: team)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Theme.canvas)
            .sheet(isPresented: $adding) {
                AddConnectorSheet(teamId: team?.id ?? "")
                    .environment(connectors)
            }
            .alert(
                "Couldn't connect",
                isPresented: Binding(get: { connectors.connectError != nil }, set: { if !$0 { connectors.connectError = nil } })
            ) {
                Button("OK") { connectors.connectError = nil }
            } message: {
                Text(connectors.connectError ?? "")
            }
            // As the page appears and when the team changes, re-read only if the
            // last reading is older than `ConnectorsStore.freshFor`.
            .task(id: team?.id) {
                if let id = team?.id { await connectors.load(teamId: id) }
            }
            .task(id: team?.id) {
                if let id = team?.id { await catalog.load(token: store.token, teamId: id, isAdministrator: canConnect) }
            }
            .task(id: team?.id) {
                if let id = team?.id { await platform.load(token: store.token, teamId: id) }
            }
            .mexericaCatalogPrompts(catalog, teamId: team?.id ?? "")
            .mexericaCatalogServices(catalog, teamId: team?.id ?? "")
            .refreshable {
                if let id = team?.id { await connectors.load(teamId: id, force: true) }
                await catalog.reload()
                if let id = team?.id { await platform.load(token: store.token, teamId: id) }
            }
    }

    /// A reload failure with a list already on screen keeps the list: the
    /// rows are still true.
    @ViewBuilder
    private var content: some View {
        if connectors.inventory != nil {
            list
        } else if case .failed(let message) = connectors.phase {
            ContentUnavailableView {
                Label("Couldn't load connectors", image: "lucide-wifi-off")
            } description: {
                Text(message)
            } actions: {
                Button("Try again") {
                    if let id = team?.id { Task { await connectors.load(teamId: id, force: true) } }
                }
                .buttonStyle(.bordered)
            }
        } else {
            ProgressView().tint(Theme.muted)
        }
    }

    private var sections: [(category: Connector.Category, connectors: [Connector])] {
        connectors.inventory?.boundSections ?? []
    }

    @ViewBuilder
    private var list: some View {
        if sections.isEmpty && catalog.overview == nil {
            // A scroll view, so the empty state can be pulled to refresh.
            ScrollView {
                emptyState
                    .containerRelativeFrame(.vertical) { height, _ in height * 0.8 }
            }
        } else {
            List {
                if sections.isEmpty {
                    Section { emptyState }
                        .listRowBackground(Color.clear)
                        .listRowSeparator(.hidden)
                }
                if catalog.overview == nil {
                ForEach(sections, id: \.category) { section in
                    Section(section.category.title) {
                        ForEach(section.connectors) { connector in
                            ForEach(connectors.inventory?.bindings(for: connector) ?? []) { binding in
                                BindingRow(connector: connector, binding: binding)
                            }
                        }
                    }
                    .listRowBackground(Theme.surface)
                }
                } else {
                    MexericaCatalogGridSections(model: catalog, sections: sections, inventory: connectors.inventory) { connector, binding in
                        BindingRow(connector: connector, binding: binding)
                    }
                }

                if canConnect {
                    Section {
                        Button {
                            adding = true
                        } label: {
                            Label("Add connector", image: "lucide-plus")
                                .font(.system(size: 15))
                                .foregroundStyle(Theme.brandText)
                        }
                    }
                    .listRowBackground(Theme.surface)
                }

                MexericaCatalogSections(model: catalog)
                MexericaPlatformSection(model: platform)
            }
            .scrollContentBackground(.hidden)
        }
    }

    private var emptyState: some View {
        ContentUnavailableView {
            Label("No connectors yet", image: "lucide-blocks")
        } description: {
            Text(canConnect
                 ? "Connect a cloud account or an integration so Bots and tasks can work in it."
                 : "A team administrator can connect cloud accounts and integrations.")
        } actions: {
            if canConnect {
                Button("Add connector") { adding = true }
                    .prominentButton()
            }
        }
    }
}

private struct BindingRow: View {
    let connector: Connector
    let binding: ConnectorBinding

    var body: some View {
        HStack(spacing: 12) {
            BrandLogo(name: connector.logo, size: 20)
                .foregroundStyle(Theme.heading)
            VStack(alignment: .leading, spacing: 2) {
                Text(binding.label)
                    .font(.system(size: 15))
                    .foregroundStyle(Theme.heading)
                Text(binding.detail.map { connector.key == "github" ? Self.accountType($0) : $0 } ?? connector.title)
                    .font(.system(size: 12))
                    .foregroundStyle(Theme.muted)
                    .lineLimit(1)
                    .truncationMode(.middle)
            }
            Spacer(minLength: 0)
        }
        .padding(.vertical, 2)
    }

    private static func accountType(_ detail: String) -> String {
        switch detail {
        case "Organization": String(localized: "Organization")
        case "User": String(localized: "User")
        default: detail
        }
    }
}
