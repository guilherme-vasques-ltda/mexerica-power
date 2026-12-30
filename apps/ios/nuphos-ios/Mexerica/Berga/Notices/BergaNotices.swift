import Foundation

/// What the person says about a notice: show it when it happens, keep it for the daily summary, or not at all.
enum NoticeAnswer: String, CaseIterable, Sendable { case earlier, later, never }

/// One private notice from Berga.
struct BergaNotice: Equatable, Identifiable, Sendable {
    let id: String
    let title: String
    let detail: String
    let sessionId: String?
    let at: Date?
    let urgent: Bool
    /// The answers this notice takes; an older server sends none.
    let answers: [NoticeAnswer]
    /// A summary that is, or is about to be, less than daily.
    let offersDaily: Bool
    let meetingAgenda: BergaMeetingAgendaOffer?

    var isSummary: Bool { id.hasPrefix("digest.") }
}

/// A rule born from two equal answers.
struct LearnedRule: Equatable, Identifiable, Sendable {
    enum Kind: String, Sendable { case mail, meeting, pullUnblocked = "git_recovered" }
    let id: String
    let kind: Kind
    let name: String?
    let answer: NoticeAnswer
    let silenced: Int
}

/// How often the summary comes; `daily` is the person's choice of every day.
struct SummaryPace: Equatable, Sendable {
    let daily: Bool
    let everyDays: Int
}

/// `/teams/:teamId/berga/brief`, as Desktop's `parse-brief.ts` reads it.
struct BergaNotices: Equatable, Sendable {
    struct Invalid: Error {}

    let items: [BergaNotice]
    /// Kept for the daily summary.
    let later: [BergaNotice]
    /// Nil on a server that does not learn from answers.
    let learned: [LearnedRule]?
    /// The rule the last answer completed.
    let created: LearnedRule?
    /// Nil with the summary off, or on a server that cannot keep it daily.
    let pace: SummaryPace?

    init(_ json: JSONValue?) throws {
        guard let json, let rows = json["items"]?.arrayValue else { throw Invalid() }
        let all = rows.compactMap(Self.notice)
        items = all.filter(\.urgent) + all.filter { !$0.urgent }
        later = (json["later"]?.arrayValue ?? []).compactMap(Self.notice)
        let rules = json["learned"]?.arrayValue?.compactMap(Self.rule)
        learned = rules
        let made = json["ruleCreated"]?.stringValue
        created = rules?.first { $0.id == made }
        pace = Self.pace(json)
    }

    /// The kept notices the summary on screen told about, for a server that learns.
    func told(_ notice: BergaNotice) -> [String]? {
        learned != nil && notice.isSummary ? later.map(\.id) : nil
    }

    private static func pace(_ json: JSONValue) -> SummaryPace? {
        guard let preferences = json["preferences"], let daily = preferences["keepDaily"]?.boolValue,
              preferences["digest"]?.boolValue != false else { return nil }
        return SummaryPace(daily: daily, everyDays: json["cadence"]?["everyDays"]?.numberValue.flatMap { Int(exactly: $0) } ?? 1)
    }

    private static func text(_ raw: JSONValue, _ key: String) -> String? {
        raw[key]?.stringValue.flatMap { $0.isEmpty ? nil : $0 }
    }

    private static func notice(_ raw: JSONValue) -> BergaNotice? {
        guard let id = text(raw, "id") else { return nil }
        let said = (raw["answers"]?.arrayValue ?? []).compactMap(\.stringValue)
        return BergaNotice(
            id: id, title: text(raw, "title") ?? "", detail: text(raw, "detail") ?? "",
            sessionId: text(raw, "sessionId"), at: text(raw, "at").flatMap(date),
            urgent: raw["urgent"]?.boolValue == true, answers: NoticeAnswer.allCases.filter { said.contains($0.rawValue) },
            offersDaily: raw["keepDaily"]?.boolValue == true,
            meetingAgenda: raw["kind"]?.stringValue == "meeting" ? raw["meetingAgenda"].flatMap(BergaMeetingAgendaOffer.init) : nil)
    }

    private static func rule(_ raw: JSONValue) -> LearnedRule? {
        guard let id = text(raw, "id"),
              let kind = text(raw, "kind").flatMap(LearnedRule.Kind.init(rawValue:)),
              let answer = text(raw, "answer").flatMap(NoticeAnswer.init(rawValue:)) else { return nil }
        let silenced = raw["silenced"]?.numberValue.flatMap { Int(exactly: $0) } ?? 0
        return LearnedRule(id: id, kind: kind, name: text(raw, "name"), answer: answer, silenced: max(0, silenced))
    }

    private static func date(_ value: String) -> Date? {
        (try? Date(value, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true)))
            ?? (try? Date(value, strategy: .iso8601))
    }
}
