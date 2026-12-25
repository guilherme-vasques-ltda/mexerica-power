import Foundation
import Observation

/// How a version came to be, as the server tells it (MEP-1792).
enum InstructionSource: String {
    case person, card, bot, restore, earlier
    case imported = "import"
}

struct InstructionVersion: Identifiable, Equatable {
    let revision: Int
    /// Nil when a newer server names a way this app does not know.
    let source: InstructionSource?
    /// Nil for the text a Bot had before its history began.
    let createdAt: Date?

    var id: Int { revision }
}

enum InstructionVersionsContract {
    struct Unreadable: Error {}
    /// There is a version newer than the ones on screen.
    struct Behind: Error {}

    /// Only `instructionVersions: 1` counts: an older server keeps the editor as it was.
    static func offered(_ body: Data?) -> Bool { announces(body, "instructionVersions") }

    /// A server that keeps the versions but erases none shows them without the way to delete.
    static func deletes(_ body: Data?) -> Bool { announces(body, "instructionVersionDelete") }

    private static func announces(_ body: Data?, _ feature: String) -> Bool {
        guard let body, let json = try? JSONDecoder().decode(JSONValue.self, from: body) else { return false }
        return json[feature]?.numberValue == 1
    }

    /// Newest first; an answer this app cannot read is an error, never an empty list.
    static func list(_ body: Data) throws -> [InstructionVersion] {
        guard let items = try JSONDecoder().decode(JSONValue.self, from: body)["items"]?.arrayValue else { throw Unreadable() }
        return items.compactMap(version).sorted { $0.revision > $1.revision }
    }

    static func text(_ body: Data) throws -> String {
        guard let text = try JSONDecoder().decode(JSONValue.self, from: body)["item"]?["instructions"]?.stringValue else { throw Unreadable() }
        return text
    }

    static func restored(_ body: Data) throws -> String {
        guard let text = try JSONDecoder().decode(JSONValue.self, from: body)["instructions"]?.stringValue else { throw Unreadable() }
        return text
    }

    private static func version(_ json: JSONValue) -> InstructionVersion? {
        guard let revision = json["revision"]?.numberValue, revision >= 1, revision < 1e9, revision == revision.rounded() else { return nil }
        return InstructionVersion(
            revision: Int(revision), source: json["source"]?.stringValue.flatMap(InstructionSource.init),
            createdAt: json["createdAt"]?.stringValue.flatMap(date))
    }

    private static func date(_ text: String) -> Date? {
        let withFraction = ISO8601DateFormatter()
        withFraction.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return withFraction.date(from: text) ?? ISO8601DateFormatter().date(from: text)
    }
}

protocol InstructionVersionsServer {
    func offered() async -> Bool
    func deletes() async -> Bool
    func list() async throws -> [InstructionVersion]
    func text(_ revision: Int) async throws -> String
    /// Throws `Behind` when there is a version newer than `newest`, the one on screen.
    func restore(_ revision: Int, newest: Int) async throws -> String
    func delete(_ revision: Int) async throws
}

/// A Bot's versions on screen: the list, then the one picked with its text.
@Observable
final class InstructionVersionsModel {
    enum Problem { case load, restore, changed, delete }
    struct Opened: Equatable {
        let version: InstructionVersion
        let instructions: String
        /// The text already is the newest one the server keeps, whatever the editor had when it opened.
        let same: Bool
    }

    private(set) var offered = false
    private(set) var deletes = false
    private(set) var versions: [InstructionVersion]?
    private(set) var opened: Opened?
    private(set) var busy = false
    private(set) var problem: Problem?
    @ObservationIgnored private var newest: String?
    @ObservationIgnored private let server: InstructionVersionsServer

    init(server: InstructionVersionsServer) { self.server = server }

    func askOffer() async {
        offered = await server.offered()
        if offered { deletes = await server.deletes() }
    }

    func load() async {
        versions = nil
        opened = nil
        newest = nil
        await doing(.load) { versions = try await server.list() }
    }

    func open(_ version: InstructionVersion) async {
        guard let current = versions?.first else { return }
        await doing(.load) {
            if newest == nil { newest = try await server.text(current.revision) }
            let text = try await server.text(version.revision)
            opened = Opened(version: version, instructions: text, same: text == newest)
        }
    }

    func back() {
        opened = nil
        problem = nil
    }

    /// The text now in use, or nil when it was not restored and `problem` says why.
    func restore() async -> String? {
        guard let opened, let newest = versions?.first else { return nil }
        var saved: String?
        var behind = false
        await doing(.restore) {
            do { saved = try await server.restore(opened.version.revision, newest: newest.revision) }
            catch is InstructionVersionsContract.Behind { behind = true }
        }
        if behind {
            await load()
            if problem == nil { problem = .changed }
        }
        return saved
    }

    /// Erases the version on screen and reads the list again; when it could not, it stays and `problem` says why.
    func delete() async {
        guard let opened else { return }
        var gone = false
        await doing(.delete) {
            try await server.delete(opened.version.revision)
            gone = true
        }
        if gone { await load() }
    }

    private func doing(_ failure: Problem, _ work: () async throws -> Void) async {
        guard !busy else { return }
        busy = true
        problem = nil
        do { try await work() } catch { if !Task.isCancelled { problem = failure } }
        busy = false
    }
}
