import SwiftUI

/// What the Connectors page knows about the person's Mexerica Plugins catalog connections (MEP-79). The page
/// shows the catalog only while `overview` is set: an older server, or one without the catalog, leaves it
/// nil and nothing appears, with no error.
@MainActor @Observable
final class MexericaCatalogModel {
    struct Notice: Identifiable, Equatable {
        let id = UUID()
        let title: String
        let message: String
    }

    struct OtherAccount: Equatable {
        let state: String
        let code: String
        let team: String
    }

    private(set) var overview: MexericaCatalog.Overview?
    private(set) var busy: String?
    var notice: Notice?
    var otherAccount: OtherAccount?
    var renaming: MexericaCatalog.Row?
    var removing: MexericaCatalog.Row?
    /// A connection of the person's own being offered to the team.
    var sharing: MexericaCatalog.Row?
    var draft = ""
    /// The one search of the Connectors list, over native connectors and catalog services (MEP-280).
    var query = ""
    /// The service whose accounts sheet is open.
    var opened: MexericaCatalogGrid.Card?
    /// The official connector to open once the accounts sheet is gone: two sheets never show at once.
    var officialNext: String?
    private(set) var services: [MexericaCatalog.Entry] = []
    private(set) var servicesCursor: String?
    private(set) var servicesFailed = false
    private(set) var loadingServices = false
    /// The search \`services\` and \`servicesCursor\` belong to.
    private var servicesSearch: String?
    /// The latest services request: only it clears \`loadingServices\`.
    private var servicesLoad = 0
    /// The team's connections and the requests to share (MEP-96), read with the same announcement.
    let team = MexericaTeamModel()
    /// The person's own sign-ins to the official MCP servers (MEP-1032), drawn as cards of the list's categories.
    let official: MexericaOfficialMcpModel

    private var token = ""
    private var teamId = ""
    private var isAdministrator = false
    private let login = MexericaChatConnectLogin()

    init() {
        let login = MexericaChatConnectLogin()
        official = MexericaOfficialMcpModel { url in
            switch await login.open(url, allowed: { _ in true }) {
            case .returned(let callback): .returned(callback)
            case .cancelled: .cancelled
            case .failed: .failed
            }
        }
    }

    var api: MexericaChatConnectAPI { MexericaChatConnectAPI(token: token) }
    var hasTeam: Bool { !teamId.isEmpty }

    func load(token: String, teamId: String, isAdministrator: Bool = false) async {
        if self.teamId != teamId {
            overview = nil
            otherAccount = nil
            renaming = nil
            removing = nil
            sharing = nil
            opened = nil
            officialNext = nil
            query = ""
            services = []
            servicesCursor = nil
            servicesSearch = nil
        }
        self.token = token
        self.teamId = teamId
        self.isAdministrator = isAdministrator
        do {
            let result = try await MexericaCatalog.load(server: api, teamId: teamId)
            guard self.teamId == teamId else { return }
            switch result {
            case .unavailable: overview = nil
            case .ready(let loaded): overview = loaded
            }
        } catch {
            // A failed reload keeps what is on screen; a first load that fails shows nothing.
        }
        guard self.teamId == teamId else { return }
        await official.load(server: MexericaOfficialMcpAPI(token: token), teamId: teamId)
        guard self.teamId == teamId else { return }
        await team.load(token: token, teamId: teamId, capabilities: overview?.capabilities, isAdmin: isAdministrator)
        guard self.teamId == teamId, overview != nil else { return }
        let slugs = (overview?.rows ?? []).map(\.connection.toolkit) + (team.overview?.rows ?? []).map(\.connection.toolkit)
            + (team.overview?.requests ?? []).map(\.toolkit)
        let lookup = MexericaCatalogLogos.lookup(api)
        Task { await MexericaCatalogLogos.shared.resolve(slugs, lookup: lookup) }
    }

    func reload() async {
        await load(token: token, teamId: teamId, isAdministrator: isAdministrator)
        if servicesFailed { await loadServices() }
    }

    func sheet(_ url: URL) async -> MexericaCatalog.Sheet {
        switch await login.open(url) {
        case .returned(let url): .returned(url)
        case .cancelled: .cancelled
        case .failed: .failed
        }
    }

    private var tryAgain: String { String(localized: "The connection could not be finished. Try again.") }

    /// The catalog is not there for this server (404): the page drops it.
    func unavailable() {
        overview = nil
        opened = nil
    }

    /// The open service as it is now, kept while it has no account left so the sheet can add one again.
    var openedCard: MexericaCatalogGrid.Card? {
        opened.map { MexericaCatalogGrid.current($0, in: cards, rows: overview?.rows ?? []) }
    }

    /// The list's catalog cards for the current search.
    var cards: [MexericaCatalogGrid.Card] {
        guard let overview else { return [] }
        return MexericaCatalogGrid.cards(services: services, rows: overview.rows, query: query, replaced: replaced)
    }

    /// The services an offered official connector takes over.
    var replaced: Set<String> { MexericaCatalogGrid.replacedByOfficial(official.providers ?? []) }

    /// Their accounts and the team's bindings, reached from the official connector's card.
    func older(bound: [String: [ConnectorBinding]]) -> [String: MexericaCatalogGrid.Card] {
        MexericaCatalogGrid.older(rows: overview?.rows ?? [], replaced: replaced, bound: bound)
    }

    /// The official connector that took over `slug`, if any.
    func standIn(_ slug: String) -> MexericaOfficialMcp.Provider? {
        replaced.contains(slug) ? official.providers?.first { $0.id == slug } : nil
    }

    /// The first page of services for the current search; a server without the catalog drops it.
    func loadServices() async {
        guard overview != nil else { return }
        let team = teamId, search = MexericaCatalog.trimmedQuery(query)
        servicesLoad += 1
        let load = servicesLoad
        loadingServices = true
        defer { if servicesLoad == load { loadingServices = false } }
        do {
            let page = try await api.services(query: search, cursor: nil)
            guard !Task.isCancelled, teamId == team, search == MexericaCatalog.trimmedQuery(query) else { return }
            guard let page else { return unavailable() }
            MexericaCatalogLogos.shared.remember(page.items)
            services = MexericaCatalog.appending(page, to: [])
            servicesCursor = page.nextCursor
            servicesSearch = search
            servicesFailed = false
        } catch {
            guard !Task.isCancelled, teamId == team, search == MexericaCatalog.trimmedQuery(query) else { return }
            if servicesSearch != search {
                services = []
                servicesCursor = nil
                servicesSearch = search
            }
            servicesFailed = true
        }
    }

    func moreServices() async {
        let search = MexericaCatalog.trimmedQuery(query)
        guard let next = servicesCursor, !loadingServices, servicesSearch == search else { return }
        let team = teamId
        servicesLoad += 1
        let load = servicesLoad
        loadingServices = true
        defer { if servicesLoad == load { loadingServices = false } }
        let page: MexericaCatalog.Page?
        do {
            page = try await api.services(query: search, cursor: next)
        } catch {
            if teamId == team, search == MexericaCatalog.trimmedQuery(query), servicesCursor == next { servicesFailed = true }
            return
        }
        guard teamId == team, search == MexericaCatalog.trimmedQuery(query), servicesCursor == next else { return }
        guard let page else {
            servicesCursor = nil
            return
        }
        MexericaCatalogLogos.shared.remember(page.items)
        services = MexericaCatalog.appending(page, to: services)
        servicesCursor = page.nextCursor
        servicesFailed = false
    }

    /// Connects one more account of a service through the same sign-in as the chat card.
    func connect(_ slug: String) async {
        guard let route = MexericaCatalogGrid.connectRoute(slug, overview?.capabilities) else { return }
        let team = teamId
        busy = slug
        defer { busy = nil }
        let outcome = await MexericaCatalog.connect(server: api, teamId: team, toolkit: slug, route: route, open: { await sheet($0) })
        await finish(outcome, team: team)
    }

    func rename(_ row: MexericaCatalog.Row, to text: String) async {
        let team = teamId
        busy = row.id
        defer { busy = nil }
        let title = String(localized: "Could not rename connection")
        do {
            if try await !MexericaCatalog.rename(server: api, row: row, to: text) {
                notice = Notice(title: title, message: MexericaCatalog.message(.invalid, fallback: ""))
            }
        } catch {
            let reason = MexericaCatalog.renameError(api.errorCode(error))
            notice = Notice(title: title, message: MexericaCatalog.message(reason, fallback: tryAgain))
        }
        if let current = overview {
            let refreshed = await MexericaCatalog.refreshNames(server: api, current)
            if teamId == team { overview = refreshed }
        }
    }

    func remove(_ row: MexericaCatalog.Row) async {
        busy = row.id
        defer { busy = nil }
        do {
            try await api.remove(teamId: teamId, id: row.id)
        } catch {
            let message = MexericaCatalog.removeChanged(api.errorCode(error))
                ? String(localized: "The connection changed; the list was reloaded. Try again.") : tryAgain
            notice = Notice(title: String(localized: "Could not remove the connection"), message: message)
        }
        await reload()
    }

    func reconnect(_ row: MexericaCatalog.Row) async {
        guard let route = row.reconnectRoute else { return }
        let team = teamId
        busy = row.id
        defer { busy = nil }
        let outcome = await MexericaCatalog.connect(
            server: api, teamId: team, toolkit: row.connection.toolkit, route: route, reconnect: row.id,
            open: { await sheet($0) })
        await finish(outcome, team: team)
    }

    func keepAsNew(_ other: OtherAccount) async {
        otherAccount = nil
        guard other.team == teamId else { return }
        busy = other.state
        defer { busy = nil }
        await finish(await MexericaCatalog.complete(server: api, teamId: other.team, state: other.state, code: other.code, asNew: true), team: other.team)
    }

    /// Shows what a connect or reconnect came to, unless the person moved to another team meanwhile.
    private func finish(_ outcome: MexericaCatalog.Outcome, team: String) async {
        guard teamId == team else { return }
        switch outcome {
        case .connected: await reload()
        case .cancelled: break
        case .otherAccount(let state, let code): otherAccount = OtherAccount(state: state, code: code, team: team)
        case .failed(let reason): fail(reason)
        }
    }

    func fail(_ reason: MexericaChatConnect.ConnectError) {
        guard let message = MexericaCatalog.message(reason) else { return }
        notice = Notice(title: String(localized: "Could not connect the service"), message: message)
    }
}

/// The team's catalog connections, below the Connectors list; the person's own are cards of the list
/// (`MexericaCatalogGridSections`). Nothing is drawn until the model has an overview, so an older server
/// shows no trace of it.
struct MexericaCatalogSections: View {
    let model: MexericaCatalogModel

    var body: some View {
        if model.overview != nil {
            MexericaTeamSections(model: model.team)
        }
    }
}

extension View {
    /// The sheet, rename, remove and error prompts of the catalog section, for the page to attach once.
    func mexericaCatalogPrompts(_ model: MexericaCatalogModel, teamId: String) -> some View {
        modifier(MexericaCatalogPrompts(model: model, teamId: teamId))
    }
}

private struct MexericaCatalogPrompts: ViewModifier {
    @Environment(AgentStore.self) private var store
    @Bindable var model: MexericaCatalogModel
    let teamId: String

    func body(content: Content) -> some View {
        content
            .sheet(isPresented: Binding(get: { model.opened != nil }, set: { if !$0 { model.opened = nil } }), onDismiss: {
                guard let next = model.officialNext else { return }
                model.officialNext = nil
                model.official.opened = next
            }) {
                MexericaCatalogServiceSheet(model: model)
                    .mexericaCatalogAccountPrompts(model, active: true)
            }
            .sheet(isPresented: Binding(get: { model.team.picking }, set: { model.team.picking = $0 })) {
                if let overview = model.team.overview {
                    MexericaCatalogPicker(teamId: teamId, capabilities: overview.capabilities, model: model, forTeam: true)
                        .environment(store)
                }
            }
            // While a service's sheet is open, its own copy of these prompts shows them.
            .mexericaCatalogAccountPrompts(model, active: model.opened == nil)
            .mexericaTeamPrompts(model.team)
            .mexericaOfficialMcpPrompts(model.official)
    }
}

extension View {
    /// The rename, remove, share and error prompts of a catalog connection; `active` is false while another
    /// copy, on a sheet above, shows them.
    func mexericaCatalogAccountPrompts(_ model: MexericaCatalogModel, active: Bool) -> some View {
        modifier(MexericaCatalogAccountPrompts(model: model, active: active))
    }
}

private struct MexericaCatalogAccountPrompts: ViewModifier {
    @Bindable var model: MexericaCatalogModel
    let active: Bool

    func body(content: Content) -> some View {
        content
            .alert("Rename connection", isPresented: Binding(get: { active && model.renaming != nil }, set: { if !$0 { model.renaming = nil } }),
                   presenting: model.renaming) { row in
                TextField("Connection name", text: $model.draft)
                Button("Cancel", role: .cancel) {}
                Button("Save") { Task { await model.rename(row, to: model.draft) } }
            } message: { _ in
                Text("Leave it empty to use the automatic name with a number.")
            }
            .confirmationDialog("Remove this connection?", isPresented: Binding(get: { active && model.removing != nil }, set: { if !$0 { model.removing = nil } }),
                                titleVisibility: .visible, presenting: model.removing) { row in
                Button("Remove", role: .destructive) { Task { await model.remove(row) } }
            } message: { row in
                Text("Bots lose access to \(row.label) right away, and the account is disconnected at the service.")
            }
            .alert("Another account was connected", isPresented: Binding(get: { active && model.otherAccount != nil }, set: { if !$0 { model.otherAccount = nil } }),
                   presenting: model.otherAccount) { other in
                Button("Cancel", role: .cancel) {}
                Button("Add as new") { Task { await model.keepAsNew(other) } }
            } message: { _ in
                Text("The account that came back is not the one you were reconnecting. Add it as a new connection?")
            }
            .confirmationDialog("Ask to share with the team?", isPresented: Binding(get: { active && model.sharing != nil }, set: { if !$0 { model.sharing = nil } }),
                                titleVisibility: .visible, presenting: model.sharing) { row in
                Button("Ask to share") { Task { await model.team.requestShare(row.id) } }
            } message: { row in
                Text("An administrator reviews \(row.label). Once approved, it becomes a team connection, and the Bots you allowed keep it.")
            }
            .alert(model.notice?.title ?? "", isPresented: Binding(get: { active && model.notice != nil }, set: { if !$0 { model.notice = nil } })) {
                Button("OK") { model.notice = nil }
            } message: {
                Text(model.notice?.message ?? "")
            }
    }
}

struct MexericaCatalogConnectionRow: View {
    let row: MexericaCatalog.Row
    let busy: Bool
    let onReconnect: () -> Void
    let onRename: () -> Void
    let onRemove: () -> Void
    let onShare: (() -> Void)?

    var body: some View {
        HStack(spacing: 12) {
            MexericaCatalogLogo(slug: row.connection.toolkit)
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: row.label)
                    .font(.system(size: 15))
                    .foregroundStyle(Theme.heading)
                    .lineLimit(1)
                Text(verbatim: MexericaCatalog.status(row))
                    .font(.system(size: 12))
                    .foregroundStyle(row.needsReconnect ? .red : Theme.muted)
                    .lineLimit(2)
                if let note = MexericaCatalog.privateNote(row) {
                    Text(verbatim: note)
                        .font(.system(size: 12))
                        .foregroundStyle(Theme.muted)
                        .lineLimit(3)
                }
            }
            Spacer(minLength: 0)
            if row.canReconnect {
                Button("Reconnect", action: onReconnect)
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                    .disabled(busy)
                    .accessibilityIdentifier("mexericaCatalog.reconnect")
            }
            Menu {
                if row.canRename { Button("Rename connection", action: onRename) }
                if let onShare { Button("Share with the team", action: onShare) }
                Button("Remove", role: .destructive, action: onRemove)
            } label: {
                LucideIcon("ellipsis")
                    .foregroundStyle(Theme.muted)
                    .frame(width: 32, height: 32)
                    .contentShape(Rectangle())
            }
            .disabled(busy)
            .accessibilityLabel(Text("More actions for \(row.label)"))
        }
        .padding(.vertical, 2)
    }
}

/// The services of the catalog: search, then connect through the provider's page in the system's sign-in
/// sheet. Only a plain sign-in connects; a service that asks for its own key or for setup is shown off.
struct MexericaCatalogPicker: View {
    @Environment(AgentStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let teamId: String
    let capabilities: MexericaChatConnect.Capabilities
    let model: MexericaCatalogModel
    /// Connects for the whole team instead (MEP-96): only a plain sign-in.
    var forTeam = false

    @State private var search = ""
    @State private var entries: [MexericaCatalog.Entry] = []
    @State private var cursor: String?
    @State private var phase = Phase.loading
    @State private var loadingMore = false
    @State private var connecting: String?
    @State private var notice: MexericaCatalogModel.Notice?

    private enum Phase { case loading, loaded, failed }

    private var api: MexericaChatConnectAPI { MexericaChatConnectAPI(token: store.token) }
    private var listed: [MexericaCatalog.Entry] { entries.filter { MexericaCatalog.isShown($0) } }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    (forTeam
                        ? Text("You sign in on the service page with the team’s account. New team connections start with no member allowed.")
                        : Text("You sign in on the service page; Mexerica never sees your password. New connections start with no Bot allowed."))
                        .font(Theme.Text.caption)
                        .foregroundStyle(Theme.muted)
                    MexericaPluginsNotice().font(Theme.Text.caption).foregroundStyle(Theme.muted)
                    if MexericaCatalog.hasBlocked(listed) {
                        Text("Services that need your own key or setup by whoever runs the server cannot be connected yet.")
                            .font(Theme.Text.caption)
                            .foregroundStyle(Theme.muted)
                            .accessibilityIdentifier("mexericaCatalog.blockedNotice")
                    }
                }
                .listRowBackground(Theme.surface)
                Section {
                    switch phase {
                    case .loading where entries.isEmpty: ProgressView().frame(maxWidth: .infinity)
                    case .failed where entries.isEmpty:
                        Text("Could not load the catalog. Try again.").font(Theme.Text.caption).foregroundStyle(Theme.muted)
                    default:
                        if listed.isEmpty && cursor == nil {
                            Text("No services match this search.").font(Theme.Text.caption).foregroundStyle(Theme.muted)
                        }
                        ForEach(listed) { entry in row(entry) }
                        if cursor != nil {
                            Button {
                                Task { await more() }
                            } label: {
                                HStack {
                                    Text("Show more")
                                    if loadingMore { ProgressView().controlSize(.small) }
                                }
                                .frame(maxWidth: .infinity)
                            }
                            .disabled(loadingMore)
                            .accessibilityIdentifier("mexericaCatalog.showMore")
                        }
                    }
                }
                .listRowBackground(Theme.surface)
            }
            .scrollContentBackground(.hidden)
            .background(Theme.canvas)
            .searchable(text: $search, prompt: "Search services")
            .navigationTitle(forTeam ? Text("Connect for the team") : Text("Add from the catalog"))
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
            }
            .alert(notice?.title ?? "", isPresented: Binding(get: { notice != nil }, set: { if !$0 { notice = nil } })) {
                Button("OK") { notice = nil }
            } message: {
                Text(notice?.message ?? "")
            }
            .task(id: MexericaCatalog.trimmedQuery(search)) {
                if !search.isEmpty { try? await Task.sleep(for: .milliseconds(300)) }
                guard !Task.isCancelled else { return }
                await first()
            }
        }
        .interactiveDismissDisabled(connecting != nil)
    }

    private func row(_ entry: MexericaCatalog.Entry) -> some View {
        let route = MexericaChatConnect.startRoute(entry.slug, capabilities).flatMap { !forTeam || $0 == "start" ? $0 : nil }
        let enabled = MexericaCatalog.canConnect(entry) && route != nil
        return HStack(spacing: 12) {
            MexericaCatalogLogo(slug: entry.slug, url: entry.logoURL, place: MexericaCatalogGrid.place(serverCategory: entry.category))
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: entry.name).font(.system(size: 15)).foregroundStyle(Theme.heading).lineLimit(1)
                Text(verbatim: entry.description.isEmpty ? MexericaCatalog.authLabel(entry) : "\(MexericaCatalog.authLabel(entry)) · \(entry.description)")
                    .font(.system(size: 12))
                    .foregroundStyle(Theme.muted)
                    .lineLimit(2)
            }
            Spacer(minLength: 0)
            if connecting == entry.slug {
                ProgressView().controlSize(.small)
            } else {
                Button("Connect") { Task { await connect(entry, route: route) } }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                    .disabled(!enabled || connecting != nil)
                    .accessibilityLabel(Text("Connect \(entry.name)"))
                    .accessibilityIdentifier("mexericaCatalog.connect.\(entry.slug)")
            }
        }
        .padding(.vertical, 2)
    }

    private func first() async {
        let query = MexericaCatalog.trimmedQuery(search)
        phase = .loading
        cursor = nil
        do {
            let page = try await api.services(query: query, cursor: nil)
            guard !Task.isCancelled else { return }
            guard let page else {
                model.unavailable()
                return
            }
            entries = MexericaCatalog.appending(page, to: [])
            cursor = page.nextCursor
            phase = .loaded
        } catch {
            guard !Task.isCancelled else { return }
            entries = []
            phase = .failed
        }
    }

    private func more() async {
        guard let next = cursor, !loadingMore else { return }
        let query = MexericaCatalog.trimmedQuery(search)
        loadingMore = true
        defer { loadingMore = false }
        do {
            let page = try await api.services(query: query, cursor: next)
            guard query == MexericaCatalog.trimmedQuery(search), cursor == next else { return }
            guard let page else {
                cursor = nil
                return
            }
            entries = MexericaCatalog.appending(page, to: entries)
            cursor = page.nextCursor
        } catch {}
    }

    private func connect(_ entry: MexericaCatalog.Entry, route: String?) async {
        guard let route else { return }
        connecting = entry.slug
        defer { connecting = nil }
        let outcome = if forTeam {
            await model.team.connect(toolkit: entry.slug)
        } else {
            await MexericaCatalog.connect(server: api, teamId: teamId, toolkit: entry.slug, route: route, open: { await model.sheet($0) })
        }
        switch outcome {
        case .connected:
            if !forTeam { await model.reload() }
            dismiss()
        case .cancelled: break
        case .otherAccount: show(.failed)
        case .failed(let reason): show(reason)
        }
    }

    private func show(_ reason: MexericaChatConnect.ConnectError) {
        guard let message = MexericaCatalog.message(reason) else { return }
        notice = MexericaCatalogModel.Notice(title: String(localized: "Could not connect the service"), message: message)
    }
}
