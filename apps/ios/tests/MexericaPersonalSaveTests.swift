import Foundation

// A save of Notes or People whose answer is lost, against a server as strict as the real one:
// a revision per write, and a request id that answers for one text only, within 24 hours.

private func check(_ ok: Bool, _ what: String) {
    if !ok { print("FAIL: \(what)"); exit(1) }
    print("ok: \(what)")
}

@MainActor private enum Server {
    static var row: [String: Any]?
    static var lost = false
    static var down = false
    static var writes: [String] = []
    static var requests: [String: NSDictionary] = [:]

    static func put(rev: Int, _ fields: [String: Any]) { row = fields.merging(["id": "x", "rev": rev]) { $1 } }

    static func answer(_ path: String, _ body: Data?) throws -> Data {
        if down { throw URLError(.notConnectedToInternet) }
        func json(_ value: Any) throws -> Data { try JSONSerialization.data(withJSONObject: value) }
        if path.hasSuffix("/capability") {
            return try json(["personalNotes": true, "personalPeople": true, "version": 1, "noteExtras": 1, "personExtras": 1, "personLog": 1])
        }
        if path.hasSuffix("/snapshot") { return try json(["revision": 9, "people": row.map { [$0] } ?? []]) }
        if path.hasSuffix("/notes") { return try json(["notes": row.map { [$0] } ?? []]) }
        guard path.hasSuffix("/apply") else { return try json(row ?? [:]) }
        let area = path.contains("personal-notes") ? "notes" : "people"
        let command = try JSONSerialization.jsonObject(with: body!) as! [String: Any]
        let opId = command["opId"] as! String
        guard Double(opId.prefix(13))! / 1000 > Date().timeIntervalSince1970 - 86_400 else {
            throw AgentChatAPI.Conflict.other(code: "personal_\(area)_expired", message: "", status: 409)
        }
        if let first = requests[opId] {
            guard first == command as NSDictionary else {
                throw AgentChatAPI.Conflict.other(code: "personal_\(area)_duplicate", message: "", status: 409)
            }
            return try json(["ok": true])
        }
        let base = command["baseRev"] as? Int
        if base == nil ? row != nil : base != row?["rev"] as? Int {
            throw AgentChatAPI.Conflict.other(code: "personal_\(area)_conflict", message: "", status: 409)
        }
        let fields = command["fields"] as! [String: Any]
        requests[opId] = command as NSDictionary
        put(rev: (base ?? 0) + 1, fields)
        writes.append((fields["body"] ?? fields["notes"]) as! String)
        if lost { throw URLError(.timedOut) }
        return try json(["ok": true])
    }

    static func reset(_ fields: [String: Any]?) {
        row = nil
        if let fields { put(rev: 1, fields) }
        (writes, requests, lost, down) = ([], [:], false, false)
    }
}

enum AgentChatAPI {
    enum Conflict: Error { case other(code: String?, message: String, status: Int) }
    static func send<B: Encodable>(_ method: String, _ path: String, token: String, body: B?, timeout: TimeInterval, headers: [String: String]) async throws -> Data {
        try Server.answer(path, body.map { try JSONEncoder().encode($0) })
    }
}

@main @MainActor
struct MexericaPersonalSaveTests {
    static func main() async {
        await notes()
        await people()
        await history()
        print("MexericaPersonalSaveTests passed")
    }

    static func note(rev: Int, _ body: String) -> MexericaNote {
        try! JSONDecoder().decode(MexericaNote.self, from: JSONSerialization.data(withJSONObject: ["id": "x", "rev": rev, "title": "Plan", "body": body] as [String: Any]))
    }

    static func notes() async {
        let empty: [String: Any] = ["title": "Plan", "body": "", "category": "", "color": "", "pinned": false, "archived": false]
        let opened = note(rev: 1, "")
        func store() async -> MexericaNotesStore {
            let store = MexericaNotesStore(token: "t", teamId: "t", userId: "u")
            await store.load()
            return store
        }
        func save(_ store: MexericaNotesStore, _ body: String, _ existing: MexericaNote?) async -> MexericaNotesStore.WriteOutcome {
            await store.save(existing: existing, draftId: "x", title: "Plan", body: body, category: "", pinned: false, archived: false)
        }
        for (existing, what) in [(opened, "an edit"), (nil, "a new note")] {
            Server.reset(existing == nil ? nil : empty)
            let store = await store()
            Server.lost = true
            guard case .failed = await save(store, "A", existing) else { return check(false, "\(what): the lost answer reads as failed") }
            Server.lost = false
            check(await save(store, "A", existing) == .saved && Server.writes == ["A"], "\(what): the same text is not written twice")
            Server.reset(existing == nil ? nil : empty)
            Server.lost = true
            _ = await save(store, "A", existing)
            Server.lost = false
            check(await save(store, "AB", existing) == .saved && Server.writes == ["A", "AB"], "\(what): newer text follows the lost answer")
            Server.reset(existing == nil ? nil : empty)
            Server.lost = true
            _ = await save(store, "A", existing)
            _ = await save(store, "AB", existing)
            Server.lost = false
            check(await save(store, "ABC", existing) == .saved && Server.writes == ["A", "AB", "ABC"], "\(what): so does the text after two lost answers")
        }
        Server.reset(empty)
        let store = await store()
        Server.down = true
        _ = await save(store, "A", opened)
        Server.down = false
        check(await save(store, "AB", opened) == .saved && Server.writes == ["AB"], "a save that never arrived is not sent before the newer text")
        Server.reset(empty)
        Server.lost = true
        _ = await save(store, "A", opened)
        Server.lost = false
        Server.put(rev: 3, empty.merging(["body": "from the computer"]) { $1 })
        guard case .conflict(let latest) = await save(store, "AB", opened) else { return check(false, "a real change elsewhere is a conflict") }
        check(latest?.body == "from the computer" && Server.writes == ["A"], "a real change elsewhere is still a conflict and nothing is written")

        // The computer goes on from the lost text, the phone opens that version, and the computer puts the older text back.
        Server.reset(empty)
        Server.lost = true
        _ = await save(store, "A", opened)
        Server.lost = false
        let reopened = note(rev: 3, "from the computer")
        Server.put(rev: 4, empty.merging(["body": "A"]) { $1 })
        guard case .conflict(let restored) = await save(store, "AB", reopened) else {
            return check(false, "a text put back elsewhere, after this phone read a newer one, is a conflict")
        }
        check(restored?.rev == 4 && Server.writes == ["A"], "a text put back elsewhere, after this phone read a newer one, is a conflict")
    }

    static func people() async {
        let empty: [String: Any] = ["name": "Ana", "relation": "", "notes": "", "contact": "", "dates": [Any](), "routines": [Any](), "log": [Any]()]
        Server.reset(empty)
        let store = MexericaPeopleStore(token: "t", teamId: "t", userId: "u")
        await store.load()
        let ana = store.person(id: "x")
        func save(_ notes: String, _ existing: MexericaPerson?) async -> MexericaPeopleStore.WriteOutcome {
            await store.save(existing: existing, draftId: "x", name: "Ana", relation: "", contact: "", notes: notes)
        }
        Server.lost = true
        _ = await save("A", ana)
        Server.lost = false
        check(await save("AB", ana) == .saved && Server.writes == ["A", "AB"], "a contact: newer text follows the lost answer")
        Server.row = nil
        Server.lost = true
        _ = await save("A", nil)
        Server.lost = false
        check(await save("AB", nil) == .saved && Server.writes.suffix(2) == ["A", "AB"], "a new contact: newer text follows the lost answer")
        Server.lost = true
        Server.put(rev: 1, empty)
        _ = await save("ABC", ana)
        Server.lost = false
        let sent = Server.writes
        Server.put(rev: 7, empty.merging(["notes": "from the computer"]) { $1 })
        guard case .conflict(let latest) = await save("ABCD", ana) else { return check(false, "a contact changed elsewhere is a conflict") }
        check(latest?.notes == "from the computer" && Server.writes == sent, "a contact changed elsewhere is still a conflict and nothing is written")
        // Only the relation changed there: what this phone would send over it is not what it sent before.
        Server.put(rev: 8, empty.merging(["notes": "ABC", "relation": "Client"]) { $1 })
        guard case .conflict = await save("ABCD", ana) else { return check(false, "a change elsewhere to another field is a conflict") }
        check(Server.writes == sent, "a change elsewhere to another field is a conflict")
    }

    /// The server, the computer and the Bots keep the newest line last, and drop from the start past 30.
    static func history() async {
        func line(_ n: Int) -> [String: Any] { ["id": "l\(n)", "at": "2026-12-01T10:00:00Z", "text": "\(n)"] }
        func texts() -> [String] { (Server.row!["log"] as! [[String: Any]]).map { $0["text"] as! String } }
        func contact(_ log: [[String: Any]], relation: String = "") -> [String: Any] {
            ["name": "Ana", "relation": relation, "notes": "", "contact": "", "dates": [Any](), "routines": [Any](), "log": log]
        }
        func open(_ log: [[String: Any]] = []) async -> MexericaPeopleStore {
            Server.reset(contact(log))
            let store = MexericaPeopleStore(token: "t", teamId: "t", userId: "u")
            await store.load()
            return store
        }
        func add(_ store: MexericaPeopleStore, _ text: String) async -> MexericaPeopleStore.WriteOutcome {
            await store.addHistoryEntry(to: store.person(id: "x")!, text: text)
        }
        func add(over log: [[String: Any]]) async -> MexericaPeopleStore.WriteOutcome { await add(await open(log), "new") }
        check(await add(over: [line(1), line(2)]) == .saved && texts() == ["1", "2", "new"], "a history line goes after the ones there")
        check(await add(over: (1...30).map(line)) == .saved && texts() == (2...30).map(String.init) + ["new"], "past 30 lines the oldest goes")

        func lose(_ store: MexericaPeopleStore, _ text: String) async {
            Server.lost = true
            _ = await add(store, text)
            Server.lost = false
        }
        var store = await open()
        await lose(store, "A")
        check(await add(store, " A ") == .saved && texts() == ["A"], "the same line after a lost answer is there once")
        store = await open()
        await lose(store, "A")
        check(await add(store, "AB") == .saved && texts() == ["AB"], "newer text after a lost answer takes the line's place")
        store = await open()
        await lose(store, "A")
        await lose(store, "AB")
        check(await add(store, "AB") == .saved && texts() == ["AB"], "so does the text after two lost answers")
        store = await open()
        Server.down = true
        _ = await add(store, "A")
        Server.down = false
        check(await add(store, "AB") == .saved && texts() == ["AB"], "a line that never arrived is not sent before the newer text")
        store = await open()
        await lose(store, "A")
        await store.load()
        check(await add(store, "A") == .saved && texts() == ["A"], "a line already read back is not added again")
        store = await open()
        await lose(store, "A")
        await store.load()
        check(await add(store, "C") == .saved && texts() == ["A", "C"], "a line already on the page stays when another is added")
        store = await open()
        await lose(store, "A")
        await lose(store, "AB")
        await store.load()
        check(texts() == ["AB"] && store.person(id: "x")?.log.map(\.text) == ["AB"], "the page shows the line once")
        store = await open([line(1)])
        Server.put(rev: 2, contact([line(1), line(2)], relation: "Client"))
        check(await add(store, "new") == .saved && texts() == ["1", "2", "new"] && Server.row!["relation"] as? String == "Client",
              "a change made elsewhere stays, and the line goes after it")
        store = await open()
        Server.row = nil
        check(await add(store, "new") == .conflict(latest: nil) && Server.writes.isEmpty, "a contact removed elsewhere is not brought back")
    }
}
