import SwiftUI

/// Draws the Mexerica Plugins card (MEP-159) in place of an open question that asks for it, when the
/// server answers it (version 2), the question is this team's, and either the service connects by a plain
/// sign-in and is in the catalog or no service is named and the server selects MCP servers for Bots
/// (version 3: the own-MCP-server step). Any other case shows
/// `fallback`: the plain question an older app draws, with the options the server sent. While it asks the
/// server, a card it may draw shows a spinner instead, so the plain answers never stand in for the card.
/// In the Inbox (`page`) the card takes the whole page.
struct MexericaChatConnectOr<Fallback: View>: View {
    @Environment(AgentStore.self) private var store
    let question: BotQuestion
    let teamId: String
    let questions: OpenQuestions
    let onDismiss: () -> Void
    var page = false
    @ViewBuilder let fallback: () -> Fallback

    @Environment(\.horizontalSizeClass) private var sizeClass
    @State private var decision = MexericaChatConnect.Decision.pending

    private var card: MexericaChatConnect.Card? {
        MexericaChatConnect.parseCard(category: question.request.category, mexericaConnect: question.request.mexericaConnect)
    }

    var body: some View {
        Group {
            switch MexericaChatConnect.display(card, sameTeam: questions.teamId == teamId, decision: decision) {
            case .plain: MexericaChatSettingsOr(question: question, teamId: teamId, sameTeam: questions.teamId == teamId, page: page, fallback: fallback)
            case .loading: onInboxPage(ProgressView().frame(maxWidth: .infinity).accessibilityIdentifier("mexericaConnect.loading"), page: page, sizeClass: sizeClass)
            case .card(let mode):
                onInboxPage(MexericaChatConnectCard(question: question, teamId: teamId, mode: mode, onDismiss: onDismiss).id(question.id), page: page, sizeClass: sizeClass)
            }
        }
        .task(id: question.id) { await load() }
    }

    private func load() async {
        decision = .pending
        guard let card, questions.teamId == teamId else { decision = .plain; return }
        let api = MexericaChatConnectAPI(token: store.token)
        let capabilities = await api.capabilities()
        guard MexericaChatConnect.ready(capabilities) else { decision = .plain; return }
        var services: [MexericaChatConnect.Service] = []
        if let slug = card.service {
            guard MexericaChatConnect.startRoute(slug, capabilities) == "start" else { decision = .plain; return }
            services = await api.service(slug).map { [$0] } ?? []
        }
        guard !Task.isCancelled else { return }
        decision = MexericaChatConnect.mode(card, capabilities: capabilities, services: services, sameTeam: questions.teamId == teamId)
            .map { .card($0) } ?? .plain
    }
}

extension View {
    /// The Inbox's hook: its question page, or the Mexerica Plugins card in its place.
    func mexericaChatConnect(inbox: OpenQuestions, question: BotQuestion) -> some View {
        MexericaChatConnectOr(question: question, teamId: inbox.teamId, questions: inbox,
                              onDismiss: { Task { await inbox.dismiss(question) } }, page: true) { self }
    }
}

/// The card: connect the service in a sheet over the app (sign-in, or a key on the hosted page), or use
/// a connection the person already has; name it; choose the Bots that use it and what they may do. A card
/// naming no service is the own-MCP-server step, for an administrator: a server the team has, or one added
/// here, whose header values go only to the create call, stored encrypted, and leave the form once sent. A
/// server whose actions are not classified is enabled only with consent to all of them. The server checks
/// all of it, adds the MCP server to each Bot it enabled and answers the Bot; the app never answers this
/// card with words.
struct MexericaChatConnectCard: View {
    @Environment(AgentStore.self) private var store
    @Environment(\.horizontalSizeClass) private var sizeClass
    let question: BotQuestion
    let teamId: String
    let service: MexericaChatConnect.Service?
    let onDismiss: () -> Void

    init(question: BotQuestion, teamId: String, mode: MexericaChatConnect.Mode, onDismiss: @escaping () -> Void) {
        self.question = question
        self.teamId = teamId
        self.onDismiss = onDismiss
        if case .service(let service) = mode {
            self.service = service
            _step = State(initialValue: .choose)
        } else {
            service = nil
            _step = State(initialValue: .ownServer)
        }
    }

    /// The card's steps, in order. A new step is a new case here and a branch in `steps`.
    enum Step: Equatable {
        case choose
        case otherAccount(state: String, code: String)
        case details(MexericaChatConnect.Connection)
        case ownServer
        case addServer
        case serverDetails(MexericaChatConnect.McpChoice)
        case done(MexericaChatConnect.Answered)
    }

    @State private var step: Step
    @State private var servers: [MexericaChatConnect.McpServer] = []
    @State private var server: MexericaChatConnect.McpServer?
    @State private var blocked = false
    @State private var allActions = false
    @State private var draft = MexericaChatConnect.McpDraft()
    @State private var existing: [MexericaChatConnect.Connection] = []
    @State private var name = ""
    @State private var chosen: [String]?
    @State private var effects = MexericaChatConnect.defaultEffects
    @State private var busy = false
    @State private var signingIn = false
    @State private var notice: (title: String, message: String)?
    @State private var login = MexericaChatConnectLogin()

    private var api: MexericaChatConnectAPI { MexericaChatConnectAPI(token: store.token) }

    private var offered: (bots: [MexericaChatConnect.Bot], thisBot: String?) {
        var rows = store.bots.map {
            MexericaChatConnect.BotRow(sessionId: $0.sessionId, title: $0.displayTitle, isBot: $0.isBot, isOwner: $0.isOwner,
                                       parentSessionId: $0.parentSessionId)
        }
        if !rows.contains(where: { $0.sessionId == question.sessionId }) {
            rows.append(.init(sessionId: question.sessionId, title: question.title, isBot: false, credentialSource: question.bot?.sessionId))
        }
        return MexericaChatConnect.bots(rows, sessionId: question.sessionId)
    }

    private var botIds: [String] { chosen ?? offered.thisBot.map { [$0] } ?? [] }

    private var access: MexericaChatConnect.McpAccess {
        MexericaChatConnect.mcpAccess(isAdministrator: store.teams.first { $0.id == teamId }?.isAdministrator)
    }

    private var subtitle: String {
        if let service { return String(localized: "\(service.name) with \(PluginsCopy.name)") }
        return server?.name ?? String(localized: "Your own MCP server")
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                QuestionTitle(text: question.request.question, identifier: "mexericaConnect.title")
                Text(verbatim: subtitle)
                    .font(Theme.Text.caption)
                    .foregroundStyle(Theme.muted)
            }
            steps
            if let notice {
                VStack(alignment: .leading, spacing: 2) {
                    Text(verbatim: notice.title).fontWeight(.semibold)
                    Text(verbatim: notice.message)
                }
                .font(Theme.Text.caption)
                .foregroundStyle(.red)
                .accessibilityIdentifier("mexericaConnect.notice")
            }
        }
        .padding(EdgeInsets(top: 14, leading: 16, bottom: 12, trailing: 16))
        .frame(maxWidth: .infinity, alignment: .leading)
        .raisedCard()
        .frame(maxWidth: sizeClass == .regular ? 640 : nil)
        .accessibilityIdentifier("mexericaConnect.card")
        .task {
            if store.bots.isEmpty { await store.loadChannels() }
            if service == nil { await openOwnServer() } else { await loadConnections() }
        }
    }

    @ViewBuilder private var steps: some View {
        switch step {
        case .choose: if let service { choose(service) }
        case .otherAccount(let state, let code): otherAccount(state: state, code: code)
        case .details(let connection): details(connection)
        case .ownServer: ownServer
        case .addServer: addServer
        case .serverDetails(let choice):
            botsAndEffects(allActions: choice.unclassified,
                           onBack: { server = nil; step = .ownServer; notice = nil }) { await finishServer(choice) }
        case .done(let answered):
            Group {
                if answered.forThisBot, answered.bots.count == 1 {
                    Text("Connected. Enabled for this Bot.")
                } else if answered.forThisBot {
                    Text("Connected. Enabled for \(answered.bots.count) Bots, this one included.")
                } else {
                    Text("Connected. This Bot is not enabled to use it.")
                }
            }
            .font(Theme.Text.body)
            .foregroundStyle(Theme.heading)
            .accessibilityIdentifier("mexericaConnect.done")
        }
    }

    private func choose(_ service: MexericaChatConnect.Service) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            MexericaPluginsNotice().font(Theme.Text.caption).foregroundStyle(Theme.muted)
            FlowLayout(spacing: 8) {
                ForEach(existing) { row in
                    QuestionPill(title: String(localized: "Use \(row.displayName)")) { pick(row) }
                }
                QuestionPill(title: service.authState == "personal_key"
                             ? String(localized: "Enter the key for \(service.name)")
                             : String(localized: "Sign in to \(service.name)")) { Task { await connect() } }
                    .disabled(busy)
                    .accessibilityIdentifier("mexericaConnect.connect")
                QuestionPill(title: String(localized: "Dismiss"), action: onDismiss)
            }
            if signingIn {
                Text("Finish signing in. This card continues when you are done.")
                    .font(Theme.Text.caption)
                    .foregroundStyle(Theme.muted)
            }
        }
    }

    @ViewBuilder private var ownServer: some View {
        if access == .adminOnly {
            VStack(alignment: .leading, spacing: 8) {
                Text("A team administrator adds MCP servers in Settings.")
                    .font(Theme.Text.body)
                    .foregroundStyle(Theme.muted)
                    .accessibilityIdentifier("mexericaConnect.adminOnly")
                QuestionPill(title: String(localized: "Dismiss"), action: onDismiss)
            }
        } else {
            VStack(alignment: .leading, spacing: 8) {
                if blocked {
                    Text("This server cannot be enabled for Bots from the chat.")
                        .font(Theme.Text.caption)
                        .foregroundStyle(Theme.muted)
                        .accessibilityIdentifier("mexericaConnect.blocked")
                }
                FlowLayout(spacing: 8) {
                    ForEach(servers) { row in
                        QuestionPill(title: String(localized: "Use \(row.name)")) { Task { await pick(row) } }
                            .disabled(busy)
                    }
                    QuestionPill(title: String(localized: "Add an MCP server")) { draft = .init(); notice = nil; step = .addServer }
                        .disabled(busy || access != .admin)
                        .accessibilityIdentifier("mexericaConnect.addServer")
                    QuestionPill(title: String(localized: "Dismiss"), action: onDismiss)
                }
            }
        }
    }

    private var addServer: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("New MCP server").font(Theme.Text.body).fontWeight(.semibold).foregroundStyle(Theme.heading)
            VStack(alignment: .leading, spacing: 4) {
                Text("Name").font(Theme.Text.caption).foregroundStyle(Theme.muted)
                TextField(text: $draft.name, prompt: Text(verbatim: "my-mcp")) { Text("Name") }
                    .textFieldStyle(.roundedBorder)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .accessibilityIdentifier("mexericaConnect.serverName")
            }
            VStack(alignment: .leading, spacing: 4) {
                Text("URL").font(Theme.Text.caption).foregroundStyle(Theme.muted)
                TextField(text: $draft.url, prompt: Text(verbatim: "https://example.com/mcp")) { Text("URL") }
                    .textFieldStyle(.roundedBorder)
                    .keyboardType(.URL)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .accessibilityIdentifier("mexericaConnect.serverURL")
                Text("Enter the HTTPS MCP endpoint, not the login page. Saving does not sign you in with OAuth.")
                    .font(Theme.Text.caption).foregroundStyle(Theme.muted)
            }
            VStack(alignment: .leading, spacing: 6) {
                Text("Headers").font(Theme.Text.caption).foregroundStyle(Theme.muted)
                Text("Sent with every request, e.g. Authorization: Bearer <key>. Values are stored encrypted and never shown again.")
                    .font(Theme.Text.caption)
                    .foregroundStyle(Theme.muted)
                ForEach($draft.headers) { $header in
                    HStack(spacing: 6) {
                        TextField(text: $header.name, prompt: Text(verbatim: "Authorization")) { Text("Header name") }
                            .textFieldStyle(.roundedBorder)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                        SecureField(text: $header.value, prompt: Text(verbatim: "Bearer …")) { Text("Header value") }
                            .textFieldStyle(.roundedBorder)
                        Button {
                            draft.headers.removeAll { $0.id == header.id }
                        } label: {
                            Image(systemName: "xmark.circle.fill").foregroundStyle(Theme.muted)
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(Text("Remove header"))
                    }
                }
                if draft.headers.count < MexericaChatConnect.maxHeaders {
                    QuestionPill(title: String(localized: "Add header")) { draft.headers.append(.init()) }
                }
            }
            HStack(spacing: 8) {
                QuestionPill(title: String(localized: "Cancel")) { draft = .init(); notice = nil; step = .ownServer }
                QuestionPill(title: String(localized: "Save")) { Task { await saveServer() } }
                    .disabled(busy || access != .admin)
                    .accessibilityIdentifier("mexericaConnect.saveServer")
            }
        }
    }

    private func otherAccount(state: String, code: String) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Another account was connected").font(Theme.Text.body).foregroundStyle(Theme.heading)
            HStack(spacing: 8) {
                QuestionPill(title: String(localized: "Cancel")) { step = .choose }
                QuestionPill(title: String(localized: "Add as new")) { Task { await complete(state: state, code: code, asNew: true) } }
                    .disabled(busy)
            }
        }
    }

    private func details(_ connection: MexericaChatConnect.Connection) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 4) {
                Text("Connection name").font(Theme.Text.caption).foregroundStyle(Theme.muted)
                TextField(connection.displayName, text: $name)
                    .textFieldStyle(.roundedBorder)
                    .onChange(of: name) { if name.count > 64 { name = String(name.prefix(64)) } }
                    .accessibilityIdentifier("mexericaConnect.name")
            }
            botsAndEffects(onBack: { step = .choose; notice = nil }) { await finish(connection) }
        }
    }

    /// Which Bots use the connection and what they may do, then Back or Done. A connection whose actions
    /// are not classified (`allActions`) asks instead for consent to all of them, and Done waits for it.
    private func botsAndEffects(allActions unclassified: Bool = false, onBack: @escaping () -> Void,
                                onDone: @escaping () async -> Void) -> some View {
        let offered = offered
        return VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 6) {
                Text("Which Bots use it?").font(Theme.Text.caption).foregroundStyle(Theme.muted)
                if botIds.count >= MexericaChatConnect.maxBots {
                    Text("You can choose up to \(MexericaChatConnect.maxBots) Bots.").font(Theme.Text.caption).foregroundStyle(Theme.muted)
                }
                if offered.bots.isEmpty {
                    Text("You have no Bots to enable.").font(Theme.Text.caption).foregroundStyle(Theme.muted)
                }
                FlowLayout(spacing: 8) {
                    ForEach(offered.bots) { bot in
                        QuestionPill(title: bot.id == offered.thisBot ? String(localized: "\(bot.title) (this chat)") : bot.title,
                                     checked: botIds.contains(bot.id)) {
                            chosen = MexericaChatConnect.toggle(bot.id, in: botIds)
                        }
                    }
                }
            }
            if !botIds.isEmpty, unclassified {
                QuestionPill(title: String(localized: "All actions of this server, including new ones"), checked: allActions) {
                    allActions.toggle()
                }
                .accessibilityIdentifier("mexericaConnect.allActions")
            } else if !botIds.isEmpty {
                VStack(alignment: .leading, spacing: 6) {
                    Text("What they may do").font(Theme.Text.caption).foregroundStyle(Theme.muted)
                    FlowLayout(spacing: 8) {
                        ForEach(MexericaChatConnect.effects, id: \.self) { effect in
                            QuestionPill(title: Self.effectLabel(effect), checked: effects.contains(effect)) {
                                effects = effects.contains(effect) ? effects.filter { $0 != effect } : effects + [effect]
                            }
                        }
                    }
                }
            }
            HStack(spacing: 8) {
                QuestionPill(title: String(localized: "Back"), action: onBack)
                QuestionPill(title: String(localized: "Done")) { Task { await onDone() } }
                    .disabled(busy || (!botIds.isEmpty && (unclassified ? !allActions : effects.isEmpty))
                              || botIds.count > MexericaChatConnect.maxBots)
                    .accessibilityIdentifier("mexericaConnect.finish")
            }
        }
    }

    static func effectLabel(_ effect: String) -> String {
        switch effect {
        case "read": String(localized: "Read")
        case "create": String(localized: "Create")
        case "edit": String(localized: "Edit")
        default: String(localized: "Delete")
        }
    }

    private func loadConnections() async {
        let rows = (try? await api.connections(teamId: teamId)) ?? []
        existing = rows.filter { $0.toolkit == service?.slug && $0.status == "active" }
    }

    private func pick(_ connection: MexericaChatConnect.Connection) {
        notice = nil
        name = connection.name ?? connection.displayName
        step = .details(connection)
    }

    private func openOwnServer() async {
        notice = nil
        step = .ownServer
        if store.teams.isEmpty { await store.loadTeams() }
        servers = (try? await MexericaChatConnect.mcpServers(server: api, teamId: teamId, access: access)) ?? []
    }

    /// Reads how this chat's Bot (or the first offered) names the server; a server its permissions do not
    /// list cannot be enabled from the chat.
    private func pick(_ server: MexericaChatConnect.McpServer) async {
        notice = nil
        blocked = false
        allActions = false
        busy = true
        defer { busy = false }
        let offered = offered
        do {
            guard let choice = try await MexericaChatConnect.chooseMcp(
                server: api, teamId: teamId, server, reader: offered.thisBot ?? offered.bots.first?.id)
            else { blocked = true; step = .ownServer; return }
            self.server = server
            step = .serverDetails(choice)
        } catch {
            step = .ownServer
            notice = (String(localized: "Could not finish connecting"), error.localizedDescription)
        }
    }

    /// Sends the form's header values once, in the create call, and clears them from the form first, so
    /// nothing typed stays on screen whether the call succeeds or not.
    private func saveServer() async {
        notice = nil
        let title = String(localized: "Couldn’t save the MCP server")
        guard let input = draft.take() else {
            notice = (title, draft.validationMessage ?? title)
            return
        }
        busy = true
        defer { busy = false }
        do {
            guard let created = try await MexericaChatConnect.addMcpServer(server: api, teamId: teamId, access: access, input)
            else { return }
            draft = .init()
            servers.append(created)
            busy = false
            await pick(created)
        } catch {
            notice = (title, error.localizedDescription)
        }
    }

    private func connect() async {
        busy = true
        notice = nil
        defer { busy = false; signingIn = false }
        do {
            guard let service else { return }
            let started = try await api.start(teamId: teamId, toolkit: service.slug)
            signingIn = true
            switch await login.open(started.url) {
            case .cancelled: return
            case .failed: show(.failed)
            case .returned(let url):
                switch MexericaChatConnect.route(url, state: started.state) {
                case .foreign: show(.failed)
                case .error(let code): show(MexericaChatConnect.connectError(code))
                case .code(let code): await complete(state: started.state, code: code, asNew: false)
                }
            }
        } catch {
            let reason = MexericaChatConnect.connectError(MexericaChatConnectAPI.code(error))
            show(reason == .otherAccount ? .failed : reason)
        }
    }

    private func complete(state: String, code: String, asNew: Bool) async {
        busy = true
        defer { busy = false }
        do {
            let connection = try await api.complete(teamId: teamId, state: state, code: code, asNew: asNew)
            await loadConnections()
            pick(connection)
        } catch {
            let reason = MexericaChatConnect.connectError(MexericaChatConnectAPI.code(error))
            if reason == .otherAccount && !asNew {
                step = .otherAccount(state: state, code: code)
            } else {
                step = .choose
                show(reason == .otherAccount ? .failed : reason)
            }
        }
    }

    private func show(_ reason: MexericaChatConnect.ConnectError) {
        let message: String
        switch reason {
        case .cancelled: return
        case .limit: message = String(localized: "You reached the limit of catalog connections.")
        case .pendingLimit: message = String(localized: "Too many connections in progress. Finish or wait a few minutes.")
        case .needsSetup: message = String(localized: "This service needs setup on the server before it can be connected.")
        case .notConfigured: message = String(localized: "Connecting catalog services is not set up on this server.")
        case .otherAccount, .failed: message = String(localized: "The connection could not be finished. Try again.")
        }
        notice = (String(localized: "Could not connect the service"), message)
    }

    private func finish(_ connection: MexericaChatConnect.Connection) async {
        await finishing {
            try await MexericaChatConnect.finish(
                server: api, teamId: teamId, sessionId: question.sessionId, requestId: question.request.id,
                connection: connection, name: name, botIds: botIds, effects: effects)
        }
    }

    private func finishServer(_ choice: MexericaChatConnect.McpChoice) async {
        await finishing {
            try await MexericaChatConnect.enableAndAnswer(
                server: api, teamId: teamId, sessionId: question.sessionId, requestId: question.request.id,
                key: choice.key, botIds: botIds, effects: effects, allActions: choice.unclassified && allActions)
        }
    }

    private func finishing(_ run: () async throws -> MexericaChatConnect.FinishResult) async {
        busy = true
        notice = nil
        defer { busy = false }
        let title = String(localized: "Could not finish connecting")
        do {
            switch try await run() {
            case .answered(let answered): step = .done(answered)
            case .refused: notice = (title, String(localized: "This Bot cannot use what you chose."))
            case .tooManyBots: notice = (title, String(localized: "You can choose up to \(MexericaChatConnect.maxBots) Bots."))
            case .saved(let count):
                notice = (title, String(localized: "It was enabled for \(count) of the Bots before it failed. Check them in Bot details."))
            }
        } catch {
            notice = (title, error.localizedDescription)
        }
    }
}

/// In the Inbox a card stands where the question's page was, on the same canvas and margins.
@MainActor @ViewBuilder
func onInboxPage(_ content: some View, page: Bool, sizeClass: UserInterfaceSizeClass?) -> some View {
    if page {
        ScrollView {
            content
                .padding(.horizontal, sizeClass == .regular ? 56 : 20)
                .padding(.vertical, sizeClass == .regular ? 25 : 12)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .background(Theme.canvas.ignoresSafeArea())
    } else {
        content
    }
}
