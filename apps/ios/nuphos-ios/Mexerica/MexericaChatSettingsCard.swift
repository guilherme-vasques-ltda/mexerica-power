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
    @State private var announced: Int?

    private var card: MexericaChatSettings.Card? {
        MexericaChatSettings.parseCard(category: question.request.category, mexericaSettings: question.request.mexericaSettings)
    }

    var body: some View {
        Group {
            switch MexericaChatSettings.display(card, sameTeam: inTeam, announced: announced) {
            case .plain: fallback()
            case .hidden: EmptyView()
            case .loading: onPage(ProgressView().frame(maxWidth: .infinity).accessibilityIdentifier("mexericaSettings.loading"))
            case .card(let card):
                onPage(MexericaChatSettingsCard(question: question, card: card, teamId: teamId).id("\(teamId):\(question.id)"))
            }
        }
        .task(id: "\(teamId):\(question.id):\(inTeam)") {
            announced = nil
            guard card != nil, inTeam else { return }
            let version = await MexericaChatSettingsAPI(token: store.token).capabilities()
            if !Task.isCancelled { announced = version }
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

    @State private var content = MexericaChatSettings.Content.loading
    /// The decision on its way: while Authorize runs, the card says the change is being made.
    @State private var sending: MexericaChatSettings.Choice?
    @State private var notice: String?
    @State private var now = Date()
    /// The decision being sent: closing the card cancels it.
    @State private var decision: Task<Void, Never>?

    private var api: MexericaChatSettingsAPI { MexericaChatSettingsAPI(token: store.token) }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            QuestionTitle(text: question.request.question, size: 17, identifier: "mexericaSettings.title")
            switch content {
            case .loading:
                ProgressView().frame(maxWidth: .infinity, alignment: .leading)
            case .failed:
                Text("Couldn't load this settings change.")
                    .font(Theme.Text.body)
                    .foregroundStyle(.red)
                    .accessibilityIdentifier("mexericaSettings.failed")
            case .proposal(let proposal):
                details(proposal)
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
        .task { await load() }
        .task(id: content) { await follow() }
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
                .disabled(sending != nil)
            }
        }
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

    /// The screen still shows the question's own team.
    private var inTeam: Bool { store.selectedTeam?.id == teamId }

    private func load() async {
        guard inTeam else { return }
        let loaded = await MexericaChatSettings.load(server: api, card: card, sessionId: question.sessionId)
        if !Task.isCancelled { content = loaded; now = Date() }
    }

    /// Reads a change still running again, and hides the buttons when the deadline passes.
    private func follow() async {
        guard case .proposal(let proposal) = content else { return }
        switch MexericaChatSettings.shown(proposal, now: Date()) {
        case .executing:
            try? await Task.sleep(for: .seconds(2))
            if !Task.isCancelled { await load() }
        case .open:
            let left = proposal.expiresAt.timeIntervalSinceNow
            try? await Task.sleep(for: .seconds(max(0, left) + 0.5))
            if !Task.isCancelled { now = Date() }
        default:
            break
        }
    }

    private func decide(_ proposal: MexericaChatSettings.Proposal, _ choice: MexericaChatSettings.Choice) {
        guard sending == nil, inTeam, MexericaChatSettings.canDecide(proposal, now: Date()) else { return }
        sending = choice
        notice = nil
        decision = Task {
            let result = await MexericaChatSettings.decide(
                server: api, proposal: proposal, choice: choice, sessionId: question.sessionId, requestId: question.request.id)
            guard !Task.isCancelled else { return }
            switch result {
            case .decided(let next): content = .proposal(next)
            case .refused(let error, let reloaded):
                notice = MexericaChatSettings.message(error)
                content = reloaded
            }
            now = Date()
            sending = nil
            decision = nil
        }
    }
}
