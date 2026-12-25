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

private nonisolated let offersFailures = #"{"channelReplyFailures":true,"catastropheGuard":1}"#

/// Several servers, one per host. Each answers `GET /agent/bots/capabilities` as set for it, reactions on, and
/// any conversation with one message. Keeps, in order, what was asked (`>`) and what was answered (`<`).
private nonisolated final class Backend: URLProtocol, @unchecked Sendable {
    private static let lock = NSLock()
    nonisolated(unsafe) private static var _log: [String] = []
    nonisolated(unsafe) private static var _bots: [String: (status: Int, body: String)] = [:]
    nonisolated(unsafe) private static var _delays: [String: Double] = [:]

    /// `> host bots`, `> host reactions`, `> host chat ID`, and ` include` after a chat asked with the failures.
    static var log: [String] { lock.withLock { _log } }
    static func asked(_ line: String) -> Int { log.filter { $0 == "> \(line)" }.count }

    static func set(_ host: String, bots status: Int, _ body: String) { lock.withLock { _bots[host] = (status, body) } }
    /// Seconds before `bots`, `reactions` or `chat` answers.
    static func delay(_ route: String, _ seconds: Double) { lock.withLock { _delays[route] = seconds } }

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        guard let url = request.url, let host = url.host() else { return }
        let (route, line, status, body) = Self.answer(url, host: host)
        let wait = Self.lock.withLock {
            Self._log.append("> \(host) \(line)")
            return Self._delays[route] ?? 0
        }
        DispatchQueue.global().asyncAfter(deadline: .now() + wait) { [self] in
            Self.lock.withLock { Self._log.append("< \(host) \(line)") }
            client?.urlProtocol(self, didReceive: HTTPURLResponse(
                url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": "application/json"])!,
                cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: Data(body.utf8))
            client?.urlProtocolDidFinishLoading(self)
        }
    }
    override func stopLoading() {}

    private static func answer(_ url: URL, host: String) -> (route: String, line: String, status: Int, body: String) {
        let parts = url.pathComponents
        if url.path.hasSuffix("/agent/bots/capabilities") {
            let bots = lock.withLock { _bots[host] } ?? (status: 404, body: "{}")
            return ("bots", "bots", bots.status, bots.body)
        }
        if url.path.hasSuffix("/agent/mexerica-reactions/capabilities") {
            return ("reactions", "reactions", 200, #"{"reactions":true}"#)
        }
        if parts.last == "agents" { return ("agents", "agents", 200, #"{"agents":[]}"#) }
        if parts.count >= 2, parts[parts.count - 2] == "conversations", let id = parts.last {
            let query = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
            let include = query.contains { $0.name == "replyFailures" && $0.value == "include" }
            let body = #"{"sessionId":"\#(id)","isOwner":true,"readOnly":false,"messageCount":1,"messagesFirstIndex":0,"timelineEvents":[],"#
                + #""waitingAnswers":[],"faces":[],"messages":[{"id":"m1","role":"user","parts":[{"type":"text","text":"Hello"}],"#
                + #""metadata":{"version":1,"sender":{"type":"user","id":"them","displayName":"Diana Prince"},"#
                + #""sentAt":"2026-11-03T09:45:00.000Z"},"createdAt":"2026-11-03T09:45:00.000Z"}]}"#
            return ("chat", "chat \(id)\(include ? " include" : "")", 200, body)
        }
        return ("other", "other \(url.path)", 404, "{}")
    }
}

/// Waits, without a fixed sleep, until `condition` holds; fails after `seconds`.
@MainActor
private func eventually(_ what: String, within seconds: Double = 5, _ condition: () -> Bool) async {
    let deadline = ContinuousClock.now + .milliseconds(Int(seconds * 1000))
    while !condition() {
        if ContinuousClock.now > deadline { check(false, "\(what): \(Backend.log)") }
        try? await Task.sleep(for: .milliseconds(5))
    }
}

/// A chat's messages are the first thing it waits for: which servers send a Bot's failed reply is known from Home
/// or from another chat, and what the server says about reactions is read beside the chat. A chat is never read
/// as if the server did not send failed replies before the server said so.
@main
enum ReplyFailureOffersTests {
    @MainActor
    static func main() async {
        URLProtocol.registerClass(Backend.self)
        LaunchCache.clear()
        defer { LaunchCache.clear() }
        await homesAnswerServesTheFirstChatAndConfirmStillAsks()
        await twoChatsAskOnce()
        await twoOpenedTogetherShareTheQuestion()
        await closingOneChatLeavesTheOtherItsAnswer()
        await aFailureIsAskedAgain()
        await anOldServerIsAskedOncePerChat()
        await aNoIsAskedAgainByTheNextChat()
        await twoServersAreSeparate()
        await aYesLastsFiveMinutes()
        await theChatDoesNotWaitForReactions()
        await theTaskDoesNotWaitForReactions()
        await closingAChatLeavesTheNextItsReactButton()
        print("Reply failure offers passed")
    }

    /// A sign-in of its own on `host`; each test has a host of its own, as what is kept is per server.
    @MainActor
    private static func signIn(_ host: String) -> String {
        let token = "\(host)-\(UUID().uuidString)"
        check(NuphosAPI.rememberOrigin("https://\(host)", token: token), "The synthetic sign-in did not get its server")
        return token
    }

    @MainActor
    private static func chat(_ id: String, _ token: String) -> ChannelSession {
        let chat = ChannelSession(token: token, teamId: "team", channelId: id, title: "Chat")
        chat.viewerId = "me"
        return chat
    }

    @MainActor
    private static func homesAnswerServesTheFirstChatAndConfirmStillAsks() async {
        let host = "home.test"
        let token = signIn(host)
        let keys = ApprovalDefault.Keys(account: LaunchCache.accountKey(token))
        defer { UserDefaults.standard.removeObject(forKey: keys.notice) }
        Backend.set(host, bots: 200, offersFailures)
        let store = AgentStore(token: token, loadsHistory: false)
        await eventually("Home never read what the server announces") { store.approvalDefault.noticeDue }
        check(Backend.asked("\(host) bots") == 1, "Home asked more than once")

        let first = chat("one", token)
        await first.refresh()
        check(first.loaded && first.posts.count == 1, "The first chat did not load")
        check(first.showsReplyFailures, "The first chat does not show failed replies")
        check(Backend.asked("\(host) bots") == 1, "The first chat asked what Home already knew")
        check(Backend.asked("\(host) chat one include") == 1 && Backend.asked("\(host) chat one") == 0, "The first chat was not read with its failed replies")

        // Right before a first turn in Full Access the server itself is asked, whatever the chats know.
        check(await store.approvalDefault.confirm() == .bypass, "A server that still checks commands asks first")
        check(Backend.asked("\(host) bots") == 2, "Confirming Full Access did not ask the server")
        Backend.set(host, bots: 200, "{}")
        check(await store.approvalDefault.confirm() == .auto, "A server that stopped checking commands was not noticed")
        check(Backend.asked("\(host) bots") == 3, "Confirming Full Access again did not ask the server")

        // That answer also ends what was known: the next chat asks for itself.
        await chat("two", token).refresh()
        check(Backend.asked("\(host) bots") == 4, "A chat trusted an answer the server took back")
        check(Backend.asked("\(host) chat two") == 1, "A chat asked an old server for failed replies")
    }

    @MainActor
    private static func twoChatsAskOnce() async {
        let host = "once.test"
        let token = signIn(host)
        Backend.set(host, bots: 200, offersFailures)
        let one = chat("one", token)
        await one.refresh()
        await one.refresh(force: true)
        await chat("two", token).refresh()
        check(Backend.asked("\(host) bots") == 1, "Two chats asked \(Backend.asked("\(host) bots")) times")
        check(Backend.asked("\(host) chat one include") == 2 && Backend.asked("\(host) chat two include") == 1, "A chat was read without its failed replies")
        // Another sign-in on the same server has the same answer.
        await chat("three", signIn(host)).refresh()
        check(Backend.asked("\(host) bots") == 1, "What the server announces was kept per sign-in")
        check(Backend.asked("\(host) chat three include") == 1, "The other sign-in's chat was read without its failed replies")
    }

    @MainActor
    private static func twoOpenedTogetherShareTheQuestion() async {
        let host = "together.test"
        let token = signIn(host)
        Backend.set(host, bots: 200, offersFailures)
        Backend.delay("bots", 0.2)
        defer { Backend.delay("bots", 0) }
        let (one, two) = (chat("one", token), chat("two", token))
        async let a: Void = one.refresh()
        async let b: Void = two.refresh()
        _ = await (a, b)
        check(Backend.asked("\(host) bots") == 1, "Two chats opened together asked \(Backend.asked("\(host) bots")) times")
        check(Backend.asked("\(host) chat one include") == 1 && Backend.asked("\(host) chat two include") == 1,
              "A chat opened beside another was read before the server answered: \(Backend.log)")
        check(Backend.asked("\(host) chat one") == 0 && Backend.asked("\(host) chat two") == 0, "A chat was read as if the server had said no")
        check(one.reactions.viewer?.id == "me" && two.reactions.viewer?.id == "me", "A chat opened beside another has no react button")
    }

    @MainActor
    private static func closingOneChatLeavesTheOtherItsAnswer() async {
        let host = "closing.test"
        let token = signIn(host)
        Backend.set(host, bots: 200, offersFailures)
        Backend.delay("bots", 0.4)
        defer { Backend.delay("bots", 0) }
        let (one, two) = (chat("one", token), chat("two", token))
        let closing = Task { await one.refresh() }
        await eventually("The first chat never asked") { Backend.asked("\(host) bots") == 1 }
        let staying = Task { await two.refresh() }
        // Both wait on the same question by now: it is still 0.4 s from its answer.
        try? await Task.sleep(for: .milliseconds(50))
        closing.cancel()
        await staying.value
        await closing.value
        check(Backend.asked("\(host) bots") == 1, "Closing a chat made the other ask again")
        check(two.loaded && Backend.asked("\(host) chat two include") == 1, "Closing a chat took the other's answer")
        check(!one.loaded && one.loadError == nil, "The closed chat counted as loaded, or as failed")
    }

    @MainActor
    private static func aFailureIsAskedAgain() async {
        let host = "failure.test"
        let token = signIn(host)
        Backend.set(host, bots: 500, #"{"error":{"message":"Synthetic failure"}}"#)
        let one = chat("one", token)
        await one.refresh()
        check(one.loaded && one.loadError == nil && !one.showsReplyFailures, "A chat did not open while the server could not say what it sends")
        Backend.set(host, bots: 200, offersFailures)
        await one.refresh(force: true)
        check(Backend.asked("\(host) bots") == 2, "A failed question was kept as an answer")
        check(one.showsReplyFailures && Backend.asked("\(host) chat one include") == 1, "The chat was not read with its failed replies once the server answered")
    }

    @MainActor
    private static func anOldServerIsAskedOncePerChat() async {
        let host = "old.test"
        let token = signIn(host)
        Backend.set(host, bots: 404, #"{"error":{"code":"not_found","message":"Not found"}}"#)
        let one = chat("one", token)
        await one.refresh()
        await one.refresh(force: true)
        check(Backend.asked("\(host) bots") == 1, "A chat asked an old server at every read")
        check(Backend.asked("\(host) chat one") == 2 && Backend.asked("\(host) chat one include") == 0, "An old server was asked for failed replies")
        await chat("two", token).refresh()
        check(Backend.asked("\(host) bots") == 2, "The next chat did not ask the old server")
    }

    @MainActor
    private static func aNoIsAskedAgainByTheNextChat() async {
        let host = "no.test"
        let token = signIn(host)
        Backend.set(host, bots: 200, "{}")
        let one = chat("one", token)
        await one.refresh()
        await one.refresh(force: true)
        check(Backend.asked("\(host) bots") == 1 && Backend.asked("\(host) chat one") == 2, "A chat asked again after a no")
        Backend.set(host, bots: 200, offersFailures)
        await chat("two", token).refresh()
        check(Backend.asked("\(host) bots") == 2, "A no was kept for the next chat")
        check(Backend.asked("\(host) chat two include") == 1, "The next chat was read without its failed replies")
    }

    @MainActor
    private static func twoServersAreSeparate() async {
        Backend.set("new-server.test", bots: 200, offersFailures)
        Backend.set("old-server.test", bots: 200, "{}")
        await chat("one", signIn("new-server.test")).refresh()
        await chat("one", signIn("old-server.test")).refresh()
        check(Backend.asked("new-server.test bots") == 1 && Backend.asked("old-server.test bots") == 1, "One server answered for another")
        check(Backend.asked("new-server.test chat one include") == 1, "The server that sends failed replies was not asked for them")
        check(Backend.asked("old-server.test chat one") == 1 && Backend.asked("old-server.test chat one include") == 0,
              "The other server was asked for what only the first sends")
    }

    @MainActor
    private static func aYesLastsFiveMinutes() async {
        let host = "minutes.test"
        let token = signIn(host)
        Backend.set(host, bots: 200, offersFailures)
        let offers = ReplyFailureOffers()
        let first = try? await offers.offered(token: token)
        let kept = try? await offers.offered(token: token, now: .now.addingTimeInterval(240))
        check(first == true && kept == true && Backend.asked("\(host) bots") == 1, "A yes was not kept")
        Backend.set(host, bots: 200, "{}")
        let later = try? await offers.offered(token: token, now: .now.addingTimeInterval(301))
        check(later == false && Backend.asked("\(host) bots") == 2, "A yes was kept for more than five minutes")
    }

    /// The first chat of a launch, once Home knows the server: no answer comes between opening it and asking for its messages.
    @MainActor
    private static func theChatDoesNotWaitForReactions() async {
        let host = "chat-reactions.test"
        let token = signIn(host)
        ReplyFailureOffers.shared.learn(Data(offersFailures.utf8), token: token)
        Backend.delay("reactions", 0.3)
        defer { Backend.delay("reactions", 0) }
        let one = chat("one", token)
        let read = Task { await one.refresh() }
        // The first moment the chat is on screen: the react button is there already.
        await eventually("The chat never loaded") { one.loaded }
        check(one.reactions.viewer?.id == "me", "The chat showed before its react button")
        await read.value
        asksForMessagesFirst(host, "chat one include")
    }

    @MainActor
    private static func theTaskDoesNotWaitForReactions() async {
        let host = "task-reactions.test"
        let token = signIn(host)
        Backend.delay("reactions", 0.3)
        defer { Backend.delay("reactions", 0) }
        let task = ChatSession(token: token, teamId: "team", sessionId: "task")
        task.userId = "me"
        let read = Task { await task.load() }
        await eventually("The Task never loaded") { task.loaded }
        check(task.reactions.viewer?.id == "me", "The Task showed before its react button")
        await read.value
        asksForMessagesFirst(host, "chat task")
    }

    /// A chat opened while another waits for what the server first says about reactions, and that other then closed.
    @MainActor
    private static func closingAChatLeavesTheNextItsReactButton() async {
        let host = "switch.test"
        let token = signIn(host)
        ReplyFailureOffers.shared.learn(Data(offersFailures.utf8), token: token)
        Backend.delay("reactions", 0.3)
        defer { Backend.delay("reactions", 0) }
        let (one, two) = (chat("one", token), chat("two", token))
        let closing = Task { await one.refresh() }
        await eventually("The first chat never asked for its reactions") { Backend.asked("\(host) reactions") == 1 }
        let staying = Task { await two.refresh() }
        await eventually("The next chat never asked for its messages") { Backend.asked("\(host) chat two include") == 1 }
        closing.cancel()
        await staying.value
        await closing.value
        check(two.loaded && two.reactions.viewer?.id == "me", "The next chat showed without its react button")
    }

    @MainActor
    private static func asksForMessagesFirst(_ host: String, _ messages: String) {
        let log = Backend.log
        guard let asked = log.firstIndex(of: "> \(host) \(messages)"), let answered = log.firstIndex(of: "< \(host) reactions") else {
            return check(false, "The messages or the reactions were never read: \(log)")
        }
        check(asked < answered, "The messages waited for the reactions: \(log)")
        check(Backend.asked("\(host) reactions") == 1, "The reactions were asked \(Backend.asked("\(host) reactions")) times")
    }
}
