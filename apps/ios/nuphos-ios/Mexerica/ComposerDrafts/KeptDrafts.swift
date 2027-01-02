import CryptoKit
import Foundation

/// Unsent composer text kept on this device through a process death: one AES-GCM file outside every
/// backup, under a key that stays in this device's Keychain. Nothing here is ever logged.
final class KeptDrafts {
    struct Entry: Codable, Equatable {
        /// A hash of the signed-in session, never the session token itself.
        let identity: String
        let team: String
        let session: String
        var text: String
        /// Files were attached to the text. They are not kept.
        var attached: Bool
        /// The app closed while files were attached, so only the text came back.
        var lost: Bool
    }

    private let directory: URL
    private let readKey: () throws -> String?
    private let writeKey: (String) throws -> Void
    private let deleteKey: () -> Void
    /// The Keychain is asked once, not on every keystroke.
    private var cachedKey: SymmetricKey?

    init(directory: URL, readKey: @escaping () throws -> String?, writeKey: @escaping (String) throws -> Void,
         deleteKey: @escaping () -> Void) {
        self.directory = directory
        self.readKey = readKey
        self.writeKey = writeKey
        self.deleteKey = deleteKey
    }

    private static let keyName = "composer-drafts-key-v1"
    private var file: URL { directory.appending(path: "drafts.bin") }

    static func device() -> KeptDrafts {
        KeptDrafts(directory: URL.applicationSupportDirectory.appending(path: "ComposerDrafts"),
                   readKey: { try Keychain.load(keyName) },
                   writeKey: { try Keychain.write($0, for: keyName) },
                   deleteKey: { Keychain.delete(keyName) })
    }

    /// Nil when nothing can be read now, as with a locked Keychain. A file no key opens is removed.
    func load() -> [Entry]? {
        guard FileManager.default.fileExists(atPath: file.path) else { return [] }
        do {
            let key = try existingKey()
            let sealed = try Data(contentsOf: file)
            if let key, let box = try? AES.GCM.SealedBox(combined: sealed), let plain = try? AES.GCM.open(box, using: key),
               let entries = try? JSONDecoder().decode([Entry].self, from: plain) {
                return entries
            }
        } catch {
            return nil
        }
        try? FileManager.default.removeItem(at: file)
        return []
    }

    func save(_ entries: [Entry]) {
        guard !entries.isEmpty else {
            try? FileManager.default.removeItem(at: file)
            return
        }
        guard let key = try? existingKey() ?? newKey(), let plain = try? JSONEncoder().encode(entries),
              let sealed = try? AES.GCM.seal(plain, using: key).combined else { return }
        var folder = directory
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? folder.setResourceValues(values)
        #if os(iOS)
        let options: Data.WritingOptions = [.atomic, .completeFileProtectionUntilFirstUserAuthentication]
        #else
        let options: Data.WritingOptions = .atomic
        #endif
        try? sealed.write(to: file, options: options)
    }

    /// The file and its key both go, so no copy of the file can be opened again.
    func erase() {
        try? FileManager.default.removeItem(at: file)
        cachedKey = nil
        deleteKey()
    }

    private func existingKey() throws -> SymmetricKey? {
        if let cachedKey { return cachedKey }
        cachedKey = try readKey().flatMap { Data(base64Encoded: $0) }.map { SymmetricKey(data: $0) }
        return cachedKey
    }

    private func newKey() throws -> SymmetricKey {
        let key = SymmetricKey(size: .bits256)
        try writeKey(key.withUnsafeBytes { Data($0).base64EncodedString() })
        cachedKey = key
        return key
    }
}
