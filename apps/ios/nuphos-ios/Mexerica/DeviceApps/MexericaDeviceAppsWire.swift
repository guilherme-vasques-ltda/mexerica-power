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
        "update_event": ["start", "title"],
        "delete_event": ["start", "title"],
        "update_reminder": ["title"],
        "delete_reminder": ["title"],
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
