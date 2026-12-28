import Foundation

/// What was done without asking and its undo (MEP-1707), by the routes' shapes Desktop and Android read.
@main
struct ActAloneTests {
    struct Offline: Error {}
    static let id = "0b7c1b9e-6f0a-4c1e-9d55-0f6f2f9f1a11"
    static let record = "\"acted\":{\"id\":\"\(id)\",\"teamId\":\"t1\"}"
    static let renamed = "{\"ok\":true,\"acted\":{\"id\":\"\(id)\",\"teamId\":\"t1\",\"kind\":\"rename\",\"title\":\"Viagem\",\"changes\":[{\"field\":\"name\",\"from\":\"Nova conversa\",\"to\":\"Viagem\"}]}}"

    @MainActor static var failures = 0

    @MainActor static func check(_ ok: Bool, _ what: String) {
        if !ok { failures += 1; print("FAIL: \(what)") }
    }

    static func json(_ text: String) -> JSONValue { JSONValue.parse(text)! }

    static func acted(_ name: String, _ output: String) -> ActedItem? { ActAloneContract.acted(toolName: name, output: json(output)) }

    @MainActor final class Server: ActAloneSource {
        var announces = true, fails = false
        var kept = AloneSettings(off: false, ask: [.person])
        var ends = ActionState.undone, now = ActionState.done
        var calls: [String] = []
        var pages: [AlonePage] = []

        private func answer<T>(_ call: String, _ value: T) throws -> T {
            calls.append(call)
            if fails { throw Offline() }
            return value
        }

        func offered() async throws -> Bool { try answer("offered", announces) }
        func settings() async throws -> AloneSettings { try answer("settings", kept) }
        func turnOff(_ off: Bool) async throws -> AloneSettings { kept = try answer("off:\(off)", AloneSettings(off: off, ask: kept.ask)); return kept }
        func askFirst(_ kind: AloneKind, _ ask: Bool) async throws -> AloneSettings {
            kept = try answer("ask:\(kind.rawValue):\(ask)", AloneSettings(off: kept.off, ask: ask ? kept.ask.union([kind]) : kept.ask.subtracting([kind])))
            return kept
        }
        func state(_ id: String) async throws -> ActionState { try answer("state", now) }
        func undo(_ id: String) async throws -> ActionState { try answer("undo", ends) }
        func changes(since: Date, cursor: String?) async throws -> AlonePage {
            let page = try answer("\(ActAloneContract.stamp(since))|\(cursor ?? "")", pages.first ?? AlonePage(entries: [], nextCursor: nil))
            pages = Array(pages.dropFirst())
            return page
        }
    }

    @MainActor static func contract() throws {
        let saved = "{\"updated\":{\"area\":\"people\",\"title\":\" Ana Souza \",\"changes\":[{\"field\":\"contact\",\"from\":\"1111\",\"to\":\"2222\"}],\(record)}}"
        let quoted = JSONValue.string(saved)
        let shapes: [JSONValue] = [json(saved), quoted, .object(["structuredContent": json(saved)]),
                                   .object(["content": .array([.object(["type": .string("text"), "text": quoted])])])]
        let ana = ActedItem(id: id, teamId: "t1", kind: .person, title: "Ana Souza", changes: [AloneChange(field: "contact", from: "1111", to: "2222")])
        for (index, shape) in shapes.enumerated() {
            check(ActAloneContract.acted(toolName: "mcp__nuphos__personal_person_update", output: shape) == ana, "a saved contact, shape \(index)")
        }
        check(acted("personal_note_create", "{\"created\":{\"title\":\"Compras\",\(record)}}")?.created == true, "a new note says so")
        let task = acted("mcp__nuphos__personal_task_update", "{\"edited\":{\"title\":\"Aluguel\",\"changes\":[{\"field\":\"priority\",\"from\":\"none\",\"to\":\"high\"}],\(record)}}")
        check(task == ActedItem(id: id, teamId: "t1", kind: .task, title: "Aluguel", changes: [AloneChange(field: "priority", from: "none", to: "high")]), "an edited task")
        check(acted("personal_task_update", "{\"edited\":{\"title\":\"Aluguel\"}}") == nil, "an edit with no undo on record")
        check(acted("rename_conversation", renamed)?.kind == .rename, "a new name")
        check(acted("mexerica_settings_propose", renamed.replacingOccurrences(of: "\"rename\"", with: "\"bot_face\""))?.kind == .botFace, "a new face")
        check(acted("other_rename_conversation_x", renamed) == nil, "another tool")
        check(acted("rename_conversation", "{\"ok\":true}") == nil, "nothing on record")
        check(acted("rename_conversation", renamed.replacingOccurrences(of: id, with: "../../x")) == nil, "an id that is not one")
        check(acted("rename_conversation", renamed.replacingOccurrences(of: "\"rename\"", with: "\"delete\"")) == nil, "a kind that cannot be undone")
        check(acted("personal_note_update", "{\"proposed\":{\"title\":\"Compras\",\(record)}}") == nil, "a proposal waits for the person")

        check(ActAloneContract.offered(Data("{\"berga\":1,\"actAlone\":1}".utf8)), "the server announces it")
        for old in ["{\"berga\":1,\"history\":1}", "{\"actAlone\":true}", "<html>"] { check(!ActAloneContract.offered(Data(old.utf8)), "not announced: \(old)") }
        check(!ActAloneContract.offered(nil), "no answer")
        let settings = try ActAloneContract.settings(Data("{\"off\":false,\"ask\":[\"note\",\"later_kind\"]}".utf8))
        check(settings == AloneSettings(off: false, ask: [.note]), "a later kind is ignored")
        check(!settings.kinds.contains(.task), "an older server gets no switch for My tasks")
        let newer = try ActAloneContract.settings(Data("{\"off\":false,\"ask\":[\"task\"],\"kinds\":[\"note\",\"task\",\"later_kind\"]}".utf8))
        check(newer == AloneSettings(off: false, ask: [.task], kinds: [.note, .task]), "a server that knows My tasks")
        check((try? ActAloneContract.settings(Data("{}".utf8))) == nil, "choices that cannot be read")

        let page = try ActAloneContract.page(Data("{\"entries\":[{\"id\":\"change:1\",\"at\":\"2026-12-22T15:01:00.000Z\",\"kind\":\"change\",\"title\":\"Compras\",\"subject\":\"note\",\"botId\":\"berga\",\"undoId\":\"\(id)\"},{\"id\":\"x\",\"kind\":\"reply\",\"at\":\"2026-12-22T15:00:00Z\"}],\"nextCursor\":\"next\",\"unavailable\":[]}".utf8))
        check(page.entries.map(\.id) == ["change:1"] && page.entries[0].undoId == id && page.nextCursor == "next", "one change, with its undo")
        for bad in ["{\"entries\":[],\"unavailable\":[\"change\"]}", "{}", ""] {
            check((try? ActAloneContract.page(Data(bad.utf8))) == nil, "an unreadable record is never an empty list: \(bad)")
        }
    }

    @MainActor static func undo() async {
        let server = Server()
        let undo = UndoModel(id: id, kind: .note, source: server)
        let early = await undo.undo()
        check(!early && server.calls.isEmpty, "nothing is undone before it can be")
        await undo.load()
        check(undo.phase == .done && undo.asking == nil, "it can still be undone")
        let done = await undo.undo()
        check(done && undo.phase == .undone && undo.asking == .offered, "undone, then the offer to ask first")
        await undo.askFirst()
        check(undo.asking == .saved && server.calls.last == "ask:note:true", "asks first from now on")
        for (ends, phase) in [(ActionState.changed, UndoModel.Phase.changed), (.gone, .gone)] {
            server.ends = ends
            let other = UndoModel(id: id, kind: .note, source: server)
            other.offer()
            let ok = await other.undo()
            check(!ok && other.phase == phase, "ends as \(phase)")
        }
        server.ends = .undone
        server.fails = true
        let offline = UndoModel(id: id, kind: .note, source: server)
        await offline.load()
        check(offline.phase == .loading, "no answer shows no button")
        offline.offer()
        _ = await offline.undo()
        check(offline.phase == .failed, "a failure can be tried again")
        server.fails = false
        let again = await offline.undo()
        check(again, "and works then")
        server.now = .undone
        let reopened = UndoModel(id: id, kind: .note, source: server)
        await reopened.load()
        check(reopened.phase == .undone && reopened.asking == nil, "reopening the app reads the undo back")
    }

    @MainActor static func settings() async {
        let old = Server()
        old.announces = false
        let none = AloneSettingsModel(source: old)
        await none.load()
        check(!none.offered && old.calls == ["offered"], "an older server is asked nothing else")
        let server = Server()
        let model = AloneSettingsModel(source: server)
        await model.load()
        check(model.offered && model.settings == AloneSettings(off: false, ask: [.person]), "the choices are read")
        server.fails = true
        await model.turnOff(true)
        check(model.saveFailed && model.settings?.off == false, "nothing changes until the server confirms")
        server.fails = false
        await model.turnOff(true)
        check(!model.saveFailed && !model.saving && model.settings?.off == true, "off")
    }

    @MainActor static func changes() async {
        func row(_ n: Int) -> AloneEntry { AloneEntry(id: "change:\(n)", at: Date(), title: "", kind: .note, botId: nil, botName: nil, changes: [], undoId: nil) }
        let server = Server()
        server.pages = [AlonePage(entries: [row(1)], nextCursor: "next"), AlonePage(entries: [row(1), row(2)], nextCursor: nil)]
        let model = AloneChangesModel(source: server) { ActAloneContract.date("2026-12-22T18:00:00.123Z")! }
        await model.load()
        check(server.calls == ["2026-11-22T18:00:00.123Z|"] && model.hasMore, "the last 30 days: \(server.calls)")
        server.fails = true
        await model.load()
        check(model.failed && model.entries?.count == 1, "a failed page keeps the list")
        server.fails = false
        await model.load()
        check(model.entries?.map(\.id) == ["change:1", "change:2"] && !model.hasMore && !model.failed, "the next page adds what is new")
        check(server.calls.last == "2026-11-22T18:00:00.123Z|next", "over the same days")
    }

    static func main() async throws {
        try contract()
        await undo()
        await settings()
        await changes()
        if failures > 0 { exit(1) }
        print("Acting alone tests passed")
    }
}
