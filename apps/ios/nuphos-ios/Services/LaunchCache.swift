// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import Foundation
import CryptoKit

/// What the last launch showed, so the next one can paint it at once and
/// refresh behind it. Only a convenience: a missing or unreadable file means
/// a normal launch, and signing out deletes it.
enum LaunchCache {
    /// The signed-in user, for opening Home before `/auth/me` answers. Kept
    /// only with the AI notice version it was accepted under.
    struct User: Codable {
        let user: NuphosUser
        let aiConsentVersion: String
    }

    /// The home lists for the team they were showing: the Agent page's first
    /// page, the chats and Bots when they had loaded, and the pinned chats and
    /// Bots in shelf order when the favorites had been read.
    struct Agents: Codable {
        let team: Team
        let conversations: [AgentConversation]
        var accountKey: String? = nil
        var channels: [AgentConversation]? = nil
        var bots: [AgentConversation]? = nil
        var pins: [String]? = nil
    }

    /// The server said this sign-in accepted the Terms in force, so a launch opens Home before it
    /// answers again. Dated, as the lists are, by that answer.
    struct Terms: Codable {
        let accountKey: String
        let userId: String
        let server: String
        /// False for a server that asks for no Terms: enough for the car, never to open Home early.
        var asked = true
    }

    /// The lists a launch would show.
    static var hasLists: Bool { directory.map { isFresh($0.appending(path: "\(Agents.self).json")) } ?? false }

    static func terms(token: String, userId: String) -> Terms? {
        read(Terms.self).flatMap { $0.accountKey == accountKey(token) && $0.userId == userId && $0.server == NuphosAPI.baseURL(for: token).absoluteString ? $0 : nil }
    }

    static func rememberTerms(token: String, userId: String, asked: Bool = true) {
        guard !hasEnded(token) else { return }
        write(Terms(accountKey: accountKey(token), userId: userId, server: NuphosAPI.baseURL(for: token).absoluteString, asked: asked))
    }

    /// The server has no AI consent for this account: a later launch waits for its answer.
    static func forgetUser() {
        guard let directory else { return }
        try? FileManager.default.removeItem(at: directory.appending(path: "\(User.self).json"))
    }

    static func forgetTerms() {
        guard let directory else { return }
        try? FileManager.default.removeItem(at: directory.appending(path: "\(Terms.self).json"))
    }

    /// The key of the last token asked about, so a list that asks per row hashes the token once.
    private static var lastAccountKey: (token: String, key: String)?

    static func accountKey(_ token: String) -> String {
        if let last = lastAccountKey, last.token == token { return last.key }
        let key = SHA256.hash(data: Data(token.utf8)).map { String(format: "%02x", $0) }.joined()
        lastAccountKey = (token, key)
        return key
    }

    static func read<T: Decodable>(_ type: T.Type) -> T? {
        guard let directory else { return nil }
        let url = directory.appending(path: "\(T.self).json")
        // Who is signed in is confirmed by the sign-in; everything else is as old as its last read.
        guard T.self == User.self || isFresh(url), let data = try? Data(contentsOf: url) else { return nil }
        return try? JSONDecoder().decode(type, from: data)
    }

    static func write<T: Encodable>(_ value: T) {
        guard let directory, let data = try? JSONEncoder().encode(value) else { return }
        save(data, to: directory.appending(path: "\(T.self).json"))
    }

    /// The last read of a chat, by name, so it opens on what it showed while it is read
    /// again, after a relaunch too. Only the chats read last are kept.
    static func chat(_ name: String, token: String) -> Data? {
        guard let url = chatURL(name, token: token), isFresh(url) else { return nil }
        return try? Data(contentsOf: url)
    }

    /// Whether a chat is kept, without reading it.
    static func hasChat(_ name: String, token: String) -> Bool {
        guard let url = chatURL(name, token: token) else { return false }
        return isFresh(url)
    }

    static func storeChat(_ data: Data, as name: String, token: String) {
        guard !hasEnded(token), let url = chatURL(name, token: token) else { return }
        save(data, to: url)
        let keys: Set<URLResourceKey> = [.contentModificationDateKey]
        guard let files = try? FileManager.default.contentsOfDirectory(
            at: url.deletingLastPathComponent(), includingPropertiesForKeys: Array(keys)), files.count > chatLimit else { return }
        let date = { (file: URL) in (try? file.resourceValues(forKeys: keys))?.contentModificationDate ?? .distantPast }
        for file in files.sorted(by: { date($0) > date($1) }).dropFirst(chatLimit) {
            try? FileManager.default.removeItem(at: file)
        }
    }

    /// A chat keeps its read and, for a group chat, its agents: about twenty chats.
    static let chatLimit = 40

    /// The server no longer gives this chat to the account.
    static func forgetChat(_ id: String, token: String) {
        KeptChats.forget(id, token: token)
        remove([id, "\(id).agents", "\(id).model"], token: token)
    }

    /// Mexerica: this chat may not stay on the device. A model picked for its next reply still may.
    static func dropWords(_ id: String, token: String) { remove([id, "\(id).agents"], token: token) }

    private static func remove(_ names: [String], token: String) {
        for name in names {
            if let url = chatURL(name, token: token) { try? FileManager.default.removeItem(at: url) }
        }
    }

    private struct Teams: Codable { let accountKey: String; let ids: [String] }

    /// The account's teams as the server lists them. Leaving one drops what was kept while in it, and
    /// so does not knowing which teams the kept chats came from.
    static func keepTeams(_ ids: [String], token: String) {
        guard !hasEnded(token), let directory else { return }
        let known = read(Teams.self).flatMap { $0.accountKey == accountKey(token) ? $0.ids : nil }
        if known.map({ !Set($0).isSubset(of: ids) }) ?? true { try? FileManager.default.removeItem(at: directory.appending(path: "chats")) }
        if let shown = read(Agents.self)?.team.id, !ids.contains(shown) {
            try? FileManager.default.removeItem(at: directory.appending(path: "\(Agents.self).json"))
        }
        write(Teams(accountKey: accountKey(token), ids: ids))
    }

    /// How long a list or a chat is kept after the server last gave it.
    static let lifetime: TimeInterval = 14 * 24 * 60 * 60

    /// A date ahead of the clock counts as expired: it says nothing about when the server answered.
    private static func isFresh(_ url: URL) -> Bool {
        guard let read = (try? FileManager.default.attributesOfItem(atPath: url.path(percentEncoded: false)))?[.modificationDate] as? Date else { return false }
        let age = Date.now.timeIntervalSince(read)
        if age > -60, age < lifetime { return true }
        try? FileManager.default.removeItem(at: url)
        return false
    }

    static func dropExpired() {
        guard let directory else { return }
        let chats = (try? FileManager.default.contentsOfDirectory(at: directory.appending(path: "chats"), includingPropertiesForKeys: nil)) ?? []
        for url in chats + ["\(Agents.self)", "\(Terms.self)"].map({ directory.appending(path: "\($0).json") }) { _ = isFresh(url) }
    }

    /// Sign-ins closed since the app opened: an answer still on its way to one is not kept.
    private static var ended: Set<String> = []
    static func hasEnded(_ token: String) -> Bool { ended.contains(accountKey(token)) }
    static func signedIn(_ token: String?, after previous: String?) {
        if let previous, previous != token { ended.insert(accountKey(previous)) }
        if let token { ended.remove(accountKey(token)) }
    }

    static func clear() {
        KeptChats.forgetAll()
        guard let directory else { return }
        try? FileManager.default.removeItem(at: directory)
    }

    /// Mexerica: earlier versions kept whole chats, steps and reserved Bots included, and nothing in
    /// those files tells them all apart: the first launch of this one erases them.
    @discardableResult
    static func eraseWholeChats(in directory: URL, storage: UserDefaults = .standard) -> Bool {
        let key = "mexerica.launchCache.wordsOnly.\(directory.lastPathComponent)"
        guard !storage.bool(forKey: key) else { return false }
        let chats = (try? FileManager.default.contentsOfDirectory(at: directory.appending(path: "chats"), includingPropertiesForKeys: nil)) ?? []
        for url in chats where !url.lastPathComponent.hasSuffix(".model.json") { try? FileManager.default.removeItem(at: url) }
        try? FileManager.default.removeItem(at: directory.appending(path: "\(Agents.self).json"))
        storage.set(true, forKey: key)
        return true
    }

    private static func save(_ data: Data, to url: URL) {
        try? FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? data.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    private static func chatURL(_ name: String, token: String) -> URL? {
        directory?.appending(path: "chats/\(accountKey(token).prefix(16))-\(name).json")
    }

    /// A preview run answers from a fixture, so there is nothing here worth painting and
    /// nothing worth keeping: this cache outlives a launch, and UI test suites share one
    /// installed app, so suite B would open on suite A's conversations. A test that
    /// relaunches onto its own cache names one, which no other run reads.
    private static let directory: URL? = {
        let directory = place
        if let directory { eraseWholeChats(in: directory) }
        return directory
    }()

    private static var place: URL? {
        #if DEBUG
        if PreviewIsolation.isActive {
            guard let run = ProcessInfo.processInfo.environment["NUPHOS_PREVIEW_LAUNCH_CACHE"] else { return nil }
            return URL.cachesDirectory.appending(path: "launch-preview-\(run)", directoryHint: .isDirectory)
        }
        #endif
        return URL.cachesDirectory.appending(path: "launch", directoryHint: .isDirectory)
    }
}
