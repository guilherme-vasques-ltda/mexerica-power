import Foundation

/// The person's "Do not disturb" as the server keeps it (`/mexerica-silence`): one per account, for
/// every device. The server decides what rings; the app only shows it and changes it.
enum NoticeSilence: Equatable {
    case off, byHand
    case until(Date)

    enum Choice: String, CaseIterable {
        case oneHour = "one_hour", twoHours = "two_hours", morning, manual, off
    }

    static let path = "mexerica-silence"
    /// Further than any choice reaches: a wrong clock, so it counts as off.
    static let longest: TimeInterval = 25 * 3_600

    static func parse(_ response: JSONValue?) -> NoticeSilence {
        guard let value = response?["silencedUntil"]?.stringValue else { return .off }
        if value == "manual" { return .byHand }
        let date = (try? Date(value, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true)))
            ?? (try? Date(value, strategy: .iso8601))
        return date.map(NoticeSilence.until) ?? .off
    }

    func active(at now: Date) -> NoticeSilence {
        guard case .until(let end) = self else { return self }
        let left = end.timeIntervalSince(now)
        return left > 0 && left <= Self.longest ? self : .off
    }

    /// The next 8:00 on this phone, as the server counts it for the time zone sent with the choice.
    static func morning(after now: Date, calendar: Calendar) -> Date? {
        calendar.nextDate(after: now, matching: DateComponents(hour: 8, minute: 0), matchingPolicy: .nextTime)
    }
}
