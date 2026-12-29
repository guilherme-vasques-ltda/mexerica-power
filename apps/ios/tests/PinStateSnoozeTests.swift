import Foundation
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

/// Answers the list with the Bot's Task and its question. Everything else is a 404, so the Bot stays the launch cache's.
private final class Backend: URLProtocol, @unchecked Sendable {
    nonisolated(unsafe) static var snoozedUntil = ""
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        guard let url = request.url else { return }
        let query = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
        let jobs = url.path.hasSuffix("/agent/conversations") && !query.contains { ["kind", "bots"].contains($0.name) || $0.value == "archived" }
        let body = jobs
            ? #"{"conversations":[{"sessionId":"task-1","teamId":"team-1","title":"task-1","messageCount":2,"parentSessionId":"bot-docs","createdAt":"2027-01-15T08:00:00Z","lastActiveAt":"2027-01-15T08:00:00Z","inputRequests":[{"id":"q-1","category":"approval","question":"Ship?","snoozedUntil":"\#(Self.snoozedUntil)"}]}],"nextCursor":null,"hasMore":false}"#
            : "{}"
        client?.urlProtocol(self, didReceive: HTTPURLResponse(url: url, statusCode: jobs ? 200 : 404, httpVersion: "HTTP/1.1",
                                                               headerFields: ["Content-Type": "application/json"])!,
                            cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(body.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
    override func stopLoading() {}
}

/// A pinned Bot whose dispatched Task's only question is snoozed does not wait on the viewer
/// till its time, as the Inbox, Tasks and the widget decide (#6646). The list the last launch
/// kept says nothing of who waits until the server answers.
@main
enum PinStateSnoozeTests {
    private static let token = "synthetic-pin-state"
    private static let team = Team(id: "team-1", name: "Fixture Team", role: "EDITOR")

    private static func row(_ id: String, parent: String? = nil) -> AgentConversation {
        var row = AgentConversation(
            sessionId: id, teamId: team.id, title: id, messageCount: 2,
            createdAt: Date(timeIntervalSince1970: 1_800_000_000),
            lastActiveAt: Date(timeIntervalSince1970: 1_800_000_000)
        )
        row.parentSessionId = parent
        return row
    }

    @MainActor
    private static func state(snoozedUntil: String) async -> BotWidgetSnapshot.State {
        var bot = row("bot-docs")
        bot.avatar = "02-leonardo"
        var task = row("task-1", parent: bot.sessionId)
        var question = AgentConversation.InputRequest(id: "q-1", category: "approval", question: "Ship?", options: nil, askedAt: nil)
        question.snoozedUntil = snoozedUntil
        task.inputRequests = [question]
        LaunchCache.clear()
        LaunchCache.write(LaunchCache.Agents(
            team: team, conversations: [task], accountKey: LaunchCache.accountKey(token), channels: [],
            bots: [bot], pins: [bot.sessionId]))
        Backend.snoozedUntil = snoozedUntil
        let store = AgentStore(token: token, loadsHistory: true)
        check(store.threads(of: bot).map(\.sessionId) == ["task-1"], "the Bot's dispatched Task is not listed")
        check(store.pinState(bot) != .waiting, "the last launch's list says a Bot waits before the server answers")
        await store.reload()
        check(!store.jobStatusUnavailable && store.threads(of: bot).map(\.sessionId) == ["task-1"], "the list did not load")
        return store.pinState(bot)
    }

    @MainActor
    static func main() async {
        URLProtocol.registerClass(Backend.self)
        defer { LaunchCache.clear() }
        let later = await state(snoozedUntil: "2999-01-01T00:00:00Z")
        check(later != .waiting, "a pinned Bot whose Task's only question is snoozed still says \(later)")
        let past = await state(snoozedUntil: "2000-01-01T00:00:00Z")
        check(past == .waiting, "a pinned Bot whose Task's snooze passed says \(past), not waiting")
        print("PinStateSnoozeTests passed")
    }
}
