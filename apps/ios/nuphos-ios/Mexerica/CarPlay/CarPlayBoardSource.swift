import Foundation

/// The car's three tabs from the same rows the phone lists. A conversation's title, a question's text
/// and what a tool was given are read by nobody here: only whose it is, since when and how it stands.
struct CarPlayBoardSource {
    /// A turn held on a yes or no the conversation's card shows; a tool that runs on a device waits on nobody.
    private static let approvals: Set<String> = ["agent-permission", "authorization-rule"]

    let bots: [CarPlayBot]
    let waiting: [CarPlayWaiting]
    let jobs: [CarPlayJob]

    /// `bots` in the order listed; `others` are recent conversations and the ones with an open question.
    init(bots: [AgentConversation], others: [AgentConversation], teamId: String, now: Date = .now) {
        var seen = Set<String>()
        let rows = (bots + others).filter { seen.insert($0.sessionId).inserted }
        let mine = rows.filter { $0.ownsChat && !$0.isChannel && ($0.teamId ?? teamId) == teamId }
        let owners = ConversationNesting.botOwners(rows)
        let byId = Dictionary(rows.map { ($0.sessionId, $0) }, uniquingKeysWith: { first, _ in first })
        let bot = { (row: AgentConversation) -> AgentConversation? in row.isBot ? row : owners[row.sessionId].flatMap { byId[$0] } }
        let who = { (row: AgentConversation) -> CarPlayWho? in bot(row).map { CarPlayWho(name: $0.displayTitle, face: Self.face($0)) } }

        waiting = mine.compactMap { row in
            let approvals = Self.approvals(of: row)
            if !approvals.isEmpty {
                let asked = approvals.compactMap { $0["createdAt"]?.numberValue }.min()
                return CarPlayWaiting(teamId: teamId, sessionId: row.sessionId, kind: .approval, who: who(row),
                                      since: asked.map { Date(timeIntervalSince1970: $0 / 1000) })
            }
            guard row.waiting(at: now) else { return nil }
            let asked = (row.inputRequests ?? []).filter { !$0.isSnoozed(at: now) }.compactMap { $0.askedAt.flatMap(NuphosAPI.parseDate) }
            return CarPlayWaiting(teamId: teamId, sessionId: row.sessionId, kind: .question, who: who(row), since: asked.min())
        }
        let held = Set(waiting.map(\.sessionId))

        // One row for each Bot at work, however many conversations it works in.
        var working: [String: CarPlayJob] = [:]
        for row in mine where !held.contains(row.sessionId) && Self.runs(row) {
            let talksTo = bot(row)?.sessionId ?? row.sessionId
            let since = row.activeRun?.startedAt.flatMap(NuphosAPI.parseDate)
            let earliest = [working[talksTo]?.since, since].compactMap { $0 }.min()
            working[talksTo] = CarPlayJob(teamId: teamId, talksTo: talksTo, who: who(row), since: earliest)
        }
        jobs = Array(working.values)

        let asking = Set(mine.filter { held.contains($0.sessionId) }.map { bot($0)?.sessionId ?? $0.sessionId })
        self.bots = mine.filter(\.isBot).map { row in
            CarPlayBot(teamId: teamId, botId: row.sessionId, name: row.displayTitle,
                       state: asking.contains(row.sessionId) ? .waiting : working[row.sessionId] != nil ? .working : .idle,
                       avatar: row.avatar, background: row.avatarBackground)
        }
    }

    private static func face(_ bot: AgentConversation) -> CarPlayFace {
        .bot(id: bot.sessionId, avatar: bot.avatar, background: bot.avatarBackground)
    }

    private static func runs(_ row: AgentConversation) -> Bool {
        row.runtimeState.map { RuntimeObservation(snapshot: $0, observedAt: 0).turnActive } ?? (row.activeRun != nil)
    }

    private static func approvals(of row: AgentConversation) -> [JSONValue] {
        (row.runtimeState?["requests"]?.arrayValue ?? []).filter { approvals.contains($0["kind"]?.stringValue ?? "") }
    }
}
