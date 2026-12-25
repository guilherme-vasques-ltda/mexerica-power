import Foundation

/// A Bot's earlier instructions (MEP-1792): what the server's versions.mongo.test.ts pins, and one a version behind.
@main
struct InstructionVersionsTests {
    struct Offline: Error {}

    @MainActor static var failures = 0

    @MainActor static func check(_ ok: Bool, _ what: String) {
        if !ok { failures += 1; print("FAIL: \(what)") }
    }

    @MainActor final class Server: InstructionVersionsServer {
        var announced = true
        var versions = (1...3).reversed().map { InstructionVersion(revision: $0, source: .person, createdAt: nil) }
        var refusal: Error?
        var restores: [String] = []
        var texts: [Int: String] = [:]

        func offered() async -> Bool { announced }
        func list() async throws -> [InstructionVersion] { versions }
        func text(_ revision: Int) async throws -> String { texts[revision] ?? "text \(revision)" }
        func restore(_ revision: Int, newest: Int) async throws -> String {
            restores.append("\(revision) over \(newest)")
            if let refusal { throw refusal }
            return "text \(revision)"
        }
    }

    @MainActor static func contract() throws {
        for body in ["{}", "{\"instructionVersions\":true}", "{\"instructionVersions\":2}", "<html>"] {
            check(!InstructionVersionsContract.offered(Data(body.utf8)), "\(body) is a server without versions")
        }
        check(!InstructionVersionsContract.offered(nil), "no answer is a server without versions")
        check(InstructionVersionsContract.offered(Data("{\"instructionVersions\":1}".utf8)), "version one shows them")
        let items = """
        {"items":[{"revision":1,"source":"earlier"},{"revision":3,"source":"a newer way","createdAt":"2026-12-22T10:00:00.000Z"},
        {"revision":2,"source":"import","createdAt":"2026-12-21T10:00:00Z"},{"revision":"x"}]}
        """
        let list = try InstructionVersionsContract.list(Data(items.utf8))
        check(list.map(\.revision) == [3, 2, 1], "newest first, without what cannot be read")
        check(list.map(\.source) == [nil, .imported, .earlier], "an unknown way is left out")
        check(list[0].createdAt != nil && list[1].createdAt != nil && list[2].createdAt == nil, "dates are read")
        check((try? InstructionVersionsContract.list(Data("{}".utf8))) == nil, "a strange answer is not an empty list")
        check(try InstructionVersionsContract.text(Data("{\"item\":{\"revision\":1,\"instructions\":\"Hi\"}}".utf8)) == "Hi", "one version's text")
        check(try InstructionVersionsContract.restored(Data("{\"instructions\":\"Hi\",\"revision\":4}".utf8)) == "Hi", "the restored text")
    }

    @MainActor static func restoring() async {
        let server = Server()
        let model = InstructionVersionsModel(server: server)
        await model.askOffer()
        await model.load()
        check(model.offered && model.versions?.count == 3, "the list")
        check(await model.restore() == nil && server.restores.isEmpty, "nothing picked restores nothing")
        await model.open(server.versions[2])
        check(model.opened?.instructions == "text 1" && model.opened?.same == false, "the picked text")
        check(await model.restore() == "text 1" && server.restores == ["1 over 3"], "restores over the newest on screen")

        server.refusal = Offline()
        check(await model.restore() == nil && model.problem == .restore && model.opened != nil, "a failure keeps the version open")

        server.refusal = InstructionVersionsContract.Behind()
        server.versions.insert(InstructionVersion(revision: 4, source: .bot, createdAt: nil), at: 0)
        check(await model.restore() == nil && model.problem == .changed, "a change made elsewhere is said")
        check(model.opened == nil && model.versions?.first?.revision == 4 && !model.busy, "and the list is read again")

        server.texts[4] = "text 1"
        await model.load()
        await model.open(server.versions[3])
        check(model.opened?.same == true, "the newest text has nothing to restore")
    }

    @MainActor static func main() async throws {
        try contract()
        await restoring()
        if failures > 0 { exit(1) }
        print("instruction versions tests passed")
    }
}
