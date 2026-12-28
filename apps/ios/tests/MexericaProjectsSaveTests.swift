import Foundation

// Saving an open project form when the project changed meanwhile, against a server as strict as the real one:
// a revision per write, and 409 `project_changed` for a save over an older one. And what stays when a check fails.

private func check(_ ok: Bool, _ what: String) {
    if !ok { print("FAIL: \(what)"); exit(1) }
    print("ok: \(what)")
}

@MainActor private enum Server {
    static var row: [String: Any] = [:]
    static var lost = false
    /// What `/capabilities` answers instead of its usual body.
    static var check: Result<[String: Any], Error>?
    /// Runs once, right after the next list is read: a change that lands before the save that follows.
    static var afterList: (() -> Void)?

    static func change(_ fields: [String: Any]) {
        row = row.merging(fields) { $1 }.merging(["revision": revision + 1]) { $1 }
    }

    static func answer(_ method: String, _ path: String, _ body: Data?) throws -> Data {
        func json(_ value: Any) throws -> Data { try JSONSerialization.data(withJSONObject: value) }
        if path.hasSuffix("/capabilities"), let check { return try json(check.get()) }
        if path.hasSuffix("/capabilities") { return try json(["projects": 1, "botProjects": 1]) }
        guard method == "PATCH" else {
            defer { afterList?(); afterList = nil }
            return try json(["projects": [row]])
        }
        var fields = try JSONSerialization.jsonObject(with: body!) as! [String: Any]
        guard fields.removeValue(forKey: "expectedRevision") as? Int == revision else {
            throw AgentChatAPI.Conflict.other(code: "project_changed", message: "", status: 409)
        }
        change(fields)
        if lost { throw URLError(.timedOut) }
        return try json(row)
    }

    static var revision: Int { row["revision"] as! Int }
    static var project: MexericaProject { try! JSONDecoder().decode(MexericaProject.self, from: JSONSerialization.data(withJSONObject: row)) }
}

enum AgentChatAPI {
    enum Conflict: Error { case other(code: String?, message: String, status: Int) }
    @discardableResult
    static func send<B: Encodable>(_ method: String, _ path: String, token: String, body: B?, timeout: TimeInterval) async throws -> Data {
        try Server.answer(method, path, body.map { try JSONEncoder().encode($0) })
    }
}

@main @MainActor
struct MexericaProjectsSaveTests {
    enum Outcome: Equatable { case saved, asks, failed }

    static let two: [[String: Any]] = [["fullName": "acme/one", "branch": "main"], ["fullName": "acme/two", "branch": "main"]]

    /// The form opened on the project at revision 1.
    static func open() async -> (MexericaProjectsStore, MexericaProject, MexericaProjectDraft) {
        (Server.lost, Server.afterList, Server.check) = (false, nil, nil)
        Server.row = ["id": "p", "name": "Store", "folder": "Mexerica/store", "repos": [two[0]], "instructions": "old", "visibility": "team",
                      "memberIds": [String](), "canEdit": true, "revision": 1]
        let store = MexericaProjectsStore()
        await store.refresh(token: "t", teamId: "team")
        let project = store.project("p")!
        return (store, project, project.draft)
    }

    static func save(_ store: MexericaProjectsStore, _ opened: MexericaProject, _ draft: MexericaProjectDraft) async -> Outcome {
        do {
            _ = try await store.save(draft, over: opened)
            return .saved
        } catch {
            return error is MexericaProjectsStore.Clash ? .asks : .failed
        }
    }

    static func main() async {
        for readAgain in [false, true] {
            let when = readAgain ? ", with the list read again meanwhile" : ""
            var (store, opened, draft) = await open()
            Server.change(["repos": two, "visibility": "private"])
            if readAgain { await store.reload() }
            draft.instructions = "mine"
            var outcome = await save(store, opened, draft)
            check(outcome == .saved && Server.project.instructions == "mine" && Server.project.repos.count == 2 && Server.project.visibility == .private,
                  "changes to different fields all stay\(when)")

            (store, opened, draft) = await open()
            Server.change(["instructions": "theirs", "name": "Shop"])
            if readAgain { await store.reload() }
            draft.instructions = "mine"
            outcome = await save(store, opened, draft)
            check(outcome == .asks && Server.project.instructions == "theirs" && Server.revision == 2, "the same field asks, and nothing is saved\(when)")
            outcome = await save(store, opened, draft)
            check(outcome == .asks && Server.revision == 2, "it asks again after Keep editing\(when)")
            let latest = store.project("p")!
            outcome = await save(store, latest, draft.over(latest.draft, from: opened.draft, mine: true)!)
            check(outcome == .saved && Server.project.instructions == "mine" && Server.project.name == "Shop",
                  "Save my version keeps what only the other person changed\(when)")

            (store, opened, draft) = await open()
            Server.change(["visibility": "private"])
            if readAgain { await store.reload() }
            draft.visibility = .members
            draft.memberIds = ["u2"]
            outcome = await save(store, opened, draft)
            check(outcome == .asks && Server.project.visibility == .private, "who sees it is never changed over another person's choice without asking\(when)")
        }

        var (store, opened, draft) = await open()
        Server.change(["visibility": "members", "memberIds": ["u2", "u3"]])
        draft.visibility = .members
        draft.memberIds = ["u2"]
        var outcome = await save(store, opened, draft)
        check(outcome == .asks && Server.project.memberIds == ["u2", "u3"], "so are the people chosen")
        (store, opened, draft) = await open()
        Server.change(["visibility": "members", "memberIds": ["u3", "u2"]])
        draft.visibility = .members
        draft.memberIds = ["u2", "u3"]
        outcome = await save(store, opened, draft)
        check(outcome == .saved && Server.revision == 2, "the same change made twice does not ask")

        (store, opened, draft) = await open()
        Server.change(["name": "Shop"])
        Server.afterList = { Server.change(["instructions": "theirs"]) }
        draft.instructions = "mine"
        outcome = await save(store, opened, draft)
        check(outcome == .asks && Server.project.instructions == "theirs", "a second change while saving asks too")

        (store, opened, draft) = await open()
        Server.change(["name": "Shop"])
        draft.instructions = "mine"
        Server.lost = true
        outcome = await save(store, opened, draft)
        Server.lost = false
        check(outcome == .failed && Server.revision == 3, "a save whose answer is lost says it failed")
        outcome = await save(store, opened, draft)
        check(outcome == .saved && Server.revision == 3 && Server.project.name == "Shop" && Server.project.instructions == "mine",
              "saved again, it is there once, with the other change")
        await checks()
        print("MexericaProjectsSaveTests passed")
    }

    /// Only a server that did not answer leaves the last answer in place, for the same account and team.
    static func checks() async {
        func status(_ status: Int) -> Error { AgentChatAPI.Conflict.other(code: nil, message: "", status: status) }
        func stays(_ check: Result<[String: Any], Error>, token: String = "t", team: String = "team") async -> Bool? {
            let (store, _, _) = await open()
            Server.check = check
            await store.refresh(token: token, teamId: team)
            guard store.available == (store.project("p") != nil), store.movesBots == store.available, store.projects.isEmpty != store.available else { return nil }
            return store.available
        }
        for code in [URLError.notConnectedToInternet, .networkConnectionLost, .timedOut, .cannotConnectToHost, .cancelled] {
            check(await stays(.failure(URLError(code))) == true, "no answer (\(code.rawValue)): the projects stay")
        }
        for code in [500, 502, 503, 504, 408, 429] { check(await stays(.failure(status(code))) == true, "\(code): the projects stay") }
        for code in [400, 403, 404, 409, 410] { check(await stays(.failure(status(code))) == false, "\(code): the projects go") }
        check(await stays(.failure(NuphosFailure.unauthorized)) == false, "401: the projects go")
        check(await stays(.success([:])) == false, "projects not announced: they go")
        check(await stays(.success(["projects": 2])) == false, "a version this app does not read: they go")
        for error in [URLError(.timedOut), status(503)] {
            check(await stays(.failure(error), token: "t2") == false, "another account, no answer: nothing shows")
            check(await stays(.failure(error), team: "team2") == false, "another team, no answer: nothing shows")
        }
        let store = MexericaProjectsStore()
        Server.check = .failure(URLError(.timedOut))
        await store.refresh(token: "t", teamId: "team")
        check(!store.available, "never answered: nothing shows")
        Server.check = nil
        await store.refresh(token: "t", teamId: "team")
        check(store.available, "the next answer shows them")
    }

    /// What the app's transport throws for a 401 or for anything it cannot read.
    enum NuphosFailure: Error { case unauthorized }
}
