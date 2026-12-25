import CryptoKit
import Foundation

/// Where the places are kept: one file for each account, on this device only. It is left out of
/// backups, never sent to the server, and readable with the screen locked once the device was
/// unlocked after a restart, because that is when most arrivals happen.
struct PlaceStore {
    let folder: URL

    static let standard = PlaceStore(folder: URL.applicationSupportDirectory.appending(path: "places"))

    private func file(_ account: String) -> URL {
        let name = SHA256.hash(data: Data(account.utf8)).map { String(format: "%02x", $0) }.joined()
        return folder.appending(path: "\(name).json")
    }

    /// Throws when a file is there and cannot be read, so nobody saves an empty list over it.
    func load(_ account: String) throws -> PlaceBook {
        let file = file(account)
        try? FileManager.default.removeItem(at: Self.mark(file))
        guard FileManager.default.fileExists(atPath: file.path) else { return PlaceBook() }
        return try JSONDecoder().decode(PlaceBook.self, from: Data(contentsOf: file))
    }

    func save(_ book: PlaceBook, _ account: String) throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        var folder = folder
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try folder.setResourceValues(values)
        try JSONEncoder().encode(book).write(to: file(account), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    func erase(_ account: String) { erase(file(account)) }

    /// A session that ended by itself keeps its places for the same account's next sign-in, which a
    /// deleted account never has: they go once nobody was signed in to it for as long as its unsent
    /// messages wait (`OfflineOutbox.eraseUnclaimed`).
    func eraseUnclaimed(signedIn: [String], now: Date = .now) {
        let claimed = Set(signedIn.map { file($0).lastPathComponent })
        for name in (try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? [] where name.hasSuffix(".json") {
            let file = folder.appending(path: name)
            let mark = Self.mark(file)
            if claimed.contains(name) {
                try? FileManager.default.removeItem(at: mark)
            } else if let since = (try? String(contentsOf: mark, encoding: .utf8)).flatMap(TimeInterval.init), since <= now.timeIntervalSince1970 {
                if now.timeIntervalSince1970 - since >= OfflineOutbox.unclaimedLifetime { erase(file) }
            } else {
                try? Data("\(now.timeIntervalSince1970)".utf8).write(to: mark, options: .atomic)
            }
        }
    }

    /// Since when nobody is signed in to the file's account; opening the account clears it.
    private static func mark(_ file: URL) -> URL { file.appendingPathExtension("unclaimed") }

    private func erase(_ file: URL) {
        try? FileManager.default.removeItem(at: file)
        try? FileManager.default.removeItem(at: Self.mark(file))
    }
}
