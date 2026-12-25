import Foundation

/// A scheduled automation as the calendar lists it (`GET /mexerica-home/automation-runs`).
struct CalendarAutomation: Decodable, Equatable, Identifiable, Sendable {
    let id: String
    var source: String? = nil
    let name: String
    var enabled: Bool
    let canManage: Bool
    let targetSessionId: String?
    let scheduleDescription: String?
    let cronExpression: String?
    let timeZone: String?
}

/// One scheduled time. The server keeps no history of each run: `past` only says the time went by.
struct CalendarRun: Decodable, Equatable, Identifiable, Sendable {
    enum State: String, Decodable, Sendable {
        case upcoming, past, missed, failed

        init(from decoder: Decoder) throws {
            let raw = try decoder.singleValueContainer().decode(String.self)
            self = State(rawValue: raw) ?? .past
        }
    }

    let automationId: String
    let at: Date
    let state: State
    var id: String { "\(automationId)@\(at.timeIntervalSince1970)" }
}

struct AutomationRunsPage: Decodable, Equatable, Sendable {
    let truncated: Bool
    var automations: [CalendarAutomation]
    let runs: [CalendarRun]

    static let empty = AutomationRunsPage(truncated: false, automations: [], runs: [])

    static func decode(_ data: Data) throws -> AutomationRunsPage {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .custom { decoder in
            let raw = try decoder.singleValueContainer().decode(String.self)
            guard let date = AutomationCalendar.date(raw) else {
                throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Bad date: \(raw)"))
            }
            return date
        }
        return try decoder.decode(AutomationRunsPage.self, from: data)
    }
}

/// The Agenda's arithmetic (MEP-413), apart from its view: the month grid, the window one read
/// asks for, the runs of each day and the next times an automation runs. Every day is the device's.
enum AutomationCalendar {
    /// The longest window the server reads at once.
    static let maxWindow: TimeInterval = 45 * 86_400

    static func date(_ raw: String) -> Date? {
        let fractional = ISO8601DateFormatter()
        fractional.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return fractional.date(from: raw) ?? ISO8601DateFormatter().date(from: raw)
    }

    static func iso(_ date: Date) -> String { ISO8601DateFormatter().string(from: date) }

    static func startOfMonth(_ date: Date, calendar: Calendar) -> Date {
        calendar.dateInterval(of: .month, for: date)?.start ?? calendar.startOfDay(for: date)
    }

    /// Every day the month's grid shows: whole weeks, from the week the month starts in to the week it ends in.
    static func monthDays(of month: Date, calendar: Calendar) -> [Date] {
        guard let interval = calendar.dateInterval(of: .month, for: month),
              let first = calendar.dateInterval(of: .weekOfMonth, for: interval.start)?.start,
              let lastDay = calendar.date(byAdding: .day, value: -1, to: interval.end),
              let last = calendar.dateInterval(of: .weekOfMonth, for: lastDay)?.end else { return [] }
        var days: [Date] = []
        var day = first
        while day < last {
            days.append(day)
            guard let next = calendar.date(byAdding: .day, value: 1, to: day) else { break }
            day = next
        }
        return days
    }

    /// The read for a month: the month with the week before and after it, never longer than the server allows.
    static func window(for month: Date, calendar: Calendar) -> DateInterval {
        let interval = calendar.dateInterval(of: .month, for: month) ?? DateInterval(start: month, duration: 86_400)
        let from = calendar.date(byAdding: .day, value: -7, to: interval.start) ?? interval.start
        var to = calendar.date(byAdding: .day, value: 7, to: interval.end) ?? interval.end
        // A clock change inside the window can make 45 days one hour longer.
        if to.timeIntervalSince(from) > maxWindow { to = from.addingTimeInterval(maxWindow) }
        return DateInterval(start: from, end: to)
    }

    /// The runs of each day, by the day's start, in time order.
    static func runsByDay(_ runs: [CalendarRun], calendar: Calendar) -> [Date: [CalendarRun]] {
        Dictionary(grouping: runs.sorted { $0.at < $1.at }) { calendar.startOfDay(for: $0.at) }
    }

    /// The dots under a day: one per run, at most four.
    static func dots(_ count: Int) -> Int { min(max(count, 0), 4) }

    /// The next `count` times `automationId` runs after `now`.
    static func next(_ count: Int, of automationId: String, in runs: [CalendarRun], after now: Date) -> [Date] {
        Array(runs.filter { $0.automationId == automationId && $0.at > now }.map(\.at).sorted().prefix(count))
    }

    /// Hours since the day began, with the minutes as a fraction: where a time sits on the day's timeline.
    static func hours(of date: Date, calendar: Calendar) -> Double {
        let parts = calendar.dateComponents([.hour, .minute], from: date)
        return Double(parts.hour ?? 0) + Double(parts.minute ?? 0) / 60
    }

    /// The weekday initials over the grid, starting on the calendar's first weekday.
    static func weekdaySymbols(calendar: Calendar) -> [String] {
        let symbols = calendar.veryShortStandaloneWeekdaySymbols
        guard symbols.count == 7 else { return symbols }
        let first = calendar.firstWeekday - 1
        return Array(symbols[first...] + symbols[..<first])
    }

    /// Runs of automations the person can see, newest list first, joined with their automation.
    static func rows(_ runs: [CalendarRun], automations: [CalendarAutomation]) -> [(run: CalendarRun, automation: CalendarAutomation)] {
        let byId = Dictionary(automations.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        return runs.sorted { $0.at < $1.at }.compactMap { run in byId[run.automationId].map { (run, $0) } }
    }
}
