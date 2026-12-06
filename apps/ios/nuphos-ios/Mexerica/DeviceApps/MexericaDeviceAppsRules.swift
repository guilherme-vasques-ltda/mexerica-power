// Mexerica: the Calendar and Reminders write rules the iPhone and the Mac share (MEP-194): the
// person's own released calendar or list only, never a repeating reminder, the version read before a
// change, whole days for an all-day event and one occurrence of a series. Free of EventKit so they test
// on their own (tests/MexericaDeviceAppsTests.swift). The iPhone app builds this file with its folder,
// and the Mac's device-apps helper builds the same file (apps/desktop/local-runtime/mexerica).
import Foundation

enum MexericaDeviceAppsRules {
    struct Failure: Error, Equatable {
        let code: String
        let message: String
    }

    static let changedSinceRead = "the item changed since it was read; read it again and propose the change anew"
    static let repeatingReminder =
        "a repeating reminder is one item for all its repeats, so it is not changed, completed or deleted here"

    /// Stands for whichever calendar or list is the person's default when the write runs, so a new
    /// default stays released.
    static let defaultDestination = "default"

    enum Destination: String, CaseIterable {
        case calendar, list

        /// The reason a write outside the released ones answers with, put in words by the app.
        var notReleased: String { "\(rawValue)_not_released" }
    }

    /// A write refused because its calendar or list is not released changed nothing, so its key is
    /// not kept: once the person releases it, the same write runs.
    static func isNotReleased(_ failure: Failure) -> Bool {
        failure.code == "unsupported" && Destination.allCases.contains {
            failure.message == $0.notReleased || failure.message.hasPrefix("\($0.notReleased):")
        }
    }

    /// A write goes only to a writable calendar or list the person released on the Device apps
    /// screen: by its id, or as the default. A subscribed, birthday or read-only one never takes one.
    static func isReleased(id: String, isDefault: Bool, writable: Bool, released: Set<String>) -> Bool {
        writable && (released.contains(id) || (isDefault && released.contains(defaultDestination)))
    }

    /// Why a write may not go there. Not released answers its reason code, which the app puts in the
    /// person's language.
    static func checkDestination(
        _ kind: Destination, id: String, isDefault: Bool, writable: Bool, released: Set<String>,
        reason: (Destination) -> String = { $0.notReleased }
    ) throws {
        if !writable { throw Failure(code: "read_only", message: "this \(kind.rawValue) cannot be changed") }
        if !isReleased(id: id, isDefault: isDefault, writable: writable, released: released) {
            throw Failure(code: "unsupported", message: reason(kind))
        }
    }

    /// A change to a repeating reminder would reach every repeat, so it is refused.
    static func checkReminderChange(repeats: Bool) throws {
        if repeats { throw Failure(code: "unsupported", message: repeatingReminder) }
    }

    private static let isoPlain: ISO8601DateFormatter = {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime]
        return formatter
    }()
    private static let isoFraction: ISO8601DateFormatter = {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter
    }()
    private static let isoHere: ISO8601DateFormatter = {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime]
        formatter.timeZone = TimeZone.current
        return formatter
    }()

    /// An ISO 8601 date with its offset, with or without fractions of a second.
    static func date(_ text: String) -> Date? { isoPlain.date(from: text) ?? isoFraction.date(from: text) }

    /// An item's version is its last change to the millisecond.
    static func millis(_ date: Date) -> Int64 { Int64((date.timeIntervalSince1970 * 1000).rounded()) }

    /// A version as an item's `modified`: ISO 8601 in this device's zone with exactly the
    /// millisecond `millis` gives, so reading it back gives the same millisecond.
    static func versionText(_ date: Date) -> String {
        let ms = millis(date)
        let seconds = ms >= 0 ? ms / 1000 : -((999 - ms) / 1000)
        let fraction = String(ms - seconds * 1000)
        let whole = isoHere.string(from: Date(timeIntervalSince1970: TimeInterval(seconds)))
        let cut = whole.index(whole.startIndex, offsetBy: 19, limitedBy: whole.endIndex) ?? whole.endIndex
        return String(whole[..<cut]) + "." + String(repeating: "0", count: 3 - fraction.count) + fraction + whole[cut...]
    }

    /// A change or removal runs only on the version the caller read: the very same millisecond.
    static func checkVersion(have: Date?, expected: [String: Any]) throws {
        guard let text = expected["modified"] as? String, let want = date(text) else {
            throw Failure(code: "invalid", message: "expected.modified is required")
        }
        guard let have, millis(have) == millis(want) else {
            throw Failure(code: "conflict", message: changedSinceRead)
        }
    }

    /// An all-day event covers whole days where it is, an end at midnight closing the day before;
    /// a timed event keeps its exact instants, whatever the clock change between them.
    static func eventDates(start: Date, end: Date, allDay: Bool, calendar: Calendar) throws -> (Date, Date) {
        if end < start { throw Failure(code: "invalid", message: "end is before start") }
        guard allDay else { return (start, end) }
        let first = calendar.startOfDay(for: start)
        let last = calendar.startOfDay(for: end.addingTimeInterval(-1))
        return (first, max(first, last))
    }

    /// The dates a change gives an event, or nil when it names none of start, end and all-day: a
    /// change of title alone leaves the dates as they are, every day of an all-day event included.
    /// A new start alone on an all-day event keeps its stored end, which already closes its last day.
    static func changedEventDates(
        start: Date?, end: Date?, allDay: Bool?, stored: (start: Date?, end: Date?, allDay: Bool), calendar: Calendar
    ) throws -> (start: Date, end: Date, allDay: Bool)? {
        guard start != nil || end != nil || allDay != nil else { return nil }
        guard let from = start ?? stored.start, let to = end ?? stored.end else {
            throw Failure(code: "invalid", message: "start and end are required")
        }
        let isAllDay = allDay ?? stored.allDay
        if isAllDay, stored.allDay, end == nil {
            let first = calendar.startOfDay(for: from)
            if calendar.startOfDay(for: to) < first { throw Failure(code: "invalid", message: "end is before start") }
            return (first, to, true)
        }
        let (first, last) = try eventDates(start: from, end: to, allDay: isAllDay, calendar: calendar)
        return (first, last, isAllDay)
    }

    /// The one occurrence of a series the caller read: its id and its start, to the second.
    static func occurrence(id: String, start: Date, among candidates: [(id: String?, start: Date)]) -> Int? {
        candidates.firstIndex { $0.id == id && abs($0.start.timeIntervalSince(start)) < 1 }
    }
}
