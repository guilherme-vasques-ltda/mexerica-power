import Foundation

/// An automation as the app's Automations page shows it (`GET /agent/triggers`). Every field a server
/// may not send yet is optional, and one row the app cannot read never hides the others.
nonisolated struct MexericaAutomation: Decodable, Equatable, Identifiable, Sendable {
    struct Place: Decodable, Equatable, Sendable { let event: String }
    struct Source: Decodable, Equatable, Sendable { let event: String? }
    struct Anomaly: Decodable, Equatable, Sendable {
        let at: String
        let reason: String?
    }

    let id: String
    var source: String? = nil
    var name: String
    var enabled: Bool
    let triggerType: String
    let userId: String?
    let targetSessionId: String?
    let messageTemplate: String?
    let scheduleDescription: String?
    let cronExpression: String?
    let timeZone: String?
    let nextRunAt: String?
    let canManage: Bool?
    let canDelete: Bool?
    let canRunNow: Bool?
    let place: Place?
    let composio: Source?
    let lastRunAt: String?
    let missedRunAt: String?
    let runAnomalies: [Anomaly]?

    enum Kind: Hashable, Sendable { case place, time, notice }

    var kind: Kind {
        switch triggerType {
        case "place": .place
        case "cron": .time
        default: .notice
        }
    }

    var placeEvent: PlaceEvent? { kind == .place ? PlaceEvent(rawValue: place?.event ?? "") : nil }

    private struct Row: Decodable {
        let automation: MexericaAutomation?
        init(from decoder: Decoder) throws { automation = try? MexericaAutomation(from: decoder) }
    }

    static func list(_ data: Data) throws -> [MexericaAutomation] {
        try JSONDecoder().decode([Row].self, from: data).compactMap(\.automation)
    }

    static func date(_ raw: String?) -> Date? {
        guard let raw else { return nil }
        let format = ISO8601DateFormatter()
        format.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return format.date(from: raw) ?? ISO8601DateFormatter().date(from: raw)
    }
}

/// One line of "Last runs".
nonisolated struct AutomationTime: Equatable, Sendable {
    enum Outcome: Equatable, Sendable { case ran, waiting, paused, offline, refused, didNotRun, cutOff, timedOut }

    let at: Date
    let outcome: Outcome

    /// Newest first. For one by place, what this device noticed and what came of it; for the others,
    /// what the server keeps: the last run and the latest ones that went wrong.
    static func of(_ automation: MexericaAutomation, starts: [PlaceStart]) -> [AutomationTime] {
        var times = starts.map { start -> AutomationTime in
            let outcome: Outcome = switch start.outcome {
            case .waiting: .waiting
            case .started: .ran
            case .paused: .paused
            case .offline: .offline
            case .refused: .refused
            }
            return AutomationTime(at: start.at, outcome: outcome)
        }
        times += (automation.runAnomalies ?? []).compactMap { anomaly in
            guard let at = MexericaAutomation.date(anomaly.at) else { return nil }
            let outcome: Outcome = switch anomaly.reason {
            case "cut-off-after-tools": .cutOff
            case "timed-out": .timedOut
            default: .didNotRun
            }
            return AutomationTime(at: at, outcome: outcome)
        }
        if let missed = MexericaAutomation.date(automation.missedRunAt), !times.contains(where: { $0.at == missed }) {
            times.append(AutomationTime(at: missed, outcome: .didNotRun))
        }
        // A start this device told of is the server's last run too, a few seconds later.
        if let last = MexericaAutomation.date(automation.lastRunAt),
           !times.contains(where: { $0.outcome == .ran && abs($0.at.timeIntervalSince(last)) < PlaceBook.staleAfter }) {
            times.append(AutomationTime(at: last, outcome: .ran))
        }
        return Array(times.sorted { $0.at > $1.at }.prefix(PlaceBook.kept))
    }
}

/// The days and the time of an automation by time, as the form edits them.
nonisolated struct AutomationSchedule: Equatable, Sendable {
    var hour = 9
    var minute = 0
    /// Calendar weekdays, 1 is Sunday.
    var days: Set<Int> = Set(1...7)

    /// nil for a rule the form cannot show, such as one day of the month: it is then left as it is.
    static func parse(_ cron: String?) -> AutomationSchedule? {
        guard let fields = cron?.split(whereSeparator: \.isWhitespace), fields.count == 5, fields[2] == "*", fields[3] == "*",
              let minute = Int(fields[0]), (0...59).contains(minute), let hour = Int(fields[1]), (0...23).contains(hour) else { return nil }
        if fields[4] == "*" { return AutomationSchedule(hour: hour, minute: minute) }
        var days = Set<Int>()
        for part in fields[4].split(separator: ",", omittingEmptySubsequences: false) {
            let ends = part.split(separator: "-", omittingEmptySubsequences: false).map { Int($0) }
            guard (1...2).contains(ends.count), let first = ends[0], let last = ends[ends.count - 1],
                  (0...7).contains(first), (0...7).contains(last), first <= last else { return nil }
            days.formUnion((first...last).map { $0 % 7 + 1 })
        }
        return AutomationSchedule(hour: hour, minute: minute, days: days)
    }

    var cron: String {
        let week = days.count == 7 ? "*" : days.sorted().map { String($0 - 1) }.joined(separator: ",")
        return "\(minute) \(hour) * * \(week)"
    }
}

/// What the form holds, and what it sends.
nonisolated struct AutomationDraft: Equatable, Sendable {
    enum Start: Hashable, Sendable { case time, arrive, leave }
    enum Problem: Equatable, Sendable { case task, bot, place, days }

    var start = Start.time
    var name = ""
    var task = ""
    var botId = ""
    var placeId: String?
    /// nil while editing one whose rule the form cannot show.
    var schedule: AutomationSchedule? = AutomationSchedule()
    var timeZone = TimeZone.current.identifier

    static let nameLimit = 100

    var event: PlaceEvent? {
        switch start {
        case .time: nil
        case .arrive: .arrive
        case .leave: .leave
        }
    }

    /// The first thing missing, one at a time.
    var problem: Problem? {
        if event != nil, placeId == nil { return .place }
        if event == nil, schedule?.days.isEmpty == true { return .days }
        if botId.isEmpty { return .bot }
        return trimmed(task).isEmpty ? .task : nil
    }

    /// The name typed, or the first words of what to do.
    var title: String {
        let typed = trimmed(name)
        if !typed.isEmpty { return String(typed.prefix(Self.nameLimit)) }
        let line = trimmed(task).split(whereSeparator: \.isNewline).first.map(String.init) ?? ""
        guard line.count > 60 else { return line }
        let cut = line.prefix(60)
        return (cut.lastIndex(of: " ").map { String(cut[..<$0]) } ?? String(cut)) + "…"
    }

    /// `POST /agent/triggers`. The place itself is not in it: only arriving or leaving is.
    func creation(teamId: String, key: String) -> [String: Any] {
        var body: [String: Any] = ["teamId": teamId, "targetSessionId": botId, "name": title, "messageTemplate": trimmed(task), "dedupeKey": key]
        if let event {
            body["triggerType"] = "place"
            body["place"] = ["event": event.rawValue]
        } else {
            body["triggerType"] = "cron"
            body["cronExpression"] = (schedule ?? AutomationSchedule()).cron
            body["timeZone"] = timeZone
        }
        return body
    }

    /// `PATCH /agent/triggers/:id`: only what changed, so nothing set elsewhere is written over.
    func changes(from before: AutomationDraft) -> [String: Any] {
        var body: [String: Any] = [:]
        if title != before.title { body["name"] = title }
        if trimmed(task) != trimmed(before.task) { body["messageTemplate"] = trimmed(task) }
        if let event {
            if event != before.event { body["place"] = ["event": event.rawValue] }
        } else if let schedule, schedule != before.schedule {
            body["cronExpression"] = schedule.cron
            body["timeZone"] = timeZone
        }
        return body
    }

    private func trimmed(_ text: String) -> String { text.trimmingCharacters(in: .whitespacesAndNewlines) }
}

extension AutomationDraft {
    init(editing automation: MexericaAutomation, placeId: String?) {
        self.init()
        switch automation.placeEvent {
        case .arrive: start = .arrive
        case .leave: start = .leave
        case nil: start = .time
        }
        name = automation.name
        task = automation.messageTemplate ?? ""
        botId = automation.targetSessionId ?? ""
        self.placeId = placeId
        schedule = automation.kind == .time ? AutomationSchedule.parse(automation.cronExpression) : nil
        timeZone = automation.timeZone ?? "UTC"
    }
}
