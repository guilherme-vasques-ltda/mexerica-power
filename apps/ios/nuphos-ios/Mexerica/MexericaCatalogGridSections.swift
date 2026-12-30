import SwiftUI

/// The Connectors list with the Mexerica Plugins catalog in it (MEP-280): one search, then each category with
/// its native connectors and catalog services in one block sorted by name, and "More services" last. The page
/// draws this only while the server announces the catalog; otherwise it keeps its own list as it was.
struct MexericaCatalogGridSections<NativeRow: View>: View {
    @Bindable var model: MexericaCatalogModel
    let sections: [(category: Connector.Category, connectors: [Connector])]
    let inventory: ConnectorInventory?
    @ViewBuilder let nativeRow: (Connector, ConnectorBinding) -> NativeRow

    var body: some View {
        let cards = model.cards
        let older = model.older(bound: inventory?.bindings ?? [:])
        Section {
            HStack(spacing: 8) {
                LucideIcon("search")
                    .foregroundStyle(Theme.muted)
                TextField("Search connectors", text: $model.query)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .accessibilityIdentifier("mexericaCatalog.search")
                if !model.query.isEmpty {
                    Button { model.query = "" } label: { LucideIcon("x").foregroundStyle(Theme.muted) }
                        .buttonStyle(.plain)
                        .accessibilityLabel(Text("Clear search"))
                }
            }
            MexericaOfficialMcpNoticeRow(model: model.official)
            MexericaPluginsNotice().font(Theme.Text.caption).foregroundStyle(Theme.muted)
        }
        .listRowBackground(Theme.surface)
        ForEach(MexericaCatalogGrid.order(enabled: true), id: \.self) { place in
            let items = MexericaCatalogGrid.items(place, native: native(place), cards: cards, query: model.query,
                                                  official: model.official.providers ?? [])
            if !items.isEmpty {
                Section(MexericaCatalogGrid.title(place, enabled: true)) {
                    ForEach(items) { item in
                        switch item {
                        case .native(let connector, let binding): nativeRow(connector, binding)
                        case .catalog(let card): MexericaCatalogCardRow(model: model, card: card)
                        case .official(let provider):
                            MexericaOfficialMcpRow(model: model.official, provider: provider,
                                                   older: older[provider.id], openOlder: { model.opened = $0 })
                        }
                    }
                }
                .listRowBackground(Theme.surface)
            }
        }
        let more = cards.filter { $0.place == .more }
        if !more.isEmpty || model.servicesCursor != nil || model.servicesFailed {
            Section(MexericaCatalogGrid.title(.more, enabled: true)) {
                ForEach(more) { MexericaCatalogCardRow(model: model, card: $0) }
                if model.servicesFailed {
                    Text("Could not load the catalog. Try again.").font(Theme.Text.caption).foregroundStyle(Theme.muted)
                }
                if model.servicesCursor != nil {
                    Button {
                        Task { await model.moreServices() }
                    } label: {
                        HStack {
                            Text("Show more")
                            if model.loadingServices { ProgressView().controlSize(.small) }
                        }
                        .frame(maxWidth: .infinity)
                    }
                    .disabled(model.loadingServices)
                    .accessibilityIdentifier("mexericaCatalog.showMore")
                }
            }
            .listRowBackground(Theme.surface)
        }
    }

    private func native(_ place: MexericaCatalogGrid.Place) -> [(Connector, [ConnectorBinding])] {
        guard case .native(let category) = place else { return [] }
        let connectors = sections.first { $0.category == category }?.connectors ?? []
        return connectors.map { ($0, inventory?.bindings(for: $0) ?? []) }
    }
}

extension View {
    /// Reads the catalog's services for the list's search, a moment after the typing stops.
    func mexericaCatalogServices(_ model: MexericaCatalogModel, teamId: String) -> some View {
        task(id: "\(teamId)|\(model.overview != nil)|\(MexericaCatalog.trimmedQuery(model.query))") {
            guard model.overview != nil else { return }
            if !model.query.isEmpty { try? await Task.sleep(for: .milliseconds(300)) }
            guard !Task.isCancelled else { return }
            await model.loadServices()
        }
    }
}

/// A service as a row of the list: its logo, our line or who is connected, and Connect, Manage or Reconnect.
struct MexericaCatalogCardRow: View {
    let model: MexericaCatalogModel
    let card: MexericaCatalogGrid.Card

    var body: some View {
        let state = MexericaCatalogGrid.state(card.accounts)
        HStack(spacing: 12) {
            MexericaCatalogCardLogo(card: card, size: 20)
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: card.name)
                    .font(.system(size: 15))
                    .foregroundStyle(Theme.heading)
                    .lineLimit(1)
                line(state)
                    .font(.system(size: 12))
                    .lineLimit(1)
                    .truncationMode(.middle)
            }
            Spacer(minLength: 0)
            action(state)
        }
        .padding(.vertical, 2)
        .contentShape(Rectangle())
        .onTapGesture { if state.accounts > 0 { model.opened = card } }
        .accessibilityIdentifier("mexericaCatalog.card.\(card.slug)")
    }

    @ViewBuilder
    private func line(_ state: MexericaCatalogGrid.CardState) -> some View {
        if let summary = MexericaCatalogGrid.summary(state) {
            (Text(verbatim: "● ").foregroundStyle(state.needing > 0 ? Color.red : Color.green) + Text(verbatim: summary))
                .foregroundStyle(state.needing > 0 ? Color.red : Theme.muted)
                .accessibilityIdentifier("mexericaCatalog.cardState.\(card.slug)")
        } else {
            Text(verbatim: MexericaCatalogGrid.line(card.slug, card.place)).foregroundStyle(Theme.muted)
        }
    }

    @ViewBuilder
    private func action(_ state: MexericaCatalogGrid.CardState) -> some View {
        if model.busy == card.slug || card.accounts.contains(where: { $0.id == model.busy }) {
            ProgressView().controlSize(.small)
        } else {
            switch state.action {
            case .connect:
                if MexericaCatalogGrid.connectRoute(card.slug, model.overview?.capabilities) != nil {
                    Button("Connect") { Task { await model.connect(card.slug) } }
                        .buttonStyle(.bordered)
                        .controlSize(.small)
                        .disabled(model.busy != nil)
                        .accessibilityLabel(Text("Connect \(card.name)"))
                        .accessibilityIdentifier("mexericaCatalog.connect.\(card.slug)")
                }
            case .manage:
                Button("Manage") { model.opened = card }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                    .accessibilityIdentifier("mexericaCatalog.manage.\(card.slug)")
            case .reconnect:
                Button("Reconnect") {
                    if card.accounts.count == 1, card.accounts[0].canReconnect {
                        Task { await model.reconnect(card.accounts[0]) }
                    } else {
                        model.opened = card
                    }
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
                .disabled(model.busy != nil)
                .accessibilityIdentifier("mexericaCatalog.reconnect.\(card.slug)")
            }
        }
    }
}

/// The service's icon on its card.
struct MexericaCatalogCardLogo: View {
    let card: MexericaCatalogGrid.Card
    var size: CGFloat = 20

    var body: some View {
        MexericaCatalogLogo(slug: card.slug, url: card.logoURL, place: card.place, size: size)
    }
}

/// A catalog service's icon, the same on its card and on every row of its connections (`MexericaCatalogLogos`):
/// the brand's in the app, else the one the catalog sends, else ours for its kind.
struct MexericaCatalogLogo: View {
    @Environment(\.colorScheme) private var colorScheme
    let slug: String
    var url: URL? = nil
    var place: MexericaCatalogGrid.Place? = nil
    var size: CGFloat = 28

    var body: some View {
        Group {
            switch MexericaCatalogLogos.shared.source(slug, known: url) {
            case .native(let key):
                BrandLogo(name: Connector.named(key)?.logo ?? slug, size: size)
            case .remote(let url) where BotAvatars.brandLogos && !ServiceMarks.needsPermission(slug) && ServiceMarks.brandIcon(slug) == nil:
                RemoteImage(url: url) { phase in
                    if let image = phase.image {
                        let dark = colorScheme == .dark
                        let plate = MexericaCatalog.logoDisappears(url, dark: dark)
                        image.resizable().scaledToFit()
                            .padding(plate ? 1 : 0)
                            .background(plate ? (dark ? Color.white : .black) : .clear, in: RoundedRectangle(cornerRadius: 3))
                    } else {
                        ours
                    }
                }
            default:
                if ServiceMarks.brandIcon(slug) != nil { BrandLogo(name: slug, size: size) } else { ours }
            }
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }

    private var ours: some View {
        ServiceMark(kind: ServiceMarks.known(slug) ?? (place ?? MexericaCatalogGrid.place(slug) ?? .more).mark, size: size)
    }
}

extension MexericaCatalogGrid.Place {
    /// Our icon for the services filed here.
    var mark: ServiceMarks.Kind {
        switch self {
        case .native(.infrastructure): .cloud
        case .native(.observability): .monitor
        case .native(.networking): .network
        case .native(.compliance): .shield
        case .native(.sourceControl): .code
        case .native(.projectManagement): .tasks
        case .native(.document): .notes
        case .native(.design): .design
        case .native(.email): .mail
        case .meetings: .calendar
        case .sales: .sales
        case .research: .research
        case .social: .social
        case .media: .media
        case .maps: .maps
        case .finance: .finance
        case .ai: .ai
        case .more: .plugin
        }
    }
}

/// One service's accounts: each renamed, offered to the team or removed, and one more added.
struct MexericaCatalogServiceSheet: View {
    @Environment(\.dismiss) private var dismiss
    let model: MexericaCatalogModel

    var body: some View {
        let card = model.openedCard
        NavigationStack {
            List {
                if let card {
                    Section {
                        HStack(spacing: 12) {
                            MexericaCatalogCardLogo(card: card, size: 28)
                            Text(verbatim: "Mexerica Plugins · \(MexericaCatalogGrid.line(card.slug, card.place))")
                                .font(Theme.Text.caption)
                                .foregroundStyle(Theme.muted)
                                .lineLimit(2)
                        }
                    }
                    .listRowBackground(Theme.surface)
                    if let provider = model.standIn(card.slug) {
                        Section {
                            Button {
                                model.officialNext = provider.id
                                model.opened = nil
                            } label: {
                                HStack(spacing: 8) {
                                    Text(officialAction(provider))
                                        .font(.system(size: 15))
                                        .foregroundStyle(Theme.brandText)
                                    MexericaNativeTag()
                                }
                            }
                            .disabled(model.busy != nil)
                            .accessibilityIdentifier("mexericaCatalog.native")
                        }
                        .listRowBackground(Theme.surface)
                    }
                    if !card.bound.isEmpty, let connector = Connector.named(card.slug) {
                        Section {
                            ForEach(card.bound) { BindingRow(connector: connector, binding: $0) }
                        }
                        .listRowBackground(Theme.surface)
                    }
                    if !card.accounts.isEmpty || model.standIn(card.slug) == nil {
                    Section {
                        let shares = model.overview.map { MexericaTeam.screens($0.capabilities).shares } ?? false
                        ForEach(card.accounts) { row in
                            MexericaCatalogConnectionRow(row: row, busy: model.busy != nil,
                                                         onReconnect: { Task { await model.reconnect(row) } },
                                                         onRename: { model.draft = row.connection.name ?? ""; model.renaming = row },
                                                         onRemove: { model.removing = row },
                                                         onShare: MexericaCatalog.canShare(row, shares: shares, hasTeam: model.hasTeam)
                                                             ? { model.sharing = row } : nil)
                        }
                        if model.standIn(card.slug) == nil, MexericaCatalogGrid.connectRoute(card.slug, model.overview?.capabilities) != nil {
                            Button {
                                Task { await model.connect(card.slug) }
                            } label: {
                                HStack {
                                    Group {
                                        if card.accounts.isEmpty {
                                            Label("Connect", image: "lucide-plus")
                                        } else {
                                            Label("Add another account", image: "lucide-plus")
                                        }
                                    }
                                    .font(.system(size: 15))
                                    .foregroundStyle(Theme.brandText)
                                    if model.busy == card.slug { ProgressView().controlSize(.small) }
                                }
                            }
                            .disabled(model.busy != nil)
                            .accessibilityIdentifier("mexericaCatalog.addAnother")
                        }
                    } footer: {
                        Text("Each connection starts with no Bot allowed. Allow it per Bot in Bot details.")
                    }
                    .listRowBackground(Theme.surface)
                    }
                }
            }
            .scrollContentBackground(.hidden)
            .background(Theme.canvas)
            .navigationTitle(Text(verbatim: card?.name ?? ""))
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
            }
        }
        .interactiveDismissDisabled(model.busy != nil)
    }

    private func officialAction(_ provider: MexericaOfficialMcp.Provider) -> LocalizedStringKey {
        switch MexericaOfficialMcp.action(provider) {
        case .connect: "Connect"
        case .reconnect: "Sign in again"
        default: "Manage"
        }
    }
}
