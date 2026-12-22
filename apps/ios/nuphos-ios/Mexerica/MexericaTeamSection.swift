import SwiftUI

/// What the Connectors page knows about the team's Mexerica Plugins connections and the requests to share a
/// member's own (MEP-96). Nothing is drawn while `overview` is nil: an older server, or one without team
/// connections, shows no trace of them and is not called.
@MainActor @Observable
final class MexericaTeamModel {
    typealias Notice = MexericaCatalogModel.Notice

    struct OtherAccount: Equatable {
        let state: String
        let code: String
        let team: String
    }

    private(set) var overview: MexericaTeam.Overview?
    var members: [MexericaTeam.Person] { overview?.people ?? [] }
    private(set) var busy: String?
    var notice: Notice?
    var otherAccount: OtherAccount?
    var picking = false
    /// The connection whose members are being chosen, and why it was read again.
    var editing: MexericaTeam.Connection?
    var editingNotice: String?
    var renaming: MexericaTeam.Row?
    var removing: MexericaTeam.Row?
    var unsharing: MexericaTeam.Row?
    var reviewing: MexericaTeam.ShareRequest?
    var draft = ""

    private var token = ""
    private var teamId = ""
    /// Counts the reads, so an older one that answers late never replaces a newer one.
    private var reads = 0
    private let login = MexericaChatConnectLogin()

    var api: MexericaChatConnectAPI { MexericaChatConnectAPI(token: token) }

    func load(token: String, teamId: String, capabilities: MexericaChatConnect.Capabilities?, isAdmin: Bool) async {
        if self.teamId != teamId {
            overview = nil
            otherAccount = nil
            editing = nil
            renaming = nil
            removing = nil
            unsharing = nil
            reviewing = nil
            picking = false
        }
        self.token = token
        self.teamId = teamId
        reads += 1
        let mine = reads
        guard let capabilities else {
            overview = nil
            return
        }
        do {
            let loaded = try await MexericaTeam.load(server: api, teamId: teamId, capabilities: capabilities, isAdmin: isAdmin,
                                                     kept: overview)
            guard mine == reads else { return }
            overview = loaded
        } catch {
            // A failed reload keeps what is on screen; a first load that fails shows nothing.
        }
    }

    func reload() async {
        guard let overview else { return }
        await load(token: token, teamId: teamId, capabilities: overview.capabilities, isAdmin: overview.isAdmin)
    }

    /// The person a member id stands for, as Desktop names them.
    func name(of userId: String) -> String {
        members.first { $0.id == userId }?.name ?? String(localized: "A member")
    }

    private var tryAgain: String { String(localized: "The connection could not be finished. Try again.") }

    private func show(_ title: String, _ error: Error) {
        let reason = MexericaTeam.failure(api.errorCode(error))
        notice = Notice(title: title, message: MexericaTeam.message(reason) ?? tryAgain)
    }

    // MARK: Connecting

    func connect(toolkit: String, reconnect: String? = nil) async -> MexericaCatalog.Outcome {
        let team = teamId
        busy = reconnect ?? toolkit
        defer { busy = nil }
        let outcome = await MexericaTeam.connect(server: api, teamId: team, toolkit: toolkit, reconnect: reconnect, open: { url in
            switch await login.open(url) {
            case .returned(let url): .returned(url)
            case .cancelled: .cancelled
            case .failed: .failed
            }
        })
        guard teamId == team else { return .cancelled }
        switch outcome {
        case .connected: await reload()
        case .otherAccount(let state, let code): otherAccount = OtherAccount(state: state, code: code, team: team)
        case .cancelled, .failed: break
        }
        return outcome
    }

    func reconnect(_ row: MexericaTeam.Row) async {
        if case .failed(let reason) = await connect(toolkit: row.connection.toolkit, reconnect: row.reconnectId) { fail(reason) }
    }

    func keepAsNew(_ other: OtherAccount) async {
        otherAccount = nil
        guard other.team == teamId else { return }
        busy = other.state
        defer { busy = nil }
        switch await MexericaTeam.complete(server: api, teamId: other.team, state: other.state, code: other.code, asNew: true) {
        case .connected: await reload()
        case .failed(let reason): fail(reason)
        case .cancelled, .otherAccount: break
        }
    }

    func fail(_ reason: MexericaChatConnect.ConnectError) {
        guard let message = MexericaCatalog.message(reason) else { return }
        notice = Notice(title: String(localized: "Could not connect the service"), message: message)
    }

    // MARK: Managing

    /// Saves the chosen members; a list someone changed meanwhile is read again and stays open to choose on.
    func save(_ connection: MexericaTeam.Connection, members chosen: Set<String>) async {
        busy = connection.id
        defer { busy = nil }
        switch await MexericaTeam.saveMembers(server: api, teamId: teamId, connection, members: chosen) {
        case .saved:
            editing = nil
            editingNotice = nil
        case .listChanged(let fresh):
            editing = fresh
            editingNotice = MexericaTeam.message(.listChanged)
            if fresh == nil {
                notice = Notice(title: String(localized: "Could not save who can use it"), message: MexericaTeam.message(.listChanged) ?? tryAgain)
            }
        case .failed(let reason):
            editing = nil
            notice = Notice(title: String(localized: "Could not save who can use it"), message: MexericaTeam.message(reason) ?? tryAgain)
        }
        await reload()
    }

    func rename(_ row: MexericaTeam.Row, to text: String) async {
        busy = row.id
        defer { busy = nil }
        let title = String(localized: "Could not rename connection")
        do {
            if try await !MexericaTeam.rename(server: api, teamId: teamId, row: row, to: text) {
                notice = Notice(title: title, message: MexericaCatalog.message(.invalid, fallback: ""))
            }
        } catch {
            let reason = MexericaCatalog.renameError(api.errorCode(error))
            notice = Notice(title: title, message: MexericaCatalog.message(reason, fallback: tryAgain))
        }
        await reload()
    }

    func remove(_ row: MexericaTeam.Row) async {
        busy = row.id
        defer { busy = nil }
        do {
            try await api.removeTeam(teamId: teamId, id: row.id)
        } catch {
            show(String(localized: "Could not remove the connection"), error)
        }
        await reload()
    }

    func makePrivate(_ row: MexericaTeam.Row) async {
        busy = row.id
        defer { busy = nil }
        do {
            try await api.unshare(teamId: teamId, connectionId: row.id)
        } catch {
            let reason = MexericaTeam.failure(api.errorCode(error))
            notice = Notice(title: String(localized: "Could not make it private"), message: MexericaTeam.makePrivateMessage(reason) ?? tryAgain)
        }
        await reload()
    }

    // MARK: Requests

    /// A member offers their own connection to the team.
    func requestShare(_ connectionId: String) async {
        busy = connectionId
        defer { busy = nil }
        do {
            try await api.requestShare(teamId: teamId, id: connectionId)
            notice = Notice(title: String(localized: "Share with the team"),
                            message: String(localized: "Request sent. An administrator of the team reviews it."))
        } catch {
            let reason = MexericaTeam.failure(api.errorCode(error))
            notice = Notice(title: String(localized: "Could not ask to share it"), message: MexericaTeam.shareMessage(reason) ?? tryAgain)
        }
    }

    func approve(_ request: MexericaTeam.ShareRequest, name text: String) async {
        busy = request.id
        defer { busy = nil }
        do {
            if try await MexericaTeam.approve(server: api, teamId: teamId, request, text: text) { reviewing = nil }
        } catch {
            reviewing = nil
            show(String(localized: "Could not approve the request"), error)
        }
        await reload()
    }

    func decline(_ request: MexericaTeam.ShareRequest) async {
        busy = request.id
        defer { busy = nil }
        reviewing = nil
        do {
            try await api.declineShare(teamId: teamId, connectionId: request.connectionId)
        } catch {
            show(String(localized: "Could not decline the request"), error)
        }
        await reload()
    }
}

/// "Team connections" and "Requests to share", as rows of the Connectors list.
struct MexericaTeamSections: View {
    let model: MexericaTeamModel

    var body: some View {
        if let overview = model.overview, overview.visible {
            Section {
                if overview.rows.isEmpty {
                    Text("Connect an account for the whole team, then choose who can use it.")
                        .font(Theme.Text.caption)
                        .foregroundStyle(Theme.muted)
                        .accessibilityIdentifier("mexericaTeam.empty")
                }
                ForEach(overview.rows) { row in
                    TeamConnectionRow(row: row, model: model)
                }
                if overview.isAdmin {
                    Button {
                        model.picking = true
                    } label: {
                        Label("Connect for the team", image: "lucide-plus")
                            .font(.system(size: 15))
                            .foregroundStyle(Theme.brandText)
                    }
                    .disabled(model.busy != nil)
                    .accessibilityIdentifier("mexericaTeam.add")
                }
            } header: {
                Text("Team connections")
            }
            .listRowBackground(Theme.surface)
            if overview.isAdmin && overview.screens.shares && (!overview.requests.isEmpty || overview.requestsFailed) {
                Section {
                    if overview.requestsFailed {
                        Text("Could not load the requests to share.")
                            .font(Theme.Text.caption)
                            .foregroundStyle(.red)
                            .accessibilityIdentifier("mexericaTeam.requestsFailed")
                    }
                    ForEach(overview.requests) { request in
                        HStack(spacing: 12) {
                            MexericaCatalogLogo(slug: request.toolkit, name: request.serviceName)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(verbatim: request.preview.displayName)
                                    .font(.system(size: 15)).foregroundStyle(Theme.heading).lineLimit(1)
                                Text(verbatim: "\(request.identity ?? request.serviceName) · \(String(localized: "Requested by \(model.name(of: request.requestedBy))"))")
                                    .font(.system(size: 12)).foregroundStyle(Theme.muted).lineLimit(2)
                            }
                            Spacer(minLength: 0)
                            Button("Review") { model.reviewing = request }
                                .buttonStyle(.bordered)
                                .controlSize(.small)
                                .disabled(model.busy != nil)
                                .accessibilityIdentifier("mexericaTeam.review.\(request.connectionId)")
                        }
                        .padding(.vertical, 2)
                    }
                } header: {
                    Text("Requests to share")
                }
                .listRowBackground(Theme.surface)
            }
        }
    }
}

private struct TeamConnectionRow: View {
    let row: MexericaTeam.Row
    let model: MexericaTeamModel

    var body: some View {
        HStack(spacing: 12) {
            MexericaCatalogLogo(slug: row.connection.toolkit, name: row.connection.serviceName)
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: row.label)
                    .font(.system(size: 15))
                    .foregroundStyle(Theme.heading)
                    .lineLimit(1)
                Text(verbatim: MexericaTeam.status(row))
                    .font(.system(size: 12))
                    .foregroundStyle(row.needsReconnect ? .red : Theme.muted)
                    .lineLimit(2)
            }
            Spacer(minLength: 0)
            if row.canReconnect {
                Button("Reconnect") { Task { await model.reconnect(row) } }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                    .disabled(model.busy != nil)
                    .accessibilityIdentifier("mexericaTeam.reconnect")
            }
            if row.canEditMembers || row.canRename || row.canMakePrivate || row.canRemove {
                Menu {
                    if row.canEditMembers {
                        Button("Members") { model.editingNotice = nil; model.editing = row.team }
                    }
                    if row.canRename {
                        Button("Rename connection") { model.draft = row.connection.name ?? ""; model.renaming = row }
                    }
                    if row.canMakePrivate {
                        Button("Make private") { model.unsharing = row }
                    }
                    if row.canRemove {
                        Button("Remove", role: .destructive) { model.removing = row }
                    }
                } label: {
                    LucideIcon("ellipsis")
                        .foregroundStyle(Theme.muted)
                        .frame(width: 32, height: 32)
                        .contentShape(Rectangle())
                }
                .disabled(model.busy != nil)
                .accessibilityLabel(Text("More actions for \(row.label)"))
            }
        }
        .padding(.vertical, 2)
    }
}

extension View {
    /// The sheets and prompts of the team sections; the catalog's prompts attach them, with the team's picker.
    func mexericaTeamPrompts(_ model: MexericaTeamModel) -> some View {
        modifier(MexericaTeamPrompts(model: model))
    }
}

private struct MexericaTeamPrompts: ViewModifier {
    @Bindable var model: MexericaTeamModel

    func body(content: Content) -> some View {
        content
            .sheet(item: $model.editing) { connection in
                MexericaTeamMembersSheet(model: model, connection: connection)
                    .id(connection.admin?.listRevision)
            }
            .sheet(item: $model.reviewing) { request in
                MexericaShareReviewSheet(model: model, request: request)
            }
            .alert("Rename connection", isPresented: Binding(get: { model.renaming != nil }, set: { if !$0 { model.renaming = nil } }),
                   presenting: model.renaming) { row in
                TextField("Connection name", text: $model.draft)
                Button("Cancel", role: .cancel) {}
                Button("Save") { Task { await model.rename(row, to: model.draft) } }
            } message: { _ in
                Text("Leave it empty to use the automatic name with a number.")
            }
            .confirmationDialog("Remove this team connection?", isPresented: Binding(get: { model.removing != nil }, set: { if !$0 { model.removing = nil } }),
                                titleVisibility: .visible, presenting: model.removing) { row in
                Button("Remove", role: .destructive) { Task { await model.remove(row) } }
            } message: { row in
                Text("Every member loses access to \(row.label) right away, and the account is disconnected at the service.")
            }
            .confirmationDialog("Make this connection private?", isPresented: Binding(get: { model.unsharing != nil }, set: { if !$0 { model.unsharing = nil } }),
                                titleVisibility: .visible, presenting: model.unsharing) { row in
                Button("Make private") { Task { await model.makePrivate(row) } }
            } message: { row in
                Text("\(row.label) goes back to the member who shared it. Other members stop using it right away.")
            }
            .alert("Another account was connected", isPresented: Binding(get: { model.otherAccount != nil }, set: { if !$0 { model.otherAccount = nil } }),
                   presenting: model.otherAccount) { other in
                Button("Cancel", role: .cancel) {}
                Button("Add as new") { Task { await model.keepAsNew(other) } }
            } message: { _ in
                Text("The account that came back is not the one you were reconnecting. Add it as a new connection?")
            }
            .alert(model.notice?.title ?? "", isPresented: Binding(get: { model.notice != nil }, set: { if !$0 { model.notice = nil } })) {
                Button("OK") { model.notice = nil }
            } message: {
                Text(model.notice?.message ?? "")
            }
    }
}

/// Who may use a team connection, saved against the list's revision read when it opened.
private struct MexericaTeamMembersSheet: View {
    @Environment(\.dismiss) private var dismiss
    let model: MexericaTeamModel
    let connection: MexericaTeam.Connection
    @State private var chosen: Set<String>

    init(model: MexericaTeamModel, connection: MexericaTeam.Connection) {
        self.model = model
        self.connection = connection
        _chosen = State(initialValue: Set(connection.admin?.memberAllowList ?? []))
    }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    if let notice = model.editingNotice {
                        Text(verbatim: notice).font(Theme.Text.caption).foregroundStyle(.red)
                    }
                    Text("Only the members chosen here use this connection, through the Bots they allow.")
                        .font(Theme.Text.caption)
                        .foregroundStyle(Theme.muted)
                }
                .listRowBackground(Theme.surface)
                Section {
                    ForEach(model.members) { member in
                        Button {
                            if chosen.contains(member.id) { chosen.remove(member.id) } else { chosen.insert(member.id) }
                        } label: {
                            HStack {
                                Text(verbatim: member.name).foregroundStyle(Theme.heading)
                                Spacer()
                                if chosen.contains(member.id) { LucideIcon("check").foregroundStyle(Theme.brandText) }
                            }
                        }
                        .accessibilityAddTraits(chosen.contains(member.id) ? .isSelected : [])
                    }
                }
                .listRowBackground(Theme.surface)
            }
            .scrollContentBackground(.hidden)
            .background(Theme.canvas)
            .navigationTitle(Text("Who can use \(connection.connection.displayName)"))
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") { Task { await model.save(connection, members: chosen) } }
                        .disabled(model.busy != nil)
                }
            }
        }
        .interactiveDismissDisabled(model.busy != nil)
    }
}

/// An administrator's review of a request to share: the account, who asked, the name and number it takes.
private struct MexericaShareReviewSheet: View {
    @Environment(\.dismiss) private var dismiss
    let model: MexericaTeamModel
    let request: MexericaTeam.ShareRequest
    @State private var name: String

    init(model: MexericaTeamModel, request: MexericaTeam.ShareRequest) {
        self.model = model
        self.request = request
        _name = State(initialValue: request.preview.name ?? "")
    }

    var body: some View {
        let approval = MexericaTeam.approval(request, text: name)
        NavigationStack {
            Form {
                Section {
                    LabeledContent("Requested by") { Text(verbatim: model.name(of: request.requestedBy)) }
                    LabeledContent("Account") { Text(verbatim: request.identity ?? request.serviceName) }
                    LabeledContent("In the team") { Text(verbatim: approval.shown) }
                }
                .listRowBackground(Theme.surface)
                Section {
                    TextField(text: $name, prompt: Text(verbatim: request.preview.displayName)) { Text("Name in the team") }
                        .accessibilityIdentifier("mexericaTeam.shareName")
                } header: {
                    Text("Name in the team")
                } footer: {
                    VStack(alignment: .leading, spacing: 6) {
                        if approval.nameTaken {
                            Text("This name is already used in the team. Choose another one to approve.")
                                .accessibilityIdentifier("mexericaTeam.nameTaken")
                        }
                        Text("Once shared, it leaves its owner’s private connections and only the members you allow use it.")
                    }
                }
                .listRowBackground(Theme.surface)
                Section {
                    Button("Decline", role: .destructive) { Task { await model.decline(request) } }
                        .disabled(model.busy != nil)
                }
                .listRowBackground(Theme.surface)
            }
            .scrollContentBackground(.hidden)
            .background(Theme.canvas)
            .navigationTitle("Share with the team?")
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Approve") { Task { await model.approve(request, name: name) } }
                        .disabled(approval.blocked || model.busy != nil)
                        .accessibilityIdentifier("mexericaTeam.approve")
                }
            }
        }
        .interactiveDismissDisabled(model.busy != nil)
    }
}
