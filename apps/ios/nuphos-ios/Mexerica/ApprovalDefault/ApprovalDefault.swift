import Foundation

/// Where the pick and the notice are kept: the app's UserDefaults, a dictionary in tests.
protocol ApprovalStorage: AnyObject {
    func string(forKey key: String) -> String?
    func set(_ value: Any?, forKey key: String)
}

extension UserDefaults: ApprovalStorage {}

/// MEP-1429: the mode new conversations start in when the person never picked one, as on Desktop
/// (MEP-1411). A saved pick wins. With none, Full Access only on a server that announces the
/// destructive command check (`catastropheGuard: 1`) and once the one-time notice is saved; an
/// older server, no answer or a failed read asks first.
enum ApprovalDefault {
    static let capabilitiesPath = "agent/bots/capabilities"

    struct Keys: Equatable {
        let mode: String
        let notice: String

        /// The key the composer already saved its pick under, per account.
        init(account: String) {
            mode = "nuphos.agentPermissionMode.\(account)"
            notice = "mexerica.approvalDefaultNotice.\(account)"
        }
    }

    private struct Capabilities: Decodable { let catastropheGuard: Int? }

    /// Only `catastropheGuard: 1`: a missing key, an old server or any other value does not count.
    static func offered(_ body: Data?) -> Bool {
        guard let body, let read = try? JSONDecoder().decode(Capabilities.self, from: body) else { return false }
        return read.catastropheGuard == 1
    }

    /// The saved pick; nil when there is none.
    static func saved(_ storage: ApprovalStorage, _ keys: Keys) -> PermissionMode? {
        guard let raw = storage.string(forKey: keys.mode) else { return nil }
        return raw == PermissionMode.bypass.rawValue ? .bypass : .auto
    }

    static func noticeRecorded(_ storage: ApprovalStorage, _ keys: Keys) -> Bool {
        storage.string(forKey: keys.notice) != nil
    }

    static func resolve(_ storage: ApprovalStorage, _ keys: Keys, guarded: Bool) -> PermissionMode {
        saved(storage, keys) ?? (guarded && noticeRecorded(storage, keys) ? .bypass : .auto)
    }

    /// Once, for someone who never picked, on a server that checks; true only when the mark reads back.
    static func takeNotice(_ storage: ApprovalStorage, _ keys: Keys, guarded: Bool) -> Bool {
        guard guarded, saved(storage, keys) == nil, !noticeRecorded(storage, keys) else { return false }
        storage.set("1", forKey: keys.notice)
        return noticeRecorded(storage, keys)
    }

    /// Right before a first turn in Full Access nobody picked: a pick saved anywhere wins, including one
    /// made while the server is asked; with none the server is asked again, and any doubt asks first.
    static func confirm(_ storage: ApprovalStorage, _ keys: Keys, revalidate: () async -> Bool) async -> PermissionMode {
        if let picked = saved(storage, keys) { return picked }
        guard noticeRecorded(storage, keys) else { return .auto }
        let guarded = await revalidate()
        return saved(storage, keys) ?? (guarded ? .bypass : .auto)
    }
}

/// The first turn while the server is asked again. Stop takes it out of the transcript at once and
/// hands it back to edit or send again, so a later send starts the conversation afresh and never
/// carries it; the answer that comes back after Stop sends nothing.
struct FirstTurnHold<Submission> {
    private var held: (id: String, submission: Submission?)?

    var active: Bool { held != nil }

    mutating func start(id: String, submission: Submission?) {
        held = (id, submission)
    }

    /// Stop while the server is asked: false when nothing was waiting.
    mutating func stop<Message: Identifiable>(messages: inout [Message], failed: inout Submission?) -> Bool where Message.ID == String {
        guard let turn = held else { return false }
        held = nil
        messages.removeAll { $0.id == turn.id }
        failed = turn.submission
        return true
    }

    /// The server answered: true only when this turn still waits to go out.
    mutating func finish(id: String) -> Bool {
        guard held?.id == id else { return false }
        held = nil
        return true
    }
}
