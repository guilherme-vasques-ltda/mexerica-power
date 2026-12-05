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
        readsTheReactionsOfAMessage()
        aMessageIsSentWithoutReactions()
        readsThePreference()
        await savesThePreference()
        togglesOnlyTheCallersReaction()
        showsAChangeUntilTheServerAnswers()
        await aRefusedReactionGoesBack()
        await aRefusedChangeLeavesTheSavedOneBefore()
        await aReactionIsOneEncodedPathSegment()
        anEmojiIsWhatTheServerTakes()
        await aReadAfterTheServerAnswersShowsOnlyTheServer()
        await aConfirmedChangeStaysUntilTheSessionReads()
        await aReadStartedBeforeTheChangeKeepsIt()
        await aReadAfterTheFirstTapLeavesTheSecondOnItsWay()
        await anEmojiTheServerRefusesGoesAwayQuietly()
        await aPreferenceTheServerDoesNotGiveIsNoSwitch()
        reactionsGoUnderTheLastText()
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

    private static func readsTheReactionsOfAMessage() {
        check(message(#"{"id":"m","role":"user","parts":[]}"#)?.reactions == nil, "no field, no reactions")
        check(message(#"{"id":"m","role":"user","parts":[],"reactions":"x"}"#)?.reactions == nil, "a field that is not a list is no reactions, and the message still reads")
        check(message(#"{"id":"m","role":"user","parts":[],"reactions":[]}"#)?.reactions == nil, "an empty list is no reactions")
        let read = message(#"""
        {"id":"m","role":"assistant","parts":[],"reactions":[
          {"emoji":"👍","by":[{"type":"user","id":"u1","name":"Ana"},{"type":"agent","id":"a1","name":"Bot"}]},
          {"emoji":"🎉","by":[{"type":"user","id":"u2","name":"Bia"}]},
          {"emoji":"","by":[{"type":"user","id":"u3","name":"Caio"}]},
          {"emoji":"👀","by":[]},
          {"emoji":"✅","by":[{"type":"user","name":"No id"}]}
        ]}
        """#)?.reactions
        check(read?.map(\.emoji) == ["👍", "🎉"], "grouped by emoji, in order, skipping what does not read")
        check(read?[0].by == [ana, bot], "who reacted, people and Bots")
        check(read?[0].includes(userId: "u1") == true && read?[0].includes(userId: "a1") == false, "mine is a person's own id")
    }

    private static func aMessageIsSentWithoutReactions() {
        guard let read = message(#"{"id":"m","role":"user","parts":[],"reactions":[{"emoji":"👍","by":[{"type":"user","id":"u1","name":"Ana"}]}]}"#),
              let data = try? ChatMessage.wireEncoder.encode(read) else { return check(false, "the message reads") }
        check(!String(decoding: data, as: UTF8.self).contains("reactions"), "the app never writes reactions back with the transcript")
    }

    private static func readsThePreference() {
        check(MessageReactions.botReactions(Data(#"{"botReactions":false}"#.utf8)) == false, "false turns it off")
        check(MessageReactions.botReactions(Data(#"{"botReactions":true}"#.utf8)), "true is on")
        check(MessageReactions.botReactions(Data("{}".utf8)), "on by default")
        check(MessageReactions.botReactions(Data(#"{"botReactions":"false"}"#.utf8)), "only false turns it off")
        check(MessageReactions.botReactions(Data("oops".utf8)), "an unreadable answer is on")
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

    private static func togglesOnlyTheCallersReaction() {
        let start = [MessageReaction(emoji: "👍", by: [bot])]
        let added = MessageReactions.toggled(start, emoji: "👍", me: ana, adding: true)
        check(added == [MessageReaction(emoji: "👍", by: [bot, ana])], "joins an emoji already there")
        check(MessageReactions.toggled(added, emoji: "👍", me: ana, adding: true) == added, "adding twice counts once")
        check(MessageReactions.toggled(added, emoji: "👍", me: ana, adding: false) == start, "takes back only mine")
        check(MessageReactions.toggled(start, emoji: "🎉", me: ana, adding: true)?.map(\.emoji) == ["👍", "🎉"], "a new emoji goes last")
        check(MessageReactions.toggled([MessageReaction(emoji: "🎉", by: [ana])], emoji: "🎉", me: ana, adding: false) == nil, "an emoji no one keeps goes away")
    }

    private static func showsAChangeUntilTheServerAnswers() {
        var sending = PendingReactions()
        let server = [MessageReaction(emoji: "👍", by: [bot])]
        let mine = MessageReactions.toggled(server, emoji: "👍", me: ana, adding: true)
        sending.show(.init(emoji: "👍", me: ana, adding: true), for: "m", read: 3)
        check(sending.reactions("m", server: server, read: 3) == mine && sending.sending("m"), "the change shows at once")
        check(sending.reactions("m", server: server, read: 9) == mine, "while on its way, reads do not take it away")
        check(sending.reactions("other", server: nil, read: 3) == nil, "other messages show the server's")
        var confirmed = sending
        confirmed.confirm("m", id: 0, read: 3)
        check(!confirmed.sending("m"), "a confirmed change is no longer on its way")
        var dropped = confirmed
        dropped.drop("m", id: 7)
        check(dropped == confirmed, "and taking back another change leaves it")
        check(confirmed.reactions("m", server: server, read: 3) == mine && confirmed.reactions("m", server: mine, read: 3) == mine,
              "it stays over the server's reactions until the session reads them again")
        check(confirmed.reactions("m", server: server, read: 4) == server, "then only the server counts")
        sending.drop("m", id: 0)
        check(sending == PendingReactions(), "a change taken back is gone")
    }

    /// A saved 👍 and a refused DELETE, with no read between: the 👍 stays, and the next tap takes it away.
    @MainActor
    private static func aRefusedChangeLeavesTheSavedOneBefore() async {
        let store = MexericaReactions(reads: ReactionReads())
        let mine = [MessageReaction(emoji: "👍", by: [ana])]
        ReactionsBackend.offline = false
        ReactionsBackend.requests = []
        ReactionsBackend.status = 200
        ReactionsBackend.body = #"{"ok":true}"#
        await store.toggle("👍", messageId: "m", server: nil, me: ana, token: "token", teamId: "team", sessionId: "s")
        check(store.shown("m", server: nil, sessionId: "s") == mine, "the saved 👍 is drawn")
        ReactionsBackend.status = 403
        ReactionsBackend.body = #"{"error":{"code":"forbidden","message":"No"}}"#
        await store.toggle("👍", messageId: "m", server: nil, me: ana, token: "token", teamId: "team", sessionId: "s")
        check(ReactionsBackend.requests.last?.hasPrefix("DELETE ") == true, "the second tap sends a DELETE")
        check(store.shown("m", server: nil, sessionId: "s") == mine, "a refused DELETE leaves the saved 👍")
        ReactionsBackend.status = 200
        ReactionsBackend.body = #"{"ok":true}"#
        await store.toggle("👍", messageId: "m", server: nil, me: ana, token: "token", teamId: "team", sessionId: "s")
        check(ReactionsBackend.requests.map { String($0.prefix { $0 != " " }) } == ["PUT", "DELETE", "DELETE"], "and the next tap sends a DELETE again")
        check(store.shown("m", server: nil, sessionId: "s") == nil, "which takes the 👍 away")
    }

    @MainActor
    private static func aRefusedReactionGoesBack() async {
        let reads = ReactionReads()
        let store = MexericaReactions(reads: reads)
        let server = [MessageReaction(emoji: "👍", by: [bot])]
        ReactionsBackend.offline = false
        ReactionsBackend.status = 409
        ReactionsBackend.body = #"{"error":{"code":"too_many_reactions","message":"This message has too many reactions"}}"#
        await store.toggle("🎉", messageId: "m", server: server, me: ana, token: "token", teamId: "team", sessionId: "s")
        check(store.shown("m", server: server, sessionId: "s") == server, "a refused reaction goes back")
        check(store.notice == String(localized: "This message has too many reactions."), "and says why")
        ReactionsBackend.status = 403
        ReactionsBackend.body = #"{"error":{"code":"forbidden","message":"No"}}"#
        await store.toggle("🎉", messageId: "m", server: server, me: ana, token: "token", teamId: "team", sessionId: "s")
        check(store.shown("m", server: server, sessionId: "s") == server && store.notice == String(localized: "Couldn't save your reaction."),
              "a reader's reaction goes back too")
        ReactionsBackend.status = 200
        ReactionsBackend.body = #"{"ok":true}"#
        await store.toggle("👍", messageId: "m", server: server, me: ana, token: "token", teamId: "team", sessionId: "s")
        reads.note("s", started: reads.begin("s"))
        check(store.shown("m", server: server, sessionId: "s") == server && store.notice == nil, "a saved reaction read again shows as the server sends it")
        ReactionsBackend.requests = []
        let mine = [MessageReaction(emoji: "👍", by: [bot, ana])]
        await store.toggle("👍", messageId: "m", server: mine, me: ana, token: "token", teamId: "team", sessionId: "s")
        check(ReactionsBackend.requests.first?.hasPrefix("DELETE ") == true, "tapping my reaction again takes it back")
    }

    @MainActor
    private static func aReactionIsOneEncodedPathSegment() async {
        ReactionsBackend.status = 200
        ReactionsBackend.body = #"{"ok":true}"#
        ReactionsBackend.requests = []
        try? await AgentChatAPI.setReaction(token: "token", teamId: "team", sessionId: "s1", messageId: "m1", emoji: "👍", on: true)
        try? await AgentChatAPI.setReaction(token: "token", teamId: "team", sessionId: "s1", messageId: "m1", emoji: "❤️", on: false)
        check(ReactionsBackend.requests.count == 2, "two requests")
        check(ReactionsBackend.requests[0].hasPrefix("PUT ") && ReactionsBackend.requests[0].contains("/agent/conversations/s1/messages/m1/reactions/%F0%9F%91%8D?teamId=team"),
              "PUT with the emoji percent-encoded and the team: \(ReactionsBackend.requests[0])")
        check(ReactionsBackend.requests[1].hasPrefix("DELETE ") && ReactionsBackend.requests[1].contains("/reactions/%E2%9D%A4%EF%B8%8F?teamId=team"),
              "DELETE keeps the emoji's presentation selector: \(ReactionsBackend.requests[1])")
    }

    /// The same cases as the server's `normalizeReactionEmoji` test, and a few more.
    private static func anEmojiIsWhatTheServerTakes() {
        for emoji in ["👍", "👍🏽", "🧑‍💻", "🇹🇼", "1️⃣", "❤️", "©️", "🏳️‍🌈", "🏴\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}", "👨‍👩‍👧", "🦊", "🇧🇷", "🇪🇺", "🇺🇳", "🧑🏽‍💻", "🏴󠁧󠁢󠁥󠁮󠁧󠁿", "🏴󠁧󠁢󠁷󠁬󠁳󠁿"] {
            check(MessageReactions.single(emoji)?.unicodeScalars.elementsEqual(emoji.unicodeScalars) == true, "\(emoji) is one emoji")
        }
        check(MessageReactions.single("❤")?.unicodeScalars.map(\.value) == [0x2764, 0xFE0F], "a text-style heart takes its emoji presentation")
        check(MessageReactions.single("©")?.unicodeScalars.map(\.value) == [0xA9, 0xFE0F], "so does ©")
        for value in ["", "ok", "👍👍", "👍 ", "<script>", String(repeating: "👍", count: 20), "⌘", "a", "1", "1\u{FE0F}",
                      "🇧🇷🇧🇷", "👍\u{FE0F}", "\u{1F1E7}", "🇦🇦", "🇿🇿", "👨\u{200D}👩\u{200D}👧\u{200D}👦\u{200D}👦",
                      "😀\u{200D}", "\u{200D}😀", "😀\u{200D}😀", "👍\u{200D}👍",
                      "\u{1F3F4}\u{E0061}\u{E007F}", "\u{1F3F4}\u{E0067}\u{E0062}\u{E007F}"] {
            check(MessageReactions.single(value) == nil, "\(value.unicodeScalars.map { String($0.value, radix: 16) }) is not one emoji")
        }
        check(MessageReactions.common.count == 8 && MessageReactions.common.allSatisfy { MessageReactions.single($0) == $0 }, "the common row is eight emoji")
    }

    /// The phone adds 👍, the desktop takes it away, and the server is back where it started.
    @MainActor
    private static func aReadAfterTheServerAnswersShowsOnlyTheServer() async {
        let reads = ReactionReads()
        let store = MexericaReactions(reads: reads)
        var server: [MessageReaction]? = nil
        ReactionsBackend.offline = false
        ReactionsBackend.status = 200
        ReactionsBackend.body = #"{"ok":true}"#
        var shownBeforeReading: [MessageReaction]?
        await store.toggle("👍", messageId: "m", server: server, me: ana, token: "token", teamId: "team", sessionId: "s", reload: {
            shownBeforeReading = store.shown("m", server: server, sessionId: "s")
            server = nil
            reads.note("s", started: reads.begin("s"))
        })
        check(shownBeforeReading == [MessageReaction(emoji: "👍", by: [ana])], "the change shows until the message is read again")
        check(!store.pending.sending("m") && store.shown("m", server: server, sessionId: "s") == nil, "then the desktop taking it away shows")
        ReactionsBackend.requests = []
        await store.toggle("👍", messageId: "m", server: server, me: ana, token: "token", teamId: "team", sessionId: "s")
        check(ReactionsBackend.requests.first?.hasPrefix("PUT ") == true, "and a tap adds it again")
    }

    /// While a reply streams the session does not read the chat; the confirmed 👍 stays, and a tap takes it back.
    @MainActor
    private static func aConfirmedChangeStaysUntilTheSessionReads() async {
        let reads = ReactionReads()
        let store = MexericaReactions(reads: reads)
        let server: [MessageReaction]? = nil
        ReactionsBackend.offline = false
        ReactionsBackend.status = 200
        ReactionsBackend.body = #"{"ok":true}"#
        await store.toggle("👍", messageId: "m", server: server, me: ana, token: "token", teamId: "team", sessionId: "s", reload: {})
        reads.note("other", started: reads.begin("other"))
        check(store.shown("m", server: server, sessionId: "s") == [MessageReaction(emoji: "👍", by: [ana])], "the confirmed 👍 stays without a read")
        ReactionsBackend.requests = []
        await store.toggle("👍", messageId: "m", server: server, me: ana, token: "token", teamId: "team", sessionId: "s", reload: {})
        check(ReactionsBackend.requests.first?.hasPrefix("DELETE ") == true, "a tap on it takes it back: \(ReactionsBackend.requests)")
        check(store.shown("m", server: server, sessionId: "s") == nil, "and it goes")
        reads.note("s", started: reads.begin("s"))
        check(store.shown("m", server: server, sessionId: "s") == nil, "as the server then says")
    }

    /// A read that started before the PUT and is taken in after the 2xx leaves the confirmed 👍 alone.
    @MainActor
    private static func aReadStartedBeforeTheChangeKeepsIt() async {
        let reads = ReactionReads()
        let store = MexericaReactions(reads: reads)
        ReactionsBackend.offline = false
        ReactionsBackend.status = 200
        ReactionsBackend.body = #"{"ok":true}"#
        let early = reads.begin("s")
        await store.toggle("👍", messageId: "m", server: nil, me: ana, token: "token", teamId: "team", sessionId: "s", reload: {})
        reads.note("s", started: early)
        check(store.shown("m", server: nil, sessionId: "s") == [MessageReaction(emoji: "👍", by: [ana])], "an older read keeps the confirmed 👍")
        ReactionsBackend.requests = []
        await store.toggle("👍", messageId: "m", server: nil, me: ana, token: "token", teamId: "team", sessionId: "s", reload: {})
        check(ReactionsBackend.requests.first?.hasPrefix("DELETE ") == true, "and a tap takes it back: \(ReactionsBackend.requests)")
    }

    /// The first tap is saved and its read is still on its way; the second tap's DELETE outlives that read.
    @MainActor
    private static func aReadAfterTheFirstTapLeavesTheSecondOnItsWay() async {
        let store = MexericaReactions(reads: ReactionReads())
        ReactionsBackend.offline = false
        ReactionsBackend.status = 200
        ReactionsBackend.body = #"{"ok":true}"#
        ReactionsBackend.requests = []
        ReactionsBackend.deleteDelay = 0.6
        defer { ReactionsBackend.deleteDelay = 0 }
        var second: Task<Void, Never>?
        await store.toggle("👍", messageId: "m", server: nil, me: ana, token: "token", teamId: "team", sessionId: "s", reload: {
            second = Task { await store.toggle("👍", messageId: "m", server: nil, me: ana, token: "token", teamId: "team", sessionId: "s") }
            try? await Task.sleep(for: .milliseconds(150))
            check(ReactionsBackend.requests.last?.hasPrefix("DELETE ") == true && store.pending.sending("m"), "the second tap's DELETE is on its way")
        })
        check(store.pending.sending("m") && store.shown("m", server: nil, sessionId: "s") == nil, "the first tap's read leaves the second tap's change")
        await second?.value
        check(!store.pending.sending("m") && store.shown("m", server: nil, sessionId: "s") == nil, "and the DELETE is saved")
    }

    /// An emoji the server does not take (an older server's table) goes away without a word.
    @MainActor
    private static func anEmojiTheServerRefusesGoesAwayQuietly() async {
        let store = MexericaReactions(reads: ReactionReads())
        ReactionsBackend.offline = false
        ReactionsBackend.status = 400
        ReactionsBackend.body = #"{"error":{"code":"invalid_request","message":"emoji must be a single emoji"}}"#
        await store.toggle("🧑‍💻", messageId: "m", server: nil, me: ana, token: "token", teamId: "team", sessionId: "s")
        check(store.shown("m", server: nil, sessionId: "s") == nil && store.notice == nil, "the server's 400 takes it away quietly")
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

    private static func reactionsGoUnderTheLastText() {
        guard let reply = message(#"{"id":"r","role":"assistant","parts":[{"type":"text","text":"one"},{"type":"reasoning","text":"…"},{"type":"text","text":"two"},{"type":"text","text":"  "}]}"#)
        else { return check(false, "the reply reads") }
        check(reply.isLastTextRow("text.r.2") && !reply.isLastTextRow("text.r.0") && !reply.isLastTextRow("text.r.3"), "under the last text that shows")
    }
}
