import SwiftUI

/// Draws the Mexerica Plugins card (MEP-159) in place of an open question that asks for it, when the
/// server answers it (version 2), the service connects by a plain sign-in and is in the catalog, and the
/// question is this team's. Any other case shows `fallback`: the plain question an older app draws, with
/// the options the server sent. While it asks the server, a card it may draw shows a spinner instead, so
/// the plain answers never stand in for the card. In the Inbox (`page`) the card takes the whole page.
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
            case .plain: fallback()
            case .loading: onPage(ProgressView().frame(maxWidth: .infinity).accessibilityIdentifier("mexericaConnect.loading"))
            case .card(let service):
                onPage(MexericaChatConnectCard(question: question, teamId: teamId, service: service, onDismiss: onDismiss).id(question.id))
            }
        }
        .task(id: question.id) { await load() }
    }

    /// In the Inbox the card stands where the question's page was, on the same canvas and margins.
    @ViewBuilder private func onPage(_ content: some View) -> some View {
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

    private func load() async {
        decision = .pending
        guard let slug = card?.service, questions.teamId == teamId else { decision = .plain; return }
        let api = MexericaChatConnectAPI(token: store.token)
        let capabilities = await api.capabilities()
        guard MexericaChatConnect.ready(capabilities), MexericaChatConnect.startRoute(slug, capabilities) == "start" else {
            decision = .plain
            return
        }
        let found = await api.service(slug)
        guard !Task.isCancelled else { return }
        decision = MexericaChatConnect.cardService(card, capabilities: capabilities, services: found.map { [$0] } ?? [],
                                                   sameTeam: questions.teamId == teamId).map { .card($0) } ?? .plain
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
/// a connection the person already has; name it; choose the Bots that use it and what they may do. The
/// server checks all of it and answers the Bot; the app never answers this card with words.
struct MexericaChatConnectCard: View {
    @Environment(AgentStore.self) private var store
    @Environment(\.horizontalSizeClass) private var sizeClass
    let question: BotQuestion
    let teamId: String
    let service: MexericaChatConnect.Service
    let onDismiss: () -> Void

    /// The card's steps, in order. A new step (such as one's own MCP server) is a new case here and a
    /// branch in `steps`.
    enum Step: Equatable {
        case choose
        case otherAccount(state: String, code: String)
        case details(MexericaChatConnect.Connection)
        case done(MexericaChatConnect.Answered)
    }

    @State private var step = Step.choose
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

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                QuestionTitle(text: question.request.question, size: 17, identifier: "mexericaConnect.title")
                Text("\(service.name) with \(PluginsCopy.name)")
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
            await loadConnections()
        }
    }

    @ViewBuilder private var steps: some View {
        switch step {
        case .choose: choose
        case .otherAccount(let state, let code): otherAccount(state: state, code: code)
        case .details(let connection): details(connection)
        case .done(let answered):
            Group {
                if answered.forThisBot {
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

    private var choose: some View {
        VStack(alignment: .leading, spacing: 8) {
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
        let offered = offered
        return VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 4) {
                Text("Connection name").font(Theme.Text.caption).foregroundStyle(Theme.muted)
                TextField(connection.displayName, text: $name)
                    .textFieldStyle(.roundedBorder)
                    .onChange(of: name) { if name.count > 64 { name = String(name.prefix(64)) } }
                    .accessibilityIdentifier("mexericaConnect.name")
            }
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
            if !botIds.isEmpty {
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
                QuestionPill(title: String(localized: "Back")) { step = .choose; notice = nil }
                QuestionPill(title: String(localized: "Done")) { Task { await finish(connection) } }
                    .disabled(busy || (!botIds.isEmpty && effects.isEmpty) || botIds.count > MexericaChatConnect.maxBots)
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
        existing = rows.filter { $0.toolkit == service.slug && $0.status == "active" }
    }

    private func pick(_ connection: MexericaChatConnect.Connection) {
        notice = nil
        name = connection.name ?? connection.displayName
        step = .details(connection)
    }

    private func connect() async {
        busy = true
        notice = nil
        defer { busy = false; signingIn = false }
        do {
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
        busy = true
        notice = nil
        defer { busy = false }
        let title = String(localized: "Could not finish connecting")
        do {
            let result = try await MexericaChatConnect.finish(
                server: api, teamId: teamId, sessionId: question.sessionId, requestId: question.request.id,
                connection: connection, name: name, botIds: botIds, effects: effects)
            switch result {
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
