import Foundation
import Testing
@testable import nuphos_ios

enum LaunchCacheTests {
    @Test static func run() {
        keepsTheListThroughARoundTrip()
        keepsTheUserThroughARoundTrip()
        keepsTheChatsWithTheList()
        keepsTheChatsReadLast()
        dropsWhatTheServerHasNotGivenLately()
        dropsWhatTheAccountCanNoLongerOpen()
        keepsNothingThatArrivesAfterSigningOut()
        erasesTheResponsesEarlierVersionsKept()
        print("Launch cache passed")
    }

    // The cache is written with the synthesized encoder and read with the
    // hand-written decoders the API uses; a field that does not survive
    // would quietly show a different list at launch.
    private static func keepsTheListThroughARoundTrip() {
        let row = AgentConversation(
            sessionId: "ses_1", teamId: "team-1", title: "Deploy", firstMessage: "Ship it",
            messageCount: 4, createdAt: Date(timeIntervalSince1970: 1_700_000_000.25),
            lastActiveAt: Date(timeIntervalSince1970: 1_700_000_100.5),
            owner: .init(id: "u1", name: "Ada", email: nil, avatarURL: nil, deactivated: nil),
            isOwner: false, readOnly: true, agentRuntime: "codex", runtimeId: "rt1", runtimeLabel: "Mac",
            activeRun: .init(streamId: "st1", startedAt: nil), runtimeState: .object(["phase": .string("idle")]),
            activitySeq: 7, readSeq: 5, parentSessionId: "ses_0"
        )
        let cached = LaunchCache.Agents(
            team: Team(id: "team-1", name: "Team", role: "EDITOR"),
            conversations: [row]
        )
        let decoded = try! JSONDecoder().decode(LaunchCache.Agents.self, from: JSONEncoder().encode(cached))
        #expect(decoded.team == cached.team)
        #expect(decoded.conversations == cached.conversations)
    }

    private static func keepsTheUserThroughARoundTrip() {
        let cached = LaunchCache.User(
            user: NuphosUser(id: "u1", email: "ada@example.com", name: "Ada", username: "ada", avatarURL: ""),
            aiConsentVersion: "2026-11-23"
        )
        let decoded = try! JSONDecoder().decode(LaunchCache.User.self, from: JSONEncoder().encode(cached))
        #expect(decoded.user == cached.user)
        #expect(decoded.aiConsentVersion == cached.aiConsentVersion)
    }

    /// The chats and Bots ride with the list; a file from before them still opens the list.
    private static func keepsTheChatsWithTheList() {
        let team = Team(id: "team-1", name: "Team", role: "EDITOR")
        let chat = AgentConversation(
            sessionId: "chat_1", teamId: "team-1", title: "Release", messageCount: 2,
            createdAt: Date(timeIntervalSince1970: 1_700_000_000), lastActiveAt: Date(timeIntervalSince1970: 1_700_000_050)
        )
        let cached = LaunchCache.Agents(team: team, conversations: [], accountKey: "k", channels: [chat], bots: [], pins: ["chat_1"])
        let decoded = try! JSONDecoder().decode(LaunchCache.Agents.self, from: JSONEncoder().encode(cached))
        #expect(decoded.channels == [chat])
        #expect(decoded.bots == [])
        #expect(decoded.pins == ["chat_1"], "the pins ride with the list")
        let older = try! JSONDecoder().decode(LaunchCache.Agents.self, from: JSONEncoder().encode(
            LaunchCache.Agents(team: team, conversations: [], accountKey: "k")))
        #expect(older.channels == nil, "a list kept without its chats must not show an empty Chats tab")
        #expect(older.pins == nil, "a list kept before its pins names none")
    }

    /// A chat's read comes back for the account that read it, and only the latest are kept.
    private static func keepsTheChatsReadLast() {
        LaunchCache.clear()
        defer { LaunchCache.clear() }
        let read = Data(#"{"messages":[]}"#.utf8)
        LaunchCache.storeChat(read, as: "ses_1", token: "alice")
        #expect(LaunchCache.chat("ses_1", token: "alice") == read)
        #expect(LaunchCache.chat("ses_1", token: "bob") == nil, "another account must not open on this read")
        for i in 0..<(LaunchCache.chatLimit + 5) { LaunchCache.storeChat(read, as: "more_\(i)", token: "alice") }
        let kept = (0..<(LaunchCache.chatLimit + 5)).filter { LaunchCache.chat("more_\($0)", token: "alice") != nil }
        #expect(kept.count <= LaunchCache.chatLimit, "kept \(kept.count) chats")
        LaunchCache.clear()
        #expect(LaunchCache.chat("more_0", token: "alice") == nil, "signing out must drop every chat")
    }

    private static let chats = URL.cachesDirectory.appending(path: "launch/chats")
    private static func date(_ days: Double) {
        let folder = chats.deletingLastPathComponent()
        for url in try! FileManager.default.contentsOfDirectory(at: chats, includingPropertiesForKeys: nil) + [folder.appending(path: "Agents.json")] {
            try? FileManager.default.setAttributes([.modificationDate: Date.now.addingTimeInterval(days * 86_400)], ofItemAtPath: url.path)
        }
    }
    private static func keepOne() {
        LaunchCache.clear()
        LaunchCache.storeChat(Data("{}".utf8), as: "ses_1", token: "alice")
        LaunchCache.write(LaunchCache.Agents(team: Team(id: "team-1", name: "Team", role: "EDITOR"), conversations: []))
    }

    private static func dropsWhatTheServerHasNotGivenLately() {
        defer { LaunchCache.clear() }
        keepOne()
        date(-13)
        #expect(LaunchCache.hasChat("ses_1", token: "alice") && LaunchCache.read(LaunchCache.Agents.self) != nil)
        for days in [-15.0, 2] {
            keepOne()
            date(days)
            #expect(LaunchCache.chat("ses_1", token: "alice") == nil, "a chat dated \(days) days from now was shown")
            #expect(LaunchCache.read(LaunchCache.Agents.self) == nil, "the lists dated \(days) days from now were shown")
            keepOne()
            date(days)
            LaunchCache.dropExpired()
            #expect(try! FileManager.default.contentsOfDirectory(atPath: chats.path).isEmpty, "an expired chat stayed on the device")
        }
    }

    private static func dropsWhatTheAccountCanNoLongerOpen() {
        defer { LaunchCache.clear() }
        keepOne()
        LaunchCache.keepTeams(["team-1", "team-2"], token: "alice")
        #expect(!LaunchCache.hasChat("ses_1", token: "alice"), "chats of unknown teams stayed")
        for i in 0...LaunchCache.chatLimit { LaunchCache.storeChat(Data("{}".utf8), as: "ses_\(i)", token: "alice") }
        let last = "ses_\(LaunchCache.chatLimit)"
        LaunchCache.storeChat(Data("[]".utf8), as: "\(last).agents", token: "alice")
        LaunchCache.keepTeams(["team-1", "team-2", "team-3"], token: "alice")
        #expect(LaunchCache.hasChat(last, token: "alice"), "a team gained dropped the chats")
        LaunchCache.forgetChat(last, token: "alice")
        #expect(!LaunchCache.hasChat(last, token: "alice") && !LaunchCache.hasChat("\(last).agents", token: "alice"))
        LaunchCache.keepTeams(["team-1"], token: "alice")
        #expect(((try? FileManager.default.contentsOfDirectory(atPath: chats.path)) ?? []).isEmpty, "the chats of a team left stayed")
        #expect(LaunchCache.read(LaunchCache.Agents.self) != nil, "the lists of the team that stayed were dropped")
        LaunchCache.keepTeams([], token: "alice")
        #expect(LaunchCache.read(LaunchCache.Agents.self) == nil)
    }

    private static func keepsNothingThatArrivesAfterSigningOut() {
        LaunchCache.clear()
        defer { LaunchCache.clear() }
        LaunchCache.signedIn("carol", after: nil)
        LaunchCache.signedIn(nil, after: "carol")
        LaunchCache.storeChat(Data("{}".utf8), as: "ses_1", token: "carol")
        #expect(!LaunchCache.hasChat("ses_1", token: "carol"))
        LaunchCache.signedIn("carol", after: nil)
        LaunchCache.storeChat(Data("{}".utf8), as: "ses_1", token: "carol")
        #expect(LaunchCache.hasChat("ses_1", token: "carol"))
    }

    private static func erasesTheResponsesEarlierVersionsKept() {
        let caches = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: caches) }
        let folder = caches.appending(path: "test.app")
        try! FileManager.default.createDirectory(at: folder.appending(path: "fsCachedData"), withIntermediateDirectories: true)
        for name in ["Cache.db", "Cache.db-wal", "other"] { try! Data("x".utf8).write(to: folder.appending(path: name)) }
        ResponseCache.eraseDisk(in: caches, bundle: "test.app")
        #expect(try! FileManager.default.contentsOfDirectory(atPath: folder.path) == ["other"])
        #expect(URLCache.shared.diskCapacity == 0, "the app keeps responses on disk")
    }
}
