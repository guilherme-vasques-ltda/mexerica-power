// Mexerica: the Calendar and Reminders write rules the iPhone and the Mac share (MEP-194): the
// person's own released calendar or list only, never a repeating reminder, the version read before a
// change, whole days for an all-day event and one occurrence of a series. And the Contacts search they
// share: a term, never the whole address book, and only the name and the allowlisted fields, a page at
// a time. And, for the Mac alone, the Notes rules: a plain-text note, as it was read, in a released
// folder. Free of EventKit, Contacts and Notes so they test on their own (tests/MexericaDeviceAppsTests.swift).
// The iPhone app builds this file with its folder, and the Mac's device-apps helper builds the same
// file (apps/desktop/local-runtime/mexerica).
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

    /// A change or removal runs only on the item the caller read under this title, as it was given:
    /// a title missing from `expected` matches none.
    static func checkTitle(have: String?, expected: [String: Any]) throws {
        if cut(have ?? "") != expected["title"] as? String { throw Failure(code: "conflict", message: changedSinceRead) }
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

// MARK: Contacts

// The iPhone searches off the main thread, so the Contacts rules belong to no actor.
nonisolated extension MexericaDeviceAppsRules {
    /// All a contact search may ask for besides the id and the name. Photos, notes, birthdays and
    /// addresses are never read.
    static let contactFields: Set<String> = ["phones", "emails", "organization"]
    static let defaultLimit = 20
    static let maxLimit = 100
    static let maxText = 4000
    /// A shorter term would match most of the address book.
    static let minQuery = 2

    /// Contacts are read with full access, or with the limited access iOS gives, where the store holds
    /// only the contacts the person picked. Any other status, an unknown one too, reads nothing.
    static func mayReadContacts(_ status: String) -> Bool { status == "authorized" || status == "limited" }

    struct ContactSearch: Equatable, Sendable {
        let query: String
        let fields: Set<String>
        let limit: Int
    }

    /// A search by a term, asking only for allowlisted fields and at most `maxLimit` contacts.
    static func contactSearch(_ args: [String: Any]) throws -> ContactSearch {
        let query = (args["query"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        if query.isEmpty { throw Failure(code: "invalid", message: "query is required") }
        if query.count < minQuery {
            throw Failure(code: "invalid", message: "query needs at least \(minQuery) characters")
        }
        guard let fields = (args["fields"] ?? [String]()) as? [String], fields.allSatisfy(contactFields.contains)
        else { throw Failure(code: "invalid", message: "fields names an unknown field") }
        guard let limit = (args["limit"] ?? defaultLimit) as? Int, (1...maxLimit).contains(limit)
        else { throw Failure(code: "invalid", message: "limit must be an integer from 1 to \(maxLimit)") }
        return ContactSearch(query: cut(query), fields: Set(fields), limit: limit)
    }

    struct Labelled: Equatable, Sendable {
        let label: String
        let value: String
    }

    /// What one contact holds of the allowlisted fields; a field not asked for stays nil, unread.
    struct Contact: Equatable, Sendable {
        let id: String
        let name: String
        let phones: [Labelled]?
        let emails: [Labelled]?
        let organization: String?
    }

    struct ContactsPage: Sendable {
        let contacts: [Contact]
        let truncated: Bool

        /// As the answer carries it: each contact with its id, its name and only the fields asked for.
        var json: [String: Any] {
            let labelled = { (items: [Labelled]) in items.map { ["label": $0.label, "value": $0.value] } }
            let rows = contacts.map { contact -> [String: Any] in
                var out: [String: Any] = ["id": contact.id, "name": contact.name]
                if let phones = contact.phones { out["phones"] = labelled(phones) }
                if let emails = contact.emails { out["emails"] = labelled(emails) }
                if let organization = contact.organization { out["organization"] = organization }
                return out
            }
            return ["contacts": rows, "truncated": truncated]
        }
    }

    /// Walks the contacts found and stops the walk at one more than `limit`: the page keeps the first
    /// `limit`, each read only when it makes the page and with only the fields asked for and its text
    /// cut, and that one more says the page is truncated. `enumerate` hands each contact found to the
    /// visitor and stops as soon as the visitor returns false, so no more than `limit + 1` are loaded.
    static func contactsPage<Found>(
        _ search: ContactSearch, enumerate: ((Found) -> Bool) throws -> Void, read: @escaping (Found) -> Contact
    ) rethrows -> ContactsPage {
        var contacts: [Contact] = []
        var truncated = false
        try enumerate { found in
            guard contacts.count < search.limit else {
                truncated = true
                return false
            }
            contacts.append(shown(read(found), search.fields))
            return true
        }
        return ContactsPage(contacts: contacts, truncated: truncated)
    }

    private static func shown(_ contact: Contact, _ fields: Set<String>) -> Contact {
        let labelled = { (items: [Labelled]?) in items?.map { Labelled(label: cut($0.label), value: cut($0.value)) } }
        let organization = contact.organization.flatMap { $0.isEmpty ? nil : cut($0) }
        return Contact(
            id: contact.id, name: cut(contact.name),
            phones: fields.contains("phones") ? labelled(contact.phones) : nil,
            emails: fields.contains("emails") ? labelled(contact.emails) : nil,
            organization: fields.contains("organization") ? organization : nil)
    }

    private static func cut(_ text: String) -> String { text.count > maxText ? String(text.prefix(maxText)) : text }
}

// MARK: Notes

// Only the Mac's helper uses these: the iPhone has no Notes access. Notes can only write a note's
// whole HTML, so a change adds plain text at the end of a note that holds plain text alone: written
// back, its HTML loses nothing. Any other note is left as it is, and the bot offers a new one.
extension MexericaDeviceAppsRules {
    static let folderNotReleased = "folder_not_released"
    static let notPlainNote =
        "only a plain-text note, not locked or shared and without attachments, is changed here; offer to create a new note instead"
    static let sharedFolder = "a shared folder is not written here; offer a new note in a folder of the person's own"

    /// What the helper reads of a note before it changes or deletes it. What Notes did not answer
    /// is nil, which counts as not writable.
    struct NoteState {
        let title: String
        let modified: Date
        let folderId: String
        let folderIsDefault: Bool
        let folderShared: Bool?
        let locked: Bool?
        let shared: Bool?
        let attachments: Int?
        let body: String
    }

    /// The only markup a plain-text note has: its lines, its empty lines and its title.
    private static let plainTags: Set<String> = ["div", "/div", "br", "h1", "/h1"]

    /// Whether a note's HTML holds plain text alone: lines in `div`s, an empty line as `br` and the
    /// title as `h1`, none with an attribute. A style, a link, a list, a table or an image is not.
    static func isPlainBody(_ html: String) -> Bool {
        var rest = Substring(html)
        while let open = rest.firstIndex(of: "<") {
            guard let close = rest[open...].firstIndex(of: ">"),
                plainTags.contains(rest[rest.index(after: open)..<close].lowercased())
            else { return false }
            rest = rest[rest.index(after: close)...]
        }
        return true
    }

    /// Text as a note's HTML: each line a `div`, an empty one a `br`, with `&`, `<`, `>` and `"`
    /// escaped, so nothing the bot sends becomes markup.
    static func noteHTML(_ text: String) -> String {
        text.split(omittingEmptySubsequences: false, whereSeparator: \.isNewline).map { line in
            line.isEmpty ? "<div><br></div>" : "<div>\(escaped(line))</div>"
        }.joined()
    }

    /// A new note's HTML: its title, on one line, as the heading Notes gives a title, then its text.
    static func newNoteBody(title: String, text: String) -> String {
        let line = title.split(whereSeparator: \.isNewline).joined(separator: " ")
        return "<div><h1>\(escaped(line))</h1></div>" + noteHTML(text)
    }

    private static func escaped<Text: StringProtocol>(_ text: Text) -> String {
        text.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;")
            .replacingOccurrences(of: ">", with: "&gt;").replacingOccurrences(of: "\"", with: "&quot;")
    }

    /// A note is written only in a folder the person released, by its id or as the default, and
    /// never in a shared one, nor in one Notes did not say is unshared.
    static func checkFolder(id: String, isDefault: Bool, shared: Bool?, released: Set<String>) throws {
        if shared != false { throw Failure(code: "unsupported", message: sharedFolder) }
        if !isReleased(id: id, isDefault: isDefault, writable: true, released: released) {
            throw Failure(code: "unsupported", message: folderNotReleased)
        }
    }

    /// A change or removal runs only on the note the caller read, under the title and version it
    /// read; then only on a plain-text note, not locked or shared and without attachments, in a
    /// folder the person released.
    static func checkNoteChange(_ note: NoteState, expected: [String: Any], released: Set<String>) throws {
        try checkTitle(have: note.title, expected: expected)
        try checkVersion(have: note.modified, expected: expected)
        if note.locked != false || note.shared != false || note.attachments != 0 || !isPlainBody(note.body) {
            throw Failure(code: "unsupported", message: notPlainNote)
        }
        try checkFolder(id: note.folderId, isDefault: note.folderIsDefault, shared: note.folderShared, released: released)
    }
}
