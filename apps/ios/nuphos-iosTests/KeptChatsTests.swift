import Foundation
import Testing
@testable import nuphos_ios

@Suite(.serialized) enum KeptChatsTests {
    private static func rows(_ json: String) -> [AgentConversation] {
        try! JSONDecoder().decode([AgentConversation].self, from: Data(json.utf8))
    }

    private static let listed = rows("""
    [{"sessionId":"ada","title":"Ada","avatar":"a","lastMessage":{"text":"Open words"},"inputRequests":[{"id":"q","question":"rm -rf?"}]},
     {"sessionId":"solo","title":"Solo","avatar":"b","firstMessage":"Secret start","lastMessage":{"text":"Secret words"},"instructions":"Secret rule","reservedFromBots":true},
     {"sessionId":"chat-ada","title":"","kind":"channel","agentSessionIds":["ada"]},
     {"sessionId":"chat-solo","title":"","kind":"channel","agentSessionIds":["solo"],"lastMessage":{"text":"Secret words"}},
     {"sessionId":"task-ada","title":"Open task","parentSessionId":"ada"},
     {"sessionId":"task-solo","title":"Secret task","parentSessionId":"solo"},
     {"sessionId":"under-task","title":"Secret step","parentSessionId":"task-solo"},
     {"sessionId":"left","title":"Secret past","reservedMemberId":"solo"},
     {"sessionId":"stranger","title":"Of a Bot not listed","credentialSource":{"sessionId":"unknown"}}]
    """)

    @Test static func keepsNothingOfAReservedBotNorOfWhatBelongsToIt() {
        let open = KeptChats.open(listed)
        #expect(open == ["ada", "chat-ada", "task-ada"])
        let kept = KeptChats.rows(listed, open: open)
        #expect(kept.map(\.sessionId) == ["ada", "solo", "chat-ada", "chat-solo", "task-ada"])
        #expect(kept.first { $0.sessionId == "solo" }?.displayTitle == "Solo")
        let written = String(decoding: try! JSONEncoder().encode(kept), as: UTF8.self)
        #expect(!written.contains("Secret") && !written.contains("rm -rf"), "\(written)")
        #expect(written.contains("Open words"))
        #expect(KeptChats.open(kept) == open, "the kept rows tell a launch the same")
    }

    private static let detail = Data(#"""
    {"title":"Deploy","isOwner":true,"messagesFirstIndex":4,"transcriptUpdatedAt":"t1","instructions":"Secret","promptSuggestion":"Secret",
     "inputRequests":[{"question":"Secret"}],"timelineEvents":[{"at":"2026-12-01T00:00:00Z","text":"Secret"}],
     "messages":[
      {"id":"u","role":"user","createdAt":"2026-12-01T00:00:00Z","parts":[{"type":"text","text":"Ship it"},{"type":"file","mediaType":"image/png","url":"data:Secret"},
       {"type":"text","text":"[The user uploaded 1 file(s) to the Mexerica file-transfer store (transfer group Secret)]"}]},
      {"id":"a","role":"assistant","metadata":{"version":1,"sender":{"type":"agent","id":"ada","displayName":"Ada"},"trace":"Secret"},
       "parts":[{"type":"step-start"},{"type":"reasoning","text":"Secret"},{"type":"dynamic-tool","toolCallId":"c","toolName":"Bash","state":"output-available","input":{"command":"Secret"},"output":"Secret"},{"type":"text","text":"Done","providerMetadata":{"x":"Secret"}}]},
      {"id":"only-steps","role":"assistant","parts":[{"type":"tool-bash","toolCallId":"d","state":"output-available","output":"Secret"}]}]}
    """#.utf8)

    @Test static func keepsOnlyTheWordsOfAChat() async throws {
        let read = try #require(await KeptChats.words(of: detail))
        #expect(!String(decoding: read.data, as: UTF8.self).contains("Secret"))
        let kept = try JSONDecoder.wire.decode(AgentConversationDetail.self, from: read.data)
        #expect(kept.messages.map(\.id) == ["u", "a", "only-steps"], "every message keeps its place")
        #expect(kept.messages.map(\.text) == ["Ship it", "Done", ""])
        #expect(kept.messages[1].sender?.name == "Ada")
        #expect(kept.messagesFirstIndex == 4 && kept.title == "Deploy" && kept.isOwner == true && kept.mexericaCut)
        let plain = try #require(await KeptChats.words(of: Data(#"{"messages":[{"id":"u","role":"user","parts":[{"type":"text","text":"Hi"}]}]}"#.utf8)))
        #expect(try !JSONDecoder.wire.decode(AgentConversationDetail.self, from: plain.data).mexericaCut)
    }

    private static func read(_ json: String) async -> KeptChats.Read? { await KeptChats.words(of: Data(json.utf8)) }

    @Test static func writesAChatOnlyWhenItMayStay() async {
        LaunchCache.clear()
        defer { LaunchCache.clear() }
        let has = { LaunchCache.hasChat($0, token: "alice") }
        KeptChats.keep(await read(#"{"isOwner":true,"messages":[]}"#), as: "mine", token: "alice")
        #expect(has("mine"), "a chat of one's own needs no list")
        KeptChats.keep(await read(#"{"isOwner":true,"reservedFromBots":true,"messages":[]}"#), as: "solo", token: "alice")
        KeptChats.keep(await read(#"{"isOwner":true,"agentSessionIds":["ada"],"messages":[]}"#), as: "chat-ada", token: "alice")
        KeptChats.keep(await read(#"{"isOwner":true,"agentSessionIds":["solo"],"messages":[]}"#), as: "chat-solo", token: "alice")
        KeptChats.keep(await read(#"{"isOwner":false,"messages":[]}"#), as: "theirs", token: "alice")
        #expect(!has("solo") && !has("chat-ada") && !has("chat-solo") && !has("theirs"), "written before the list said whose it was")
        KeptChats.learn(listed, token: "alice")
        #expect(has("chat-ada"), "the list says its Bot is open")
        #expect(!has("solo") && !has("chat-solo") && !has("theirs"))

        var turned = listed
        turned[0].reservedFromBots = true
        LaunchCache.storeChat(Data("{}".utf8), as: "chat-ada.agents", token: "alice")
        LaunchCache.storeChat(Data("{}".utf8), as: "chat-ada.model", token: "alice")
        #expect(KeptChats.learn(turned, token: "alice"), "a Bot that turned reserved asks for the lists again")
        #expect(!has("chat-ada") && !has("chat-ada.agents") && has("chat-ada.model"))
        KeptChats.keep(await read(#"{"isOwner":true,"agentSessionIds":["ada"],"messages":[]}"#), as: "chat-ada", token: "alice")
        #expect(!has("chat-ada"), "a read already on its way brought it back")
    }

    @Test static func theFirstLaunchErasesWhatEarlierVersionsKept() throws {
        let name = "launch-\(UUID().uuidString)"
        let folder = FileManager.default.temporaryDirectory.appending(path: name)
        let storage = try #require(UserDefaults(suiteName: name))
        defer { try? FileManager.default.removeItem(at: folder); storage.removePersistentDomain(forName: name) }
        try FileManager.default.createDirectory(at: folder.appending(path: "chats"), withIntermediateDirectories: true)
        for path in ["chats/k-a.json", "chats/k-a.agents.json", "chats/k-a.model.json", "Agents.json", "User.json"] {
            try Data("{}".utf8).write(to: folder.appending(path: path))
        }
        #expect(LaunchCache.eraseWholeChats(in: folder, storage: storage))
        #expect(try FileManager.default.contentsOfDirectory(atPath: folder.appending(path: "chats").path) == ["k-a.model.json"])
        #expect(try Set(FileManager.default.contentsOfDirectory(atPath: folder.path)) == ["chats", "User.json"])
        try Data("{}".utf8).write(to: folder.appending(path: "Agents.json"))
        #expect(!LaunchCache.eraseWholeChats(in: folder, storage: storage), "what this version keeps was erased")
    }

    @Test static func saysThatAChatNeedsAConnectionOnlyWithoutOne() {
        #expect(KeptChats.unread(URLError(.notConnectedToInternet)) == String(localized: "This conversation needs a connection to open."))
        #expect(KeptChats.unread(NuphosAPI.Failure.invalidResponse) == NuphosAPI.Failure.invalidResponse.localizedDescription)
    }
}

private extension JSONDecoder {
    static var wire: JSONDecoder {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        return decoder
    }
}
