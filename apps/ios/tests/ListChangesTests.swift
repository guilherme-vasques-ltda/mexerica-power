import Foundation
import ObjectiveC
import Observation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

/// Stand-ins for what the sources under test only name.
final class Analytics {
    static let shared = Analytics()
    func track(_ event: String, teamID: String? = nil, properties: [String: Any] = [:]) {}
}

@Observable final class AuthSession { var user: NuphosUser? }

/// Answers a team with one usable computer, counts the reads of its Tasks and, for a team whose
/// server pushes, keeps the change stream open to push through. Behind a lock: URLSession calls
/// `startLoading` on any thread.
private final class Backend: URLProtocol, @unchecked Sendable {
    static let lock = NSLock()
    nonisolated(unsafe) static var reads: [String: [ContinuousClock.Instant]] = [:]
    nonisolated(unsafe) static var streams: [String: Backend] = [:]

    static func reads(_ team: String) -> [ContinuousClock.Instant] { lock.withLock { reads[team] ?? [] } }
    static func push(_ team: String) {
        let stream = lock.withLock { streams[team] }
        stream?.client?.urlProtocol(stream!, didLoad: Data("data: {\"sessionId\":\"ses\",\"revision\":\"r\"}\n\n".utf8))
    }
    /// As the server's 5 s heartbeat.
    static func beat() {
        for stream in lock.withLock({ Array(streams.values) }) { stream.client?.urlProtocol(stream, didLoad: Data(": heartbeat\n\n".utf8)) }
    }

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        guard let url = request.url else { return }
        let query = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
        let team = query.first { $0.name == "teamId" }?.value ?? url.pathComponents.drop { $0 != "teams" }.dropFirst().first ?? ""
        var status = 200, body = "{}", type = "application/json"
        if url.path.hasSuffix("/agent-changes") {
            if team == "silent" { status = 404 } else { type = "text/event-stream"; body = ": ready\n\n" }
        } else if url.path.hasSuffix("/agent-runtimes") {
            body = #"{"runtimes":[{"id":"codex","provider":"claude-code","label":"Codex","status":"active","kind":"local","local":{"ownerUserId":"u1","deviceId":"box","deviceLabel":"Computer 1","signedIn":true}}]}"#
        } else if url.path.hasSuffix("/agent/devices") {
            body = #"{"devices":[]}"#
        } else if url.path.hasSuffix("/agent/conversations") {
            let tasks = !query.contains { ["channels", "bots", "archived"].contains($0.name) }
            if tasks, query.contains(where: { $0.name == "scope" && $0.value == "mine" }) { Self.lock.withLock { Self.reads[team, default: []].append(.now) } }
            let run = team == "running" ? #","activeRun":{"streamId":"s"}"# : ""
            body = #"{"conversations":[\#(tasks ? #"{"sessionId":"ses","title":"Task","messageCount":1,"createdAt":"2026-12-30T10:00:00.000Z","lastActiveAt":"2026-12-30T10:00:00.000Z"\#(run)}"# : "")],"nextCursor":null,"hasMore":false}"#
        } else { status = 404 }
        client?.urlProtocol(self, didReceive: HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1",
                                                               headerFields: ["Content-Type": type])!, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(body.utf8))
        if type == "text/event-stream" { Self.lock.withLock { Self.streams[team] = self } } else { client?.urlProtocolDidFinishLoading(self) }
    }
    override func stopLoading() {}
}

/// `SSEClient` builds its session from `URLSessionConfiguration.default`, which
/// `URLProtocol.registerClass` does not reach: put the stub in it.
private extension URLSessionConfiguration {
    @objc class func stubbedDefault() -> URLSessionConfiguration {
        let configuration = stubbedDefault()
        configuration.protocolClasses = [Backend.self]
        return configuration
    }
}

@MainActor
private func open(_ team: String) -> AgentStore {
    let store = AgentStore(token: "token-\(UUID().uuidString)", loadsHistory: true)
    store.select(team: try! JSONDecoder().decode(Team.self, from: Data(#"{"id":"\#(team)","name":"Demo"}"#.utf8)))
    store.startPolling()
    return store
}

private func gaps(_ team: String, since start: ContinuousClock.Instant) -> [Duration] {
    let reads = Backend.reads(team).filter { $0 >= start }
    return zip(reads, reads.dropFirst()).map { $1 - $0 }
}

/// The lists of a quiet account are read now and then while the server pushes what changes, and at
/// once when it does. Without that push, or while something runs, they are read as often as ever.
@main
enum ListChangesTests {
    @MainActor
    static func main() async {
        URLProtocol.registerClass(Backend.self)
        let original = class_getClassMethod(URLSessionConfiguration.self, NSSelectorFromString("defaultSessionConfiguration"))!
        let stubbed = class_getClassMethod(URLSessionConfiguration.self, #selector(URLSessionConfiguration.stubbedDefault))!
        method_exchangeImplementations(original, stubbed)
        let beats = Task { while !Task.isCancelled { Backend.beat(); try? await Task.sleep(for: .seconds(2)) } }

        let stores = ["quiet", "running", "silent"].map(open)
        try? await Task.sleep(for: .seconds(20))
        let settled = ContinuousClock.now
        try? await Task.sleep(for: .seconds(24))

        let quiet = gaps("quiet", since: settled)
        check(!quiet.isEmpty && quiet.allSatisfy { $0 >= .seconds(9) }, "A quiet account was read every \(quiet)")
        for team in ["running", "silent"] {
            let kept = gaps(team, since: settled)
            check(kept.count >= 5 && kept.allSatisfy { $0 < .seconds(5) }, "\(team) was read every \(kept)")
        }

        // Pushed in the middle of the long wait.
        let count = Backend.reads("quiet").count
        for _ in 0..<1200 where Backend.reads("quiet").count == count { try? await Task.sleep(for: .milliseconds(10)) }
        try? await Task.sleep(for: .seconds(5))
        let pushed = ContinuousClock.now
        Backend.push("quiet")
        try? await Task.sleep(for: .seconds(8))
        let after = Backend.reads("quiet").filter { $0 >= pushed }
        check(after.first.map { $0 - pushed < .milliseconds(500) } == true, "The change waited \(after.first.map { "\($0 - pushed)" } ?? "for good")")
        check(after.count >= 3, "The lists were not read closely after a change: \(after.count) reads")

        beats.cancel()
        withExtendedLifetime(stores) {}
        print("List changes passed")
    }
}
