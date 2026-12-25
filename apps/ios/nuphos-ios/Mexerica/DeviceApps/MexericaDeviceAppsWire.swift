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
        "health": ["status", "daily_summary"],
    ]

    /// What the iPhone announces: its operations, `writes: ["keyed"]` because it keeps each write's
    /// idempotency key, and `sealed` with the apps whose answer it seals to the call's
    /// key. A server from before either reads no app under those names.
    static let announced: [String: [String]] = operations.merging(["writes": ["keyed"], "sealed": sealedApps.sorted()]) { kept, _ in kept }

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
        var operations: [String: [String]] = MexericaDeviceAppsWire.announced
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
        /// The server's key for this call, in base64, that its answer is sealed to.
        var seal: String? = nil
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
        let seal = (call["seal"] as? String).flatMap { $0.isEmpty || $0.count > 100 ? nil : $0 }
        return Call(id: id, app: app, op: op, args: call["args"] as? [String: Any] ?? [:], seal: seal)
    }

    typealias Failure = MexericaDeviceAppsRules.Failure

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

    /// Seals an answer's data to the call's key, given in base64 with the call's id; nil when it cannot.
    typealias Sealer = ([String: Any], String, String) -> [String: Any]?

    /// The apps whose answer goes back only sealed: a call for them without a key reads nothing.
    static let sealedApps: Set<String> = ["location", "health"]
    static let unsealed = "this server does not seal this answer; nothing was read"

    /// Runs one call and sends its answer, unless the wait was cancelled (the app went to the
    /// background or the account changed): then nothing runs, or its outcome is never sent.
    /// True when the answer went out.
    static func serve(
        _ call: Call,
        run: (Call) async -> Result<[String: Any], Failure>,
        seal: Sealer = { _, _, _ in nil },
        answer: (Data) async throws -> Void
    ) async throws -> Bool {
        guard !Task.isCancelled else { return false }
        let outcome: Result<[String: Any], Failure>
        if sealedApps.contains(call.app), call.seal == nil {
            outcome = .failure(Failure(code: "unsupported", message: unsealed))
        } else {
            outcome = sealed(await run(call), call, seal)
        }
        guard !Task.isCancelled else { return false }
        try await answer(result(call.id, outcome))
        return true
    }

    /// A keyed call's answer with its data sealed; a failure when sealing does not work.
    private static func sealed(
        _ outcome: Result<[String: Any], Failure>, _ call: Call, _ seal: Sealer
    ) -> Result<[String: Any], Failure> {
        guard let key = call.seal, case .success(let data) = outcome else { return outcome }
        guard let box = seal(data, key, call.id) else {
            return .failure(Failure(code: "failed", message: "the answer could not be sealed"))
        }
        return .success(box)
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

/// The iPhone's side of the Calendar and Reminders writes: an idempotency key on every write and the
/// Device apps screen's switches. The rules the Mac shares are in MexericaDeviceAppsRules.swift.
extension MexericaDeviceAppsWire {
    static let writes: Set<String> = [
        "create_event", "update_event", "delete_event", "create_reminder", "update_reminder", "delete_reminder",
    ]
    static let unconfirmed = "whether this change was saved could not be confirmed; it was not run again"

    /// The key a write carries, set by the server; nil for a read, `invalid` when a write has none.
    static func writeKey(_ op: String, _ args: [String: Any]) throws -> String? {
        guard writes.contains(op) else { return nil }
        guard let key = args["idempotencyKey"] as? String, (8...100).contains(key.count),
              key.allSatisfy({ $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "_" || $0 == "-") })
        else { throw invalid("idempotencyKey is required") }
        return key
    }

    /// A writable calendar or list for the Device apps screen; it never leaves this iPhone.
    struct DestinationItem: Equatable {
        let id: String
        let title: String
        let isDefault: Bool
        /// Kept on this iPhone alone; any other may be shared with other people.
        let local: Bool
        let released: Bool

        /// Not kept on this iPhone alone, so the screen says who else may see what a Bot adds.
        var mayBeShared: Bool { !local }
    }

    /// The offered apps a Bot may write in whose writes go only where the person released.
    static func destinationApps(_ offers: [MexericaDeviceAppsModel.Offer]) -> [String] {
        offers.filter { $0.write && MexericaDeviceAppsDestinations.apps.contains($0.app) }.map(\.app)
    }

    /// What one switch changes. The default one goes by the marker, so a new default stays released;
    /// turning it off takes back its own id too.
    static func releaseTargets(_ item: DestinationItem, on: Bool) -> [String] {
        if !item.isDefault { return [item.id] }
        return on ? [MexericaDeviceAppsRules.defaultDestination] : [MexericaDeviceAppsRules.defaultDestination, item.id]
    }

    /// At most `limit` items, and whether there were more.
    static func page<T>(_ items: [T], limit: Int) -> (items: [T], truncated: Bool) {
        (Array(items.prefix(limit)), items.count > limit)
    }
}

/// The writes this iPhone already ran, by idempotency key: the same key again gets the first
/// answer, never a second write, and one still running answers `busy`; a `busy` answer or a calendar
/// or list not released ran nothing, so its key is let go and may run again. A key is reserved in a file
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
        if case let .failure(failure) = outcome, failure.code == "busy" || MexericaDeviceAppsRules.isNotReleased(failure) {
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

/// The calendars and lists the person released to Bots on this iPhone's Device apps screen, in
/// Application Support: only ids and the `default` marker, never a title. With no file the default
/// calendar and the default list are released; a file that cannot be read releases nothing until
/// the person chooses again. Only the runner reads it for a write: a Bot's call never carries it.
@MainActor
final class MexericaDeviceAppsDestinations {
    struct Released: Codable, Equatable {
        var calendar: [String]
        var reminders: [String]
    }

    static let byDefault = Released(
        calendar: [MexericaDeviceAppsRules.defaultDestination], reminders: [MexericaDeviceAppsRules.defaultDestination])
    static let nothing = Released(calendar: [], reminders: [])
    static let apps = ["calendar", "reminders"]
    static var standardFile: URL? {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first?
            .appendingPathComponent("Mexerica/device-app-destinations.json")
    }

    private let file: URL?

    init(file: URL?) { self.file = file }

    static func isId(_ id: String) -> Bool { !id.isEmpty && id.count <= 300 }

    private static func valid(_ released: Released) -> Bool {
        [released.calendar, released.reminders].allSatisfy { $0.count <= 200 && $0.allSatisfy(isId) }
    }

    func read() -> Released {
        guard let file else { return Self.nothing }
        let data: Data
        do { data = try Data(contentsOf: file) } catch let error as CocoaError where error.code == .fileReadNoSuchFile {
            return Self.byDefault
        } catch { return Self.nothing }
        guard let released = try? JSONDecoder().decode(Released.self, from: data), Self.valid(released) else {
            return Self.nothing
        }
        return released
    }

    func released(_ app: String) -> Set<String> {
        let now = read()
        return Set(app == "calendar" ? now.calendar : app == "reminders" ? now.reminders : [])
    }

    /// Adds or removes one id, or the default with the marker; false when it was not saved.
    @discardableResult
    func set(_ app: String, _ targets: [String], on: Bool) -> Bool {
        guard let file, Self.apps.contains(app), (1...2).contains(targets.count), targets.allSatisfy(Self.isId) else {
            return false
        }
        var now = read()
        var ids = app == "calendar" ? now.calendar : now.reminders
        for target in targets {
            ids.removeAll { $0 == target }
            if on { ids.append(target) }
        }
        if app == "calendar" { now.calendar = ids } else { now.reminders = ids }
        guard Self.valid(now) else { return false }
        do {
            try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
            try JSONEncoder().encode(now).write(to: file, options: .atomic)
            return true
        } catch {
            return false
        }
    }
}
