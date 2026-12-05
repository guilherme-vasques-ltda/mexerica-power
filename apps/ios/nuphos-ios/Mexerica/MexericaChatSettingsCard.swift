import SwiftUI

/// Draws the settings card (MEP-141) where the open question asks for one and the server announces
/// it. Any other case shows `fallback`: the plain question an older app draws. While the server is
/// asked, the card waits instead of showing the plain answers, which would change nothing.
struct MexericaChatSettingsOr<Fallback: View>: View {
    @Environment(AgentStore.self) private var store
    let question: BotQuestion
    /// The team the question is shown in, and whether it is the team that asked it.
    let teamId: String
    let sameTeam: Bool
    var page = false
    @ViewBuilder let fallback: () -> Fallback

    @Environment(\.horizontalSizeClass) private var sizeClass
    /// The card version announced, tied to the server and account it was asked for.
    @State private var announcement: MexericaChatSettings.Announcement?
    /// The person left the team or the proposal is gone: the question is hidden too.
    @State private var gone = false

    private var card: MexericaChatSettings.Card? {
        MexericaChatSettings.parseCard(category: question.request.category, mexericaSettings: question.request.mexericaSettings)
    }

    /// The server, the account's hash, the team, the question and the proposal: any other is another card.
    private var identity: String {
        MexericaChatSettings.identity(server: MexericaChatSettingsAPI.server(store.token), account: MexericaChatSettingsAPI.account(store.token),
                                      teamId: teamId, questionId: question.id, proposalId: card?.proposalId ?? "")
    }

    private var accountKey: String {
        MexericaChatSettings.capabilitiesKey(server: MexericaChatSettingsAPI.server(store.token), account: MexericaChatSettingsAPI.account(store.token))
    }

    var body: some View {
        Group {
            switch MexericaChatSettings.display(card, sameTeam: inTeam, announced: MexericaChatSettings.announced(announcement, key: accountKey), gone: gone) {
            case .plain: fallback()
            case .hidden: EmptyView()
            case .loading: onPage(ProgressView().frame(maxWidth: .infinity).accessibilityIdentifier("mexericaSettings.loading"))
            case .card(let card):
                onPage(MexericaChatSettingsCard(question: question, card: card, teamId: teamId, identity: identity, gone: $gone).id(identity))
            }
        }
        .task(id: "\(identity):\(inTeam)") {
            announcement = nil
            gone = false
            guard card != nil, inTeam else { return }
            let key = accountKey
            let version = await MexericaChatSettingsAPI(token: store.token).capabilities()
            if !Task.isCancelled { announcement = MexericaChatSettings.Announcement(key: key, version: version) }
        }
    }

    /// In the Inbox the card stands where the question's page was, on the same canvas and margins.
    private var inTeam: Bool { sameTeam && store.selectedTeam?.id == teamId }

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
}

/// The authorization card: exactly what changes, before and after, as the server recorded it. Only
/// Authorize runs the change, on the server, with this person's session; the card never answers with
/// words, and says done only when the server says so.
struct MexericaChatSettingsCard: View {
    @Environment(AgentStore.self) private var store
    @Environment(\.horizontalSizeClass) private var sizeClass
    let question: BotQuestion
    let card: MexericaChatSettings.Card
    let teamId: String
    let identity: String
    @Binding var gone: Bool

    @State private var content = MexericaChatSettings.Content.loading
    /// The decision on its way: while Authorize runs, the card says the change is being made.
    @State private var sending: MexericaChatSettings.Choice?
    @State private var notice: String?
    @State private var now = Date()
    /// The decision being sent: closing the card cancels it.
    @State private var decision: Task<Void, Never>?
    /// A decision went unanswered: the buttons stay off until a later reading shows the proposal.
    @State private var uncertain = false
    /// Reading a running change again stopped at its limit: Check again reads it once more.
    @State private var stalled = false
    @State private var checks = 0
    /// Readings made while following; Check again, a new decision or a settled one start over.
    @State private var tries = 0

    private var api: MexericaChatSettingsAPI { MexericaChatSettingsAPI(token: store.token, valid: stillHere) }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            QuestionTitle(text: question.request.question, size: 17, identifier: "mexericaSettings.title")
            switch content {
            case .loading:
                ProgressView().frame(maxWidth: .infinity, alignment: .leading)
            case .failed, .gone:
                Text("Couldn't load this settings change.")
                    .font(Theme.Text.body)
                    .foregroundStyle(.red)
                    .accessibilityIdentifier("mexericaSettings.failed")
                checkAgain
            case .proposal(let proposal):
                details(proposal)
                if stalled { checkAgain }
            }
            if let notice {
                Text(verbatim: notice)
                    .font(Theme.Text.caption)
                    .foregroundStyle(.red)
                    .accessibilityIdentifier("mexericaSettings.notice")
            }
        }
        .padding(EdgeInsets(top: 14, leading: 16, bottom: 12, trailing: 16))
        .frame(maxWidth: .infinity, alignment: .leading)
        .raisedCard()
        .frame(maxWidth: sizeClass == .regular ? 640 : nil)
        .accessibilityIdentifier("mexericaSettings.card")
        .task(id: checks) { await load() }
        .task(id: followKey) { await follow() }
        .onDisappear { decision?.cancel(); decision = nil; sending = nil }
    }

    private func details(_ proposal: MexericaChatSettings.Proposal) -> some View {
        let status = sending == .approve ? .executing : MexericaChatSettings.shown(proposal, now: now)
        return VStack(alignment: .leading, spacing: 12) {
            Text(verbatim: "\(MexericaChatSettings.settingLabel(proposal)): \(proposal.target)")
                .font(Theme.Text.caption)
                .foregroundStyle(Theme.muted)
                .accessibilityIdentifier("mexericaSettings.setting")
            value(String(localized: "Before"), proposal.before, identifier: "mexericaSettings.before")
            value(String(localized: "After"), proposal.after, identifier: "mexericaSettings.after")
            if let outcome = MexericaChatSettings.outcome(status) {
                HStack(spacing: 8) {
                    if status == .executing { ProgressView() }
                    Text(verbatim: outcome).font(Theme.Text.body).foregroundStyle(Theme.heading)
                }
                .accessibilityIdentifier("mexericaSettings.outcome")
            } else {
                Text("Authorize by \(proposal.expiresAt.formatted(date: .abbreviated, time: .shortened))")
                    .font(Theme.Text.caption)
                    .foregroundStyle(Theme.muted)
                    .accessibilityIdentifier("mexericaSettings.deadline")
                FlowLayout(spacing: 8) {
                    QuestionPill(title: String(localized: "Authorize"), on: true) { decide(proposal, .approve) }
                        .accessibilityIdentifier("mexericaSettings.approve")
                    QuestionPill(title: String(localized: "Keep as it is")) { decide(proposal, .refuse) }
                        .accessibilityIdentifier("mexericaSettings.refuse")
                }
                .disabled(sending != nil || uncertain)
            }
        }
    }

    private var checkAgain: some View {
        Button(String(localized: "Check again")) {
            stalled = false
            tries = 0
            content = .loading
            checks += 1
        }
        .buttonStyle(.bordered)
        .accessibilityIdentifier("mexericaSettings.checkAgain")
    }

    /// A value exactly as recorded: a long one scrolls in its box, never cut.
    private func value(_ title: String, _ text: String, identifier: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(verbatim: title).font(Theme.Text.caption).foregroundStyle(Theme.muted)
            let shown = Text(verbatim: text.isEmpty ? "—" : text)
                .font(Theme.Text.body)
                .foregroundStyle(Theme.heading)
                .textSelection(.enabled)
                .frame(maxWidth: .infinity, alignment: .leading)
            ViewThatFits(in: .vertical) {
                shown.fixedSize(horizontal: false, vertical: true)
                ScrollView { shown.fixedSize(horizontal: false, vertical: true) }
            }
            .frame(maxHeight: 180)
            .accessibilityIdentifier(identifier)
        }
    }

    /// The screen still shows the card's own team, server, account and proposal: checked before every call.
    private var stillHere: () -> Bool {
        let store = store, teamId = teamId, identity = identity, questionId = question.id, proposalId = card.proposalId
        return {
            store.selectedTeam?.id == teamId && MexericaChatSettings.identity(
                server: MexericaChatSettingsAPI.server(store.token), account: MexericaChatSettingsAPI.account(store.token),
                teamId: teamId, questionId: questionId, proposalId: proposalId) == identity
        }
    }

    private func load() async {
        guard let loaded = await MexericaChatSettings.load(server: api, card: card, sessionId: question.sessionId, valid: stillHere),
              !Task.isCancelled else { return }
        show(loaded)
    }

    private func show(_ loaded: MexericaChatSettings.Content) {
        if loaded == .gone { gone = true }
        content = loaded
        now = Date()
    }

    /// What the card follows: a change still running, or a decision that went unanswered.
    private var followKey: String {
        let status = switch content {
        case .loading: "loading"
        case .failed: "failed"
        case .gone: "gone"
        case .proposal(let proposal): proposal.status.rawValue
        }
        return "\(status):\(uncertain):\(stalled)"
    }

    /// Reads a running change, or one whose decision went unanswered, again until it settles, up to a
    /// limit; then Check again. An open one hides its buttons when the deadline passes.
    private func follow() async {
        while !Task.isCancelled, !stalled {
            if !uncertain {
                guard case .proposal(let proposal) = content else { return }
                switch MexericaChatSettings.shown(proposal, now: Date()) {
                case .executing:
                    break
                case .open:
                    try? await Task.sleep(for: .seconds(max(0, proposal.expiresAt.timeIntervalSinceNow) + 0.5))
                    if !Task.isCancelled { now = Date() }
                    return
                default:
                    return
                }
            }
            guard let delay = MexericaChatSettings.followDelay(tries) else { stalled = true; return }
            tries += 1
            try? await Task.sleep(for: delay)
            guard !Task.isCancelled,
                  let loaded = await MexericaChatSettings.load(server: api, card: card, sessionId: question.sessionId, valid: stillHere),
                  !Task.isCancelled else { return }
            show(loaded)
            if uncertain, MexericaChatSettings.settles(loaded) {
                uncertain = false
                notice = nil
                tries = 0
                return
            }
        }
    }

    private func decide(_ proposal: MexericaChatSettings.Proposal, _ choice: MexericaChatSettings.Choice) {
        guard sending == nil, !uncertain, stillHere(), MexericaChatSettings.canDecide(proposal, now: Date()) else { return }
        sending = choice
        notice = nil
        tries = 0
        decision = Task {
            let result = await MexericaChatSettings.decide(
                server: api, proposal: proposal, choice: choice, sessionId: question.sessionId, requestId: question.request.id,
                valid: stillHere)
            guard !Task.isCancelled else { return }
            switch result {
            case .decided(let next): show(.proposal(next))
            case .refused(let error, let reloaded):
                notice = MexericaChatSettings.notice(error, reloaded)
                uncertain = MexericaChatSettings.staysUncertain(error, reloaded)
                show(reloaded)
            case .cancelled: break
            }
            sending = nil
            decision = nil
        }
    }
}
