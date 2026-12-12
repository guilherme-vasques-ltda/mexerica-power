import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

/// Answers every request with the status and body the test sets, and keeps what was asked.
private final class ReactionsBackend: URLProtocol, @unchecked Sendable {
    nonisolated(unsafe) static var status = 404
    nonisolated(unsafe) static var body = ""
    nonisolated(unsafe) static var offline = false
    nonisolated(unsafe) static var requests: [String] = []
    nonisolated(unsafe) static var deleteDelay: Double = 0
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        guard let url = request.url else { return }
        Self.requests.append("\(request.httpMethod ?? "GET") \(url.absoluteString)")
        if Self.offline {
            client?.urlProtocol(self, didFailWithError: URLError(.notConnectedToInternet))
            return
        }
        let (status, body) = (Self.status, Self.body)
        let answer = { [self] in
            client?.urlProtocol(self, didReceive: HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: nil)!,
                                cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: Data(body.utf8))
            client?.urlProtocolDidFinishLoading(self)
        }
        if request.httpMethod == "DELETE", Self.deleteDelay > 0 {
            DispatchQueue.global().asyncAfter(deadline: .now() + Self.deleteDelay) { answer() }
        } else {
            answer()
        }
    }
    override func stopLoading() {}
}

private func capabilities(_ json: String) -> MexericaReactionCapabilities {
    MexericaReactionCapabilities.decode(Data(json.utf8))
}

private func message(_ json: String) -> ChatMessage? {
    try? JSONDecoder().decode(ChatMessage.self, from: Data(json.utf8))
}

private let ana = MessageReaction.Reactor(type: "user", id: "u1", name: "Ana")
private let bot = MessageReaction.Reactor(type: "agent", id: "a1", name: "Bot")

/// Emoji reactions are drawn only when the server announces them; an older
/// server, or one that cannot be read, leaves the app as it was.
@main
enum MexericaReactionsTests {
    @MainActor
    static func main() async {
        URLProtocol.registerClass(ReactionsBackend.self)
        readsOnlyWhatTheServerAnnounces()
        await anOldServerTurnsReactionsOff()
        await aFailedReadIsAskedAgain()
        readsThePreference()
        await savesThePreference()
        await aPreferenceTheServerDoesNotGiveIsNoSwitch()
        print("Mexerica reactions passed")
    }

    private static func readsOnlyWhatTheServerAnnounces() {
        check(capabilities("{}") == .off, "an empty answer is everything off")
        check(capabilities("not json") == .off, "an unreadable answer is everything off")
        check(capabilities("[true]") == .off, "an answer that is not an object is everything off")
        check(capabilities(#"{"reactions":"yes","botReactionsSetting":1}"#) == .off, "only true turns a part on")
        check(capabilities(#"{"reactions":true}"#) == MexericaReactionCapabilities(reactions: true, botReactionsSetting: false), "reactions alone")
        check(capabilities(#"{"reactions":true,"botReactionsSetting":true,"new":true}"#) == MexericaReactionCapabilities(reactions: true, botReactionsSetting: true),
              "both parts on, unknown keys ignored")
    }

    @MainActor
    private static func anOldServerTurnsReactionsOff() async {
        ReactionsBackend.offline = false
        ReactionsBackend.status = 404
        ReactionsBackend.body = #"{"error":{"code":"not_found","message":"Not found"}}"#
        check(await AgentChatAPI.mexericaReactionCapabilities(token: "token", teamId: "team") == .off, "a 404 is everything off")
        let store = MexericaReactions()
        await store.refresh(token: "token", teamId: "team")
        check(store.capabilities(for: "token") == .off, "an old server shows no reactions and no setting")
        ReactionsBackend.status = 200
        ReactionsBackend.body = #"{"reactions":true,"botReactionsSetting":true}"#
        ReactionsBackend.requests = []
        await store.refresh(token: "token", teamId: "team")
        check(ReactionsBackend.requests.isEmpty, "an answer is kept for five minutes")
        await store.refresh(token: "token", teamId: "team", now: .now.addingTimeInterval(301))
        check(store.capabilities(for: "token").reactions && store.capabilities(for: "token").botReactionsSetting, "read again after five minutes")
        check(store.capabilities(for: nil) == .off, "no account is everything off")
    }

    @MainActor
    private static func aFailedReadIsAskedAgain() async {
        let store = MexericaReactions()
        ReactionsBackend.offline = true
        await store.refresh(token: "token", teamId: "team")
        check(store.capabilities(for: "token") == .off, "a network error is everything off")
        ReactionsBackend.offline = false
        ReactionsBackend.status = 200
        ReactionsBackend.body = #"{"reactions":true}"#
        await store.refresh(token: "token", teamId: "team")
        check(store.capabilities(for: "token").reactions, "a network error is not kept: the next read asks again")
    }

    private static func readsThePreference() {
        check(MexericaBotReactions.decode(Data(#"{"botReactions":false}"#.utf8)) == false, "false turns it off")
        check(MexericaBotReactions.decode(Data(#"{"botReactions":true}"#.utf8)), "true is on")
        check(MexericaBotReactions.decode(Data("{}".utf8)), "on by default")
        check(MexericaBotReactions.decode(Data(#"{"botReactions":"false"}"#.utf8)), "only false turns it off")
        check(MexericaBotReactions.decode(Data("oops".utf8)), "an unreadable answer is on")
    }

    @MainActor
    private static func savesThePreference() async {
        ReactionsBackend.offline = false
        ReactionsBackend.status = 200
        ReactionsBackend.body = #"{"botReactions":false}"#
        ReactionsBackend.requests = []
        let saved = try? await AgentChatAPI.setBotReactions(token: "token", on: false)
        check(saved == false, "the saved value is the server's")
        check(ReactionsBackend.requests.first?.hasPrefix("PUT ") == true && ReactionsBackend.requests.first?.contains("/agent/mexerica-reactions/preference") == true,
              "the preference is a PUT on its route")
    }

    @MainActor
    private static func aPreferenceTheServerDoesNotGiveIsNoSwitch() async {
        ReactionsBackend.offline = false
        for (status, body) in [(403, #"{"error":{"code":"session_required","message":"Sign in"}}"#),
                               (404, #"{"error":{"code":"not_found","message":"No"}}"#),
                               (500, #"{"error":{"code":"internal","message":"Oops"}}"#)] {
            ReactionsBackend.status = status
            ReactionsBackend.body = body
            check(await AgentChatAPI.botReactionsIfGiven(token: "token") == nil, "a \(status) gives no setting")
        }
        ReactionsBackend.offline = true
        check(await AgentChatAPI.botReactionsIfGiven(token: "token") == nil, "no network gives no setting")
        ReactionsBackend.offline = false
        ReactionsBackend.status = 200
        ReactionsBackend.body = #"{"botReactions":false}"#
        check(await AgentChatAPI.botReactionsIfGiven(token: "token") == false, "off is off")
        ReactionsBackend.body = #"{"botReactions":true}"#
        check(await AgentChatAPI.botReactionsIfGiven(token: "token") == true, "on is on")
    }
}
