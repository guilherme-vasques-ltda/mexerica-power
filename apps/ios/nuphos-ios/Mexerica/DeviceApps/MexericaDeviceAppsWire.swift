import Foundation

/// What a Mexerica server and this iPhone agree on for device apps (MEP-194). The server announces
/// `deviceApps.installations` on its capabilities; an older server answers 404 or leaves it out,
/// and then this iPhone never registers. Kept free of UIKit so it builds and tests on its own.
enum MexericaDeviceAppsWire {
    /// The install protocol this app speaks.
    static let installationsVersion = 1
    static let capabilitiesPath = "agent/mexerica-device-apps/capabilities"
    static let installationsPath = "agent/mexerica-device-apps/installations"
    /// How long the server holds a wait for the next call, and a margin for the request itself.
    static let waitSeconds = 25
    static let requestTimeout: TimeInterval = 40
    /// The largest answer the server takes; a bigger one goes back as a failure.
    static let maxResultBytes = 1_048_576
    /// The header that carries this install's secret on every wait and answer.
    static let credentialHeader = "x-mexerica-device-credential"
    /// The longest window `list_events` reads, the same as the Mac's helper.
    static let maxRangeDays = 92
    /// What a change or removal must say it read, all of it, the same set as the Mac's helper.
    static let expectedFields: [String: [String]] = [
        "update_event": ["start", "title", "modified"],
        "delete_event": ["start", "title", "modified"],
        "update_reminder": ["title", "modified"],
        "delete_reminder": ["title", "modified"],
    ]

    /// The operations an iPhone answers. Notes are never searched or changed on the iPhone.
    static let operations: [String: [String]] = [
        "calendar": ["status", "list_calendars", "list_events", "create_event", "update_event", "delete_event"],
        "reminders": ["status", "list_lists", "list_reminders", "create_reminder", "update_reminder", "delete_reminder"],
        "contacts": ["status", "search_contacts"],
        "location": ["status", "current_location"],
    ]

    /// True only when the server announces an install protocol this app speaks.
    static func supportsInstallations(_ data: Data) -> Bool {
        guard let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let deviceApps = json["deviceApps"] as? [String: Any],
              let version = deviceApps["installations"] as? Int
        else { return false }
        return version >= installationsVersion
    }

    /// A server's origin: scheme, host and port, lowercased; nil without a host.
    static func origin(_ url: URL) -> String? {
        guard let scheme = url.scheme?.lowercased(), let host = url.host?.lowercased(), !host.isEmpty
        else { return nil }
        return "\(scheme)://\(host)\(url.port.map { ":\($0)" } ?? "")"
    }

    struct KeychainKeys: Equatable {
        let installation: String
        let credential: String
    }

    /// Where an install's id and secret are kept: one place per server and account, so a secret
    /// only ever goes back to the server that gave it, for the person it was given to.
    static func keychainKeys(server: URL, userId: String) -> KeychainKeys? {
        guard let origin = origin(server), !userId.isEmpty else { return nil }
        let scope = "\(origin)/\(userId)"
        return .init(
            installation: "mexerica.device-apps.installation.\(scope)",
            credential: "mexerica.device-apps.credential.\(scope)")
    }

    /// A request may carry an install's secret only to the server that gave it.
    static func mayCarrySecret(to url: URL, givenBy server: URL) -> Bool {
        guard let given = origin(server) else { return false }
        return origin(url) == given
    }

    struct Registration: Encodable {
        var installationId: String?
        /// The install's secret, sent back only with its own id.
        var credential: String?
        var label: String
        var platform = "ios"
        var operations: [String: [String]] = MexericaDeviceAppsWire.operations
    }

    /// The id the server gave this install, or nil when the answer is not one.
    static func installationId(_ data: Data) -> String? {
        guard let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let id = json["installationId"] as? String, !id.isEmpty, id.count <= 100
        else { return nil }
        return id
    }

    /// What a registration answers: the install's id and, the first time only, its secret.
    struct Enrolled: Equatable {
        let id: String
        let credential: String?
    }

    static func enrolled(_ data: Data) -> Enrolled? {
        guard let id = installationId(data),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
        else { return nil }
        let credential = (json["credential"] as? String).flatMap { $0.isEmpty || $0.count > 200 ? nil : $0 }
        return Enrolled(id: id, credential: credential)
    }

    /// What the server answers on a wait or an answer once this install's secret is past its deadline.
    static let credentialExpiredCode = "device_credential_expired"

    /// True when the secret is past its deadline: the install is gone and the iPhone registers anew.
    static func credentialExpired(status: Int, _ data: Data) -> Bool {
        guard status == 401,
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let error = json["error"] as? [String: Any]
        else { return false }
        return error["code"] as? String == credentialExpiredCode
    }

    struct Call {
        let id: String
        let app: String
        let op: String
        let args: [String: Any]
    }

    /// The call in a `next` answer; nil for an empty answer or anything else.
    static func call(_ data: Data) -> Call? {
        guard !data.isEmpty,
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let call = json["call"] as? [String: Any],
              call["t"] as? String == "call", call["v"] as? Int == 1,
              let id = call["id"] as? String, !id.isEmpty, id.count <= 100,
              let app = call["app"] as? String, let op = call["op"] as? String
        else { return nil }
        return Call(id: id, app: app, op: op, args: call["args"] as? [String: Any] ?? [:])
    }

    struct Failure: Error, Equatable {
        let code: String
        let message: String
    }

    private static func invalid(_ message: String) -> Failure { Failure(code: "invalid", message: message) }

    /// The id and the whole `expected` a change or removal needs; anything missing is `invalid`.
    static func expected(_ op: String, _ args: [String: Any]) throws -> [String: Any] {
        guard let fields = expectedFields[op] else { return [:] }
        guard let id = args["id"] as? String, !id.isEmpty else { throw invalid("id is required") }
        guard let value = args["expected"], !(value is NSNull) else { throw invalid("expected is required") }
        guard let expected = value as? [String: Any] else { throw invalid("expected must be an object") }
        for name in fields {
            guard let field = expected[name], !(field is NSNull) else { throw invalid("expected.\(name) is required") }
            guard field is String else { throw invalid("expected.\(name) must be a string") }
        }
        return expected
    }

    /// A window `list_events` may read: in order, and no longer than the Mac's helper allows.
    static func checkRange(from: Date, to: Date) throws {
        if to < from { throw invalid("to is before from") }
        if to.timeIntervalSince(from) > Double(maxRangeDays) * 86_400 {
            throw invalid("the range is longer than \(maxRangeDays) days")
        }
    }

    /// Runs one call and sends its answer, unless the wait was cancelled (the app went to the
    /// background or the account changed): then nothing runs, or its outcome is never sent.
    /// True when the answer went out.
    static func serve(
        _ call: Call,
        run: (Call) async -> Result<[String: Any], Failure>,
        answer: (Data) async throws -> Void
    ) async throws -> Bool {
        guard !Task.isCancelled else { return false }
        let outcome = await run(call)
        guard !Task.isCancelled else { return false }
        try await answer(result(call.id, outcome))
        return true
    }

    /// The one answer to a call, as the server reads it.
    static func result(_ id: String, _ outcome: Result<[String: Any], Failure>) -> Data {
        var frame: [String: Any] = ["t": "result", "v": 1, "id": id]
        switch outcome {
        case .success(let data):
            frame["ok"] = true
            frame["data"] = data
        case .failure(let failure):
            frame["ok"] = false
            frame["error"] = ["code": failure.code, "message": failure.message]
        }
        if let data = try? JSONSerialization.data(withJSONObject: frame), data.count <= maxResultBytes { return data }
        return result(id, .failure(Failure(code: "failed", message: "the answer is too large to send")))
    }
}

/// The write rules of Calendar and Reminders, the same as the Mac's helper: an idempotency key on
/// every write, the version read before a change, the person's own calendar or list only, whole
/// days for an all-day event, one occurrence of a series. Free of EventKit so it tests on its own.
extension MexericaDeviceAppsWire {
    static let writes: Set<String> = [
        "create_event", "update_event", "delete_event", "create_reminder", "update_reminder", "delete_reminder",
    ]
    static let changedSinceRead = "the item changed since it was read; read it again and propose the change anew"
    static let unconfirmed = "whether this change was saved could not be confirmed; it was not run again"

    /// The key a write carries, set by the server; nil for a read, `invalid` when a write has none.
    static func writeKey(_ op: String, _ args: [String: Any]) throws -> String? {
        guard writes.contains(op) else { return nil }
        guard let key = args["idempotencyKey"] as? String, (8...100).contains(key.count),
              key.allSatisfy({ $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "_" || $0 == "-") })
        else { throw invalid("idempotencyKey is required") }
        return key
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

    /// An ISO 8601 date with its offset, with or without fractions of a second.
    static func date(_ text: String) -> Date? { isoPlain.date(from: text) ?? isoFraction.date(from: text) }

    /// A change runs only on the version the caller read: the same last change, to the second.
    static func checkVersion(have: Date?, expected: [String: Any]) throws {
        guard let text = expected["modified"] as? String, let want = date(text) else {
            throw invalid("expected.modified is required")
        }
        guard let have, abs(have.timeIntervalSince(want)) < 1 else {
            throw Failure(code: "conflict", message: changedSinceRead)
        }
    }

    static let notPrivate =
        "a write goes only to a calendar or list kept on this device alone: one in an account may be shared, and that cannot be checked"
    static let repeatingReminder =
        "a repeating reminder is one item for all its repeats, so it is not changed, completed or deleted here"

    /// Only a calendar or list kept on this device alone is shown to be private. One in an account
    /// (iCloud, CalDAV, Exchange) may be shared or published, which EventKit does not tell, so it
    /// takes no write; nor does a read-only, subscribed or birthday one.
    static func provenPrivate(writable: Bool, calendarIsLocal: Bool, sourceIsLocal: Bool) -> Bool {
        writable && calendarIsLocal && sourceIsLocal
    }

    /// A change to a repeating reminder would reach every repeat, so it is refused.
    static func checkReminderChange(repeats: Bool) throws {
        if repeats { throw Failure(code: "unsupported", message: repeatingReminder) }
    }

    /// An all-day event covers whole days where it is, an end at midnight closing the day before;
    /// a timed event keeps its exact instants, whatever the clock change between them.
    static func eventDates(start: Date, end: Date, allDay: Bool, calendar: Calendar) throws -> (Date, Date) {
        if end < start { throw invalid("end is before start") }
        guard allDay else { return (start, end) }
        let first = calendar.startOfDay(for: start)
        let last = calendar.startOfDay(for: end.addingTimeInterval(-1))
        return (first, max(first, last))
    }

    /// The one occurrence of a series the caller read: its id and its start, to the second.
    static func occurrence(id: String, start: Date, among candidates: [(id: String?, start: Date)]) -> Int? {
        candidates.firstIndex { $0.id == id && abs($0.start.timeIntervalSince(start)) < 1 }
    }

    /// At most `limit` items, and whether there were more.
    static func page<T>(_ items: [T], limit: Int) -> (items: [T], truncated: Bool) {
        (Array(items.prefix(limit)), items.count > limit)
    }
}

/// The writes this iPhone already ran, by idempotency key: the same key again gets the first
/// answer, never a second write, and one still running answers `busy`. A key is reserved in a file
/// before its write runs, so after the app restarts it never runs again: reserved but not answered,
/// or answered before, it answers `unconfirmed`. A file that is there but cannot be read or decoded
/// runs no write and is never replaced; only a missing file is an empty record. The file keeps only
/// a hash of each key, its state and when it was set; the answers stay in memory.
@MainActor
final class MexericaDeviceAppsWrites {
    typealias Outcome = Result<[String: Any], MexericaDeviceAppsWire.Failure>

    /// What the file keeps of one key, under its hash.
    struct Record: Codable {
        enum State: String, Codable { case reserved, answered }
        let state: State
        let at: Date
    }

    private struct Entry {
        let record: Record
        var running = false
        var outcome: Outcome?
    }

    static let notNoted = "this iPhone could not note the change before running it; nothing was changed"
    static let notRead = "this iPhone could not read its record of earlier changes; nothing was changed"

    /// Read from the file on first use; none while it cannot be read, so a write never replaces it.
    private var entries: [String: Entry]?
    private let file: URL?
    private let hash: (String) -> String
    private let keep: TimeInterval = 86_400
    private let now: () -> Date

    /// `file` holds the records, `hash` turns a key into the opaque name it is kept under.
    init(file: URL?, hash: @escaping (String) -> String, now: @escaping () -> Date = Date.init) {
        self.file = file
        self.hash = hash
        self.now = now
    }

    /// The file's records. Only a missing file is empty; one that cannot be read or decoded throws.
    private func load() throws -> [String: Entry] {
        guard let file else { return [:] }
        let data: Data
        do { data = try Data(contentsOf: file) } catch let error as CocoaError where error.code == .fileReadNoSuchFile {
            return [:]
        }
        return try JSONDecoder().decode([String: Record].self, from: data).mapValues { Entry(record: $0) }
    }

    func run(key: String?, _ execute: () async -> Outcome) async -> Outcome {
        guard let key else { return await execute() }
        if entries == nil { entries = try? load() }
        guard let known = entries else { return .failure(.init(code: "failed", message: Self.notRead)) }
        let id = hash(key)
        if let seen = known[id] {
            if seen.running { return .failure(.init(code: "busy", message: "this change is still running")) }
            if let outcome = seen.outcome { return outcome.map { $0.merging(["repeated": true]) { _, new in new } } }
            return .failure(.init(code: "unconfirmed", message: MexericaDeviceAppsWire.unconfirmed))
        }
        let cutoff = now().addingTimeInterval(-keep)
        entries = known.filter { $0.value.running || $0.value.record.at > cutoff }
        entries?[id] = Entry(record: Record(state: .reserved, at: now()), running: true)
        guard saved() else {
            entries?[id] = nil
            return .failure(.init(code: "failed", message: Self.notNoted))
        }
        let outcome = await execute()
        if case let .failure(failure) = outcome, failure.code == "busy" {
            entries?[id] = nil
        } else {
            entries?[id] = Entry(record: Record(state: .answered, at: now()), outcome: outcome)
        }
        _ = saved()
        return outcome
    }

    /// Writes every key's hash, state and time, nothing else; false when the file could not be.
    private func saved() -> Bool {
        guard let file, let entries else { return false }
        do {
            try FileManager.default.createDirectory(
                at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
            try JSONEncoder().encode(entries.mapValues(\.record)).write(to: file, options: .atomic)
            return true
        } catch {
            return false
        }
    }
}
