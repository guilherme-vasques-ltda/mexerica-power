import Foundation

// The app's PermissionMode lives with the credential catalog; only its raw values matter here.
enum PermissionMode: String { case auto, bypass }

final class MemoryStorage: ApprovalStorage {
    var values: [String: String] = [:]
    var dropsWrites = false
    func string(forKey key: String) -> String? { values[key] }
    func set(_ value: Any?, forKey key: String) { if !dropsWrites { values[key] = value as? String } }
}

private var failures = 0
private func check(_ ok: Bool, _ what: String) {
    if !ok { failures += 1; print("FAIL: \(what)") }
}

/// MEP-1429: "Approve automatically" by default only on a server that announces `catastropheGuard: 1`, as on Desktop (MEP-1411).
@main
struct ApprovalDefaultTests {
    @MainActor
    static func main() async throws {
        let keys = ApprovalDefault.Keys(account: "acct")
        check(keys.mode == "nuphos.agentPermissionMode.acct", "the pick stays under the key the composer already used")

        // The server's side of the contract: the announcement and its route.
        let root = URL(fileURLWithPath: CommandLine.arguments[1])
        let capability = try String(contentsOf: root.appendingPathComponent("apps/backend/src/mexerica/command-guard/capability.ts"), encoding: .utf8)
        let routes = try String(contentsOf: root.appendingPathComponent("apps/backend/src/routes/agent/routes-conversations-avatar.ts"), encoding: .utf8)
        check(capability.contains("catastropheGuard: 1"), "the server announces catastropheGuard: 1")
        check(routes.contains("'/bots/capabilities'") && ApprovalDefault.capabilitiesPath == "agent/bots/capabilities", "the app asks the route the server answers")

        // Only exactly 1 counts.
        check(ApprovalDefault.offered(Data(#"{"catastropheGuard":1}"#.utf8)), "1 is offered")
        for body in [#"{}"#, #"{"catastropheGuard":2}"#, #"{"catastropheGuard":true}"#, #"{"catastropheGuard":"1"}"#, "not json"] {
            check(!ApprovalDefault.offered(Data(body.utf8)), "\(body) is not offered")
        }
        check(!ApprovalDefault.offered(nil), "no answer is not offered")

        // Nobody picked: asks first until the notice is saved, then approves automatically on a guarded server.
        let fresh = MemoryStorage()
        check(ApprovalDefault.resolve(fresh, keys, guarded: true) == .auto, "no notice yet asks first")
        check(!ApprovalDefault.takeNotice(fresh, keys, guarded: false), "an older server shows no notice")
        check(ApprovalDefault.takeNotice(fresh, keys, guarded: true), "the notice shows once")
        check(!ApprovalDefault.takeNotice(fresh, keys, guarded: true), "and never again")
        check(ApprovalDefault.resolve(fresh, keys, guarded: true) == .bypass, "after the notice, approves automatically")
        check(ApprovalDefault.resolve(fresh, keys, guarded: false) == .auto, "an older server keeps asking first")

        // A notice that cannot be saved never turns on Full Access.
        let readOnly = MemoryStorage()
        readOnly.dropsWrites = true
        check(!ApprovalDefault.takeNotice(readOnly, keys, guarded: true), "an unsaved notice is not taken")
        check(ApprovalDefault.resolve(readOnly, keys, guarded: true) == .auto, "and asks first")

        // A saved pick always wins.
        let picked = MemoryStorage()
        picked.values[keys.mode] = "auto"
        check(ApprovalDefault.resolve(picked, keys, guarded: true) == .auto, "a saved Ask first wins on a guarded server")
        check(!ApprovalDefault.takeNotice(picked, keys, guarded: true), "someone who picked gets no notice")
        picked.values[keys.mode] = "bypass"
        check(ApprovalDefault.resolve(picked, keys, guarded: false) == .bypass, "a saved Full Access wins on an older server")

        // The first send asks again.
        check(await ApprovalDefault.confirm(fresh, keys) { false } == .auto, "a server that stopped announcing asks first")
        check(await ApprovalDefault.confirm(fresh, keys) { true } == .bypass, "a server that still announces approves automatically")
        check(await ApprovalDefault.confirm(fresh, keys) { fresh.values[keys.mode] = "auto"; return true } == .auto, "a pick made meanwhile wins")
        fresh.values[keys.mode] = nil
        check(await ApprovalDefault.confirm(MemoryStorage(), keys) { true } == .auto, "without the notice it asks first")

        // The model: an old server, a failed read and a pick anywhere.
        let storage = MemoryStorage()
        let old = ApprovalDefaultModel(storage: storage, keys: keys) { throw URLError(.badServerResponse) }
        await old.load()
        check(old.mode == .auto && !old.noticeDue, "a failed read asks first, with no notice")
        let model = ApprovalDefaultModel(storage: storage, keys: keys) { Data(#"{"catastropheGuard":1}"#.utf8) }
        await model.load()
        check(model.noticeDue && model.mode == .bypass, "a guarded server shows the notice and approves automatically")
        model.pick(.auto)
        let again = ApprovalDefaultModel(storage: storage, keys: keys) { Data(#"{"catastropheGuard":1}"#.utf8) }
        await again.load()
        check(again.mode == .auto && !again.noticeDue, "the pick holds for the next store")

        // Stop while the server is asked: the message leaves the transcript at once and comes back to edit or resend.
        struct Message: Identifiable { let id: String }
        var hold = FirstTurnHold<String>()
        var messages = [Message(id: "m1")]
        var failed: String?
        hold.start(id: "m1", submission: "hi")
        check(hold.active, "the first turn waits for the server")
        check(hold.stop(messages: &messages, failed: &failed), "Stop catches the waiting turn")
        check(!hold.active, "the composer opens again")
        check(messages.isEmpty, "the stopped message is not left for the next send")
        check(failed == "hi", "the stopped message comes back to edit or resend")
        check(!hold.finish(id: "m1"), "the answer after Stop sends nothing")
        messages.append(Message(id: "m2"))
        hold.start(id: "m2", submission: "hi again")
        check(!hold.finish(id: "m1") && hold.active, "a late answer for the stopped turn does not release the new one")
        check(hold.finish(id: "m2") && messages.map(\.id) == ["m2"], "the new first turn goes out alone")
        check(!hold.stop(messages: &messages, failed: &failed) && messages.count == 1, "Stop with nothing waiting leaves the transcript")

        if failures > 0 { print("ApprovalDefaultTests: \(failures) failed"); exit(1) }
        print("ApprovalDefaultTests: passed")
    }
}
