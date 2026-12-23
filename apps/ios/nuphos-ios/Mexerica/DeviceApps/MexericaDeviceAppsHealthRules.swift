import Foundation

/// The health summary's rules (MEP-1785): which days and kinds a call may read, and how sleep and
/// workouts add up by day. Only daily figures leave the iPhone, never a sample. Free of HealthKit so
/// it tests on its own (tests/MexericaDeviceAppsTests.swift).
enum MexericaDeviceAppsHealthRules {
    typealias Failure = MexericaDeviceAppsRules.Failure

    enum Kind: String, CaseIterable, Sendable { case steps, sleep, workouts }

    static let defaultDays = 7
    static let maxDays = 31
    static let maxWorkoutsPerDay = 20
    /// Sleep from this hour on belongs to the next day, so a night counts whole on the day it ends.
    static let nightStartHour = 18

    struct Request: Equatable, Sendable {
        let kinds: [Kind]
        /// Each day asked for, by its start on this iPhone, in order.
        let days: [Date]
        /// The end of the last day.
        let end: Date
    }

    struct Workout: Equatable, Sendable {
        let type: String
        let start: Date
        let minutes: Int
    }

    private static func invalid(_ message: String) -> Failure { Failure(code: "invalid", message: message) }

    /// This iPhone's own days, whatever calendar the person reads dates in.
    static func calendar(_ zone: TimeZone = .current) -> Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        return calendar
    }

    static func dayText(_ day: Date, _ calendar: Calendar) -> String {
        let parts = calendar.dateComponents([.year, .month, .day], from: day)
        return String(format: "%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
    }

    private static func day(_ value: Any?, _ calendar: Calendar) throws -> Date? {
        guard let value else { return nil }
        let numbers = (value as? String)?.split(separator: "-", omittingEmptySubsequences: false).compactMap { Int($0) } ?? []
        guard numbers.count == 3,
              let date = calendar.date(from: DateComponents(year: numbers[0], month: numbers[1], day: numbers[2])),
              dayText(date, calendar) == value as? String
        else { throw invalid("from and to must be days as YYYY-MM-DD") }
        return calendar.startOfDay(for: date)
    }

    /// The days and kinds a call may read: at most `maxDays`, never after today, the last seven when
    /// it names none.
    static func request(_ args: [String: Any], now: Date, calendar: Calendar) throws -> Request {
        guard let names = args["kinds"] as? [String], !names.isEmpty, names.allSatisfy({ Kind(rawValue: $0) != nil })
        else { throw invalid("kinds must name steps, sleep or workouts") }
        let today = calendar.startOfDay(for: now)
        let from = try day(args["from"], calendar), to = try day(args["to"], calendar)
        guard (from == nil) == (to == nil) else { throw invalid("from and to go together") }
        let last = min(to ?? today, today)
        guard let first = from ?? calendar.date(byAdding: .day, value: 1 - defaultDays, to: today), first <= last
        else { throw invalid("from is after to or after today") }
        var days: [Date] = []
        var next = first
        while next <= last {
            guard days.count < maxDays else { throw invalid("the range is longer than \(maxDays) days") }
            days.append(next)
            next = start(after: next, calendar)
        }
        return Request(kinds: Kind.allCases.filter { names.contains($0.rawValue) }, days: days, end: next)
    }

    private static func start(after day: Date, _ calendar: Calendar) -> Date {
        calendar.startOfDay(for: calendar.date(byAdding: .day, value: 1, to: day) ?? day.addingTimeInterval(90_000))
    }

    /// The night a day's sleep is read from: from `nightStartHour` the day before to that hour.
    static func night(_ day: Date, _ calendar: Calendar) -> DateInterval {
        let before = calendar.date(byAdding: .day, value: -1, to: day) ?? day.addingTimeInterval(-86_400)
        let at = { (date: Date) in calendar.date(bySettingHour: nightStartHour, minute: 0, second: 0, of: date) ?? date }
        return DateInterval(start: at(before), end: max(at(before), at(day)))
    }

    /// Minutes asleep on each day that has any. Two devices that recorded the same hour count it once.
    static func sleepMinutes(_ asleep: [DateInterval], days: [Date], calendar: Calendar) -> [Date: Int] {
        var merged: [DateInterval] = []
        for interval in asleep.sorted(by: { $0.start < $1.start }) {
            if let last = merged.last, interval.start <= last.end {
                merged[merged.count - 1] = DateInterval(start: last.start, end: max(last.end, interval.end))
            } else {
                merged.append(interval)
            }
        }
        var out: [Date: Int] = [:]
        for day in days {
            let night = night(day, calendar)
            let seconds = merged.reduce(0) { $0 + ($1.intersection(with: night)?.duration ?? 0) }
            if seconds > 0 { out[day] = Int((seconds / 60).rounded()) }
        }
        return out
    }

    /// The answer: one row per day with only what was found, and the kinds that had nothing at all,
    /// which iOS does not tell apart from a kind the person did not allow.
    static func summary(
        _ request: Request, steps: [Date: Int], sleep: [Date: Int], workouts: [Workout], now: Date, calendar: Calendar
    ) -> [String: Any] {
        let clock = { (date: Date) -> String in
            let parts = calendar.dateComponents([.hour, .minute], from: date)
            return String(format: "%02d:%02d", parts.hour ?? 0, parts.minute ?? 0)
        }
        let byDay = Dictionary(grouping: workouts.sorted { $0.start < $1.start }) { calendar.startOfDay(for: $0.start) }
        let rows = request.days.map { day -> [String: Any] in
            var row: [String: Any] = ["date": dayText(day, calendar)]
            if request.kinds.contains(.steps), let count = steps[day] { row["steps"] = count }
            if request.kinds.contains(.sleep), let minutes = sleep[day] { row["sleepMinutes"] = minutes }
            if request.kinds.contains(.workouts), let list = byDay[day] {
                row["workouts"] = list.prefix(maxWorkoutsPerDay).map {
                    ["type": $0.type, "start": clock($0.start), "minutes": $0.minutes] as [String: Any]
                }
                if list.count > maxWorkoutsPerDay { row["moreWorkouts"] = list.count - maxWorkoutsPerDay }
            }
            return row
        }
        let keys: [Kind: String] = [.steps: "steps", .sleep: "sleepMinutes", .workouts: "workouts"]
        let missing = request.kinds.filter { kind in !rows.contains { $0[keys[kind] ?? ""] != nil } }
        return [
            "today": dayText(now, calendar), "timeZone": calendar.timeZone.identifier, "days": rows,
            "notFoundOrNoAccess": missing.map(\.rawValue),
        ]
    }
}
