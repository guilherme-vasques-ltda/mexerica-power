import Foundation

/// The settings card a Bot's question asks for (MEP-141), as Desktop reads and answers it: a change
/// the Bot proposed, shown exactly as the server recorded it, before and after, that only the person
/// authorizes. Nothing here draws or calls anything, so it builds and is tested without UIKit.
enum MexericaChatSettings {
    /// The first card version this app draws.
    static let version = 1
    /// How long the server's answer about the card is kept.
    static let capabilitiesLifetime: TimeInterval = 5 * 60

    // MARK: - Capabilities

    /// `GET /mexerica-settings/capabilities`: the card version the server announces. An older server
    /// (404), the flag turned off or any other shape is 0, and the question stays plain.
    static func parseCapabilities(_ body: JSONValue?) -> Int {
        guard let number = body?["chatSettings"]?.numberValue, number > 0, number <= 9_007_199_254_740_991,
              number.rounded() == number else { return 0 }
        return Int(number)
    }

    static func ready(_ announced: Int) -> Bool { announced >= version }

    /// The server's answer, kept for a short while per server and account.
    struct CapabilitiesCache: Sendable {
        private var entries: [String: (version: Int, at: Date)] = [:]

        func version(for key: String, now: Date) -> Int? {
            guard let entry = entries[key], now.timeIntervalSince(entry.at) < capabilitiesLifetime,
                  now >= entry.at else { return nil }
            return entry.version
        }

        mutating func store(_ version: Int, for key: String, now: Date) {
            entries[key] = (version, now)
        }
    }

    /// The cache key: the server and a hash of the account's sign-in, never the sign-in itself.
    static func capabilitiesKey(server: String, account: String) -> String { server + "\n" + account }

    /// The card version a server announced, with the server and account it was asked for.
    struct Announcement: Equatable, Sendable {
        let key: String
        let version: Int
    }

    /// The announced version only while the screen shows the same server and account it was asked for.
    static func announced(_ announcement: Announcement?, key: String) -> Int? {
        guard let announcement, announcement.key == key else { return nil }
        return announcement.version
    }

    // MARK: - The card

    /// Who a card is for: the server, the account (a hash of its sign-in, never the sign-in), the team,
    /// the question and the proposal. Any other of them is another card, read again from the start.
    static func identity(server: String, account: String, teamId: String, questionId: String, proposalId: String) -> String {
        [server, account, teamId, questionId, proposalId].joined(separator: "\n")
    }

    struct Card: Equatable, Sendable {
        let proposalId: String
    }

    static func isId(_ text: String) -> Bool {
        text.utf8.count == 24 && text.utf8.allSatisfy { (48...57).contains($0) || (97...102).contains($0) }
    }

    /// A `preference` question with `mexericaSettings` holding nothing but a valid `proposalId`. Anything
    /// else, or a shape this app does not know, stays a plain question.
    static func parseCard(category: String?, mexericaSettings: JSONValue?) -> Card? {
        guard category == "preference", let card = mexericaSettings?.objectValue, card.keys.allSatisfy({ $0 == "proposalId" }),
              let id = card["proposalId"]?.stringValue, isId(id) else { return nil }
        return Card(proposalId: id)
    }

    /// What the app shows for a question while it asks the server whether the card is on.
    enum Display: Equatable, Sendable {
        case loading
        case plain
        case card(Card)
        /// Outside the question's own team: nothing of it, so nothing is read or answered there.
        case hidden
    }

    /// A card waits for the server's answer instead of showing the plain question, whose words would
    /// answer it without changing anything; a server without the card gets the plain question.
    /// A card whose person left the team, or whose proposal is gone, hides its question too.
    static func display(_ card: Card?, sameTeam: Bool, announced: Int?, gone: Bool = false) -> Display {
        guard let card else { return .plain }
        guard sameTeam, !gone else { return .hidden }
        guard let announced else { return .loading }
        return ready(announced) ? .card(card) : .plain
    }

    // MARK: - The proposal

    enum Status: String, CaseIterable, Equatable, Sendable {
        case open, executing, done, failed, refused, expired
    }

    /// A proposal as the server shows it: every value written by the server, never by the Bot.
    struct Proposal: Equatable, Sendable {
        let id: String
        let sessionId: String
        let setting: String
        let label: String
        let target: String
        let before: String
        let after: String
        let status: Status
        let expiresAt: Date
        var decidedAt: Date?
    }

    static func date(_ text: String) -> Date? {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let date = formatter.date(from: text) { return date }
        formatter.formatOptions = [.withInternetDateTime]
        return formatter.date(from: text)
    }

    /// The proposal, read strictly: a missing or longer value, an unknown status or a deadline that is
    /// not a date is nil, and the card shows the failure with nothing to decide.
    static func parseProposal(_ body: JSONValue?) -> Proposal? {
        func text(_ key: String, _ max: Int) -> String? {
            guard let value = body?[key]?.stringValue, value.utf16.count <= max else { return nil }
            return value
        }
        guard body?.objectValue != nil,
              let id = text("id", 24), isId(id),
              let sessionId = text("sessionId", 200), !sessionId.isEmpty,
              let setting = text("setting", 100), let label = text("label", 200), let target = text("target", 200),
              let before = text("before", 8000), let after = text("after", 8000),
              let status = body?["status"]?.stringValue.flatMap(Status.init(rawValue:)),
              let expires = text("expiresAt", 40), let expiresAt = date(expires) else { return nil }
        var decidedAt: Date?
        if let decided = body?["decidedAt"], !decided.isNull {
            guard let value = decided.stringValue, value.utf16.count <= 40, let date = date(value) else { return nil }
            decidedAt = date
        }
        return Proposal(id: id, sessionId: sessionId, setting: setting, label: label, target: target, before: before,
                        after: after, status: status, expiresAt: expiresAt, decidedAt: decidedAt)
    }

    /// The status the card shows: an open proposal past its deadline is expired.
    static func shown(_ proposal: Proposal, now: Date) -> Status {
        proposal.status == .open && proposal.expiresAt <= now ? .expired : proposal.status
    }

    /// Authorize and Keep as it is show only on an open proposal before its deadline.
    static func canDecide(_ proposal: Proposal, now: Date) -> Bool { shown(proposal, now: now) == .open }

    /// The item's name in the app's language; a setting this app does not know keeps the server's label.
    static func settingLabel(_ proposal: Proposal) -> String {
        switch proposal.setting {
        case "bot.name": String(localized: "Bot name")
        case "bot.avatar": String(localized: "Bot face")
        case "bot.model_config": String(localized: "Model settings")
        default: proposal.label
        }
    }

    /// What the card says once nothing is left to decide; nil while it is open.
    static func outcome(_ status: Status) -> String? {
        switch status {
        case .open: nil
        case .executing: String(localized: "Making the change…")
        case .done: String(localized: "Done. The setting was changed.")
        case .failed: String(localized: "The change was not made.")
        case .refused: String(localized: "Kept as it was. Nothing changed.")
        case .expired: String(localized: "This proposal expired. Nothing changed.")
        }
    }

    // MARK: - Deciding

    enum Choice: String, Sendable {
        case approve, refuse
    }

    /// A refused call: its HTTP status and the server's error code.
    struct Refusal: Error, Equatable, Sendable {
        let status: Int
        let code: String?
    }

    /// An answer the app cannot read.
    struct Unreadable: Error, Equatable, Sendable {}

    /// How a status reads: only exactly 200 is an answer. A redirect is never followed, so it, like any
    /// other success code, is an answer the app cannot read, never a refusal.
    enum Answer: Equatable, Sendable {
        case ok, refused, unreadable
    }

    static func answer(status: Int) -> Answer {
        switch status {
        case 200: .ok
        case 400...599: .refused
        default: .unreadable
        }
    }

    /// A call stopped because the card closed or moved on: nothing to show, nothing to read again.
    static func isCancellation(_ error: Error) -> Bool {
        error is CancellationError || (error as? URLError)?.code == .cancelled
    }

    enum DecideError: Equatable, Sendable {
        case signIn, notMember, notFound, decided, busy, notOpen, changed, expired, failed
        /// No answer came back, or one the app cannot read: the change may have been made.
        case uncertain
    }

    static func decideError(_ error: Error) -> DecideError {
        guard let refusal = error as? Refusal else { return .uncertain }
        switch (refusal.status, refusal.code) {
        case (_, "session_required"): return .signIn
        case (_, "chat_settings_not_member"): return .notMember
        case (_, "chat_settings_decided"): return .decided
        case (_, "chat_settings_busy"): return .busy
        case (_, "chat_settings_not_open"): return .notOpen
        case (_, "chat_settings_changed"): return .changed
        case (_, "chat_settings_expired"), (410, _): return .expired
        case (404, _): return .notFound
        case (500..., _): return .uncertain
        default: return .failed
        }
    }

    static func message(_ error: DecideError) -> String {
        switch error {
        case .signIn: String(localized: "Sign in to the app to decide settings changes.")
        case .notMember: String(localized: "You are no longer in this team. Nothing changed.")
        case .notFound: String(localized: "This settings change was not found.")
        case .decided: String(localized: "This change was already decided.")
        case .busy: String(localized: "Another change to this setting is running. Try again in a moment.")
        case .notOpen: String(localized: "This card is no longer open. Nothing changed.")
        case .changed: String(localized: "This setting changed since it was proposed. Nothing changed.")
        case .expired: String(localized: "This proposal expired. Nothing changed.")
        case .failed: String(localized: "Couldn't save your decision.")
        case .uncertain: String(localized: "We could not confirm what happened to this change.")
        }
    }

    /// What the card says after a decision that was not answered: nothing that contradicts what the
    /// server now shows, and nothing once the question is gone.
    static func notice(_ error: DecideError, _ reloaded: Content) -> String? {
        if reloaded == .gone { return nil }
        if case .proposal(let proposal) = reloaded, proposal.status != .open, error == .failed || error == .uncertain { return nil }
        return message(error)
    }

    /// After an unanswered decision the buttons stay off until a later reading shows the proposal.
    static func staysUncertain(_ error: DecideError, _ reloaded: Content, now: Date = Date()) -> Bool {
        error == .uncertain && !settles(reloaded, now: now)
    }

    /// Whether a reading ends an unanswered decision: only a proposal no longer open (running, done,
    /// failed, kept or expired), or one that is gone. Open again, or unreadable, it stays uncertain.
    static func settles(_ content: Content, now: Date = Date()) -> Bool {
        switch content {
        case .gone: true
        case .proposal(let proposal): shown(proposal, now: now) != .open
        case .loading, .failed: false
        }
    }

    /// How long the card waits before reading a running change again; nil once it has asked enough,
    /// and the card offers Check again instead.
    static let followLimit = 30

    static func followDelay(_ attempt: Int) -> Duration? {
        guard attempt >= 0, attempt < followLimit else { return nil }
        return .seconds(attempt < 5 ? 2 : 5)
    }

    protocol Server {
        /// The card version the server announces; 0 for none or any failure.
        func capabilities() async -> Int
        func proposal(_ id: String) async throws -> Proposal
        func decide(_ id: String, _ choice: Choice, sessionId: String, requestId: String) async throws -> Proposal
    }

    /// What the card holds: its proposal, or the failure to read it, with nothing to decide.
    enum Content: Equatable, Sendable {
        case loading
        case proposal(Proposal)
        case failed
        /// The person is no longer in the team, or the proposal is gone: the question is hidden.
        case gone
    }

    /// Reads the card's proposal. One written for another conversation is a failure, never a card. Nil
    /// when the read was cancelled or the card's team or account changed, before or during it.
    static func load(server: Server, card: Card, sessionId: String, valid: () -> Bool = { true }) async -> Content? {
        guard valid(), !Task.isCancelled else { return nil }
        let content: Content
        do {
            let proposal = try await server.proposal(card.proposalId)
            content = proposal.id == card.proposalId && proposal.sessionId == sessionId ? .proposal(proposal) : .failed
        } catch {
            if isCancellation(error) { return nil }
            let reason = decideError(error)
            content = reason == .notMember || reason == .notFound ? .gone : .failed
        }
        guard valid(), !Task.isCancelled else { return nil }
        return content
    }

    enum Decided: Equatable, Sendable {
        /// The server's 200: the proposal as it ended.
        case decided(Proposal)
        /// Refused: the message to show and the proposal as the server now has it.
        case refused(DecideError, Content)
        /// The card closed, or its team or account changed: nothing is shown.
        case cancelled
    }

    /// Sends the person's decision. Done is only ever the server's 200 with `done`; any error is told and
    /// the card is read again, as the server now has it.
    static func decide(server: Server, proposal: Proposal, choice: Choice, sessionId: String, requestId: String,
                       valid: () -> Bool = { true }) async -> Decided {
        guard valid(), !Task.isCancelled else { return .cancelled }
        let reason: DecideError
        do {
            let next = try await server.decide(proposal.id, choice, sessionId: sessionId, requestId: requestId)
            guard !Task.isCancelled else { return .cancelled }
            if next.id == proposal.id, next.sessionId == proposal.sessionId { return .decided(next) }
            reason = .uncertain
        } catch {
            if isCancellation(error) { return .cancelled }
            reason = decideError(error)
        }
        if reason == .notMember || reason == .notFound { return .refused(reason, .gone) }
        guard let reloaded = await load(server: server, card: Card(proposalId: proposal.id), sessionId: sessionId, valid: valid) else {
            return .cancelled
        }
        return .refused(reason, reloaded)
    }

    // MARK: - Tools

    /// What the chat shows while a Bot uses a settings tool, in the app's language: never the raw tool
    /// name, whatever prefix the runtime gives it.
    static func toolLabel(_ toolName: String) -> String? {
        switch settingsTool(toolName) {
        case "mexerica_settings_read": String(localized: "Reading the Mexerica settings")
        case "mexerica_settings_propose": String(localized: "Preparing a settings change")
        default: nil
        }
    }

    static func isSettingsTool(_ toolName: String) -> Bool { settingsTool(toolName) != nil }

    /// The settings tool a call is, whatever prefix or server title the runtime gives it; nil for any other.
    private static func settingsTool(_ toolName: String) -> String? {
        let trimmed = toolName.trimmingCharacters(in: .whitespaces)
        let items = trimmed.hasPrefix("select:") ? trimmed.dropFirst("select:".count).split(separator: ",").map(String.init) : [trimmed]
        guard items.count == 1, var name = items.first?.trimmingCharacters(in: .whitespaces) else { return nil }
        if let range = name.range(of: "__", options: .backwards) { name = String(name[range.upperBound...]) }
        if let range = name.range(of: ": ", options: .backwards) { name = String(name[range.upperBound...]) }
        name = name.trimmingCharacters(in: .whitespaces).lowercased()
        return name == "mexerica_settings_read" || name == "mexerica_settings_propose" ? name : nil
    }

    /// What a settings tool's details show in place of its raw result, which is written for the agent:
    /// a short text in the app's language, its failure when the call failed. Nil for any other tool,
    /// and for a call with no result yet.
    static func detailText(toolName: String, output: JSONValue?, errorText: String?, failed: Bool) -> String? {
        guard let tool = settingsTool(toolName) else { return nil }
        let error = failed || !(errorText ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || output?["isError"]?.boolValue == true
        if !error, output == nil || output == .null { return nil }
        let read = tool == "mexerica_settings_read"
        switch (read, error) {
        case (true, true): return String(localized: "Couldn't read the settings.")
        case (true, false): return String(localized: "Settings read.")
        case (false, true): return String(localized: "Couldn't propose the change.")
        case (false, false): return String(localized: "Change proposed. See the card to authorize it.")
        }
    }
}
