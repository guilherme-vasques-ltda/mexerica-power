import CryptoKit
import Foundation

/// The phone's client of typed Vault entries (MEP-561), as Desktop's
/// `electron/mexerica/vault-entries/client.ts`: an entry is checked before it is sealed and after it
/// is opened, the id asked for is the id read (a server answering with another entry is refused),
/// ids are lowercase, and a newer client's entry is shown as unavailable, never written back.
struct EntryClient {
    struct Refused: Error { let failures: [EntrySchema.Failure] }
    struct Unavailable: LocalizedError {
        let message: String
        var errorDescription: String? { message }
    }

    struct Summary: Identifiable, Equatable {
        let id: String
        let revision: Int
        let updatedAt: String
        let deviceIds: [String]
        let rekey: Bool
        let type: String?
        let title: String?
    }

    struct Opened: Equatable {
        let entry: EntrySchema.Entry
        let revision: Int
        let deviceIds: [String]
    }

    static let summaryBytes = 1024

    let api: EntryTransport
    let userId: String
    let deviceId: String
    /// This phone's private key, after Face ID or the passcode.
    let privateKey: @Sendable () async throws -> Curve25519.KeyAgreement.PrivateKey
    let devices: @Sendable () async throws -> [VaultAPI.Device]
    /// The listed devices a new key for `entry:ID` may go to: the ones confirmed on this iPhone (MEP-658).
    let confirmed: @Sendable ([VaultAPI.Device], String) async throws -> [VaultAPI.Device]
    var today: @Sendable () -> String = {
        let formatter = DateFormatter()
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.dateFormat = "yyyy-MM-dd"
        return formatter.string(from: Date())
    }
    var newId: @Sendable () -> String = { UUID().uuidString }

    private func bound(_ id: String) -> EntrySeal.Bound { EntrySeal.Bound(userId: userId, id: id) }

    private func key(_ keys: [VaultAPI.Key], _ id: String, _ mine: Curve25519.KeyAgreement.PrivateKey) throws -> Data? {
        guard let wrapped = keys.first(where: { $0.deviceId == deviceId }) else { return nil }
        return try EntrySeal.unwrapKey(wrapped.wrapped, bound: bound(id), with: mine)
    }

    func available() async -> Bool { await api.capabilities()?.version == EntrySchema.version }

    func documents() async -> Bool {
        guard let found = await api.capabilities() else { return false }
        return found.version == EntrySchema.version && found.documents == true
    }

    func list() async throws -> [Summary] {
        let listed = try await api.list()
        // A cancelled Face ID still lists every entry, by its encrypted row only.
        let mine = try? await privateKey()
        return listed.map { found in
            var shown: (String, String)?
            if let mine, let entryKey = try? key(found.keys, found.id, mine),
               let plain = try? EntrySeal.openPart(entryKey, purpose: "summary", bound: bound(found.id), revision: found.revision, sealed: found.summary),
               let summary = EntrySchema.parse(plain) as? [String: Any],
               (summary["v"] as? NSNumber)?.intValue == EntrySchema.version,
               let type = summary["type"] as? String, EntrySchema.types.contains(type), let title = summary["title"] as? String {
                shown = (type, title)
            }
            return Summary(id: found.id, revision: found.revision, updatedAt: found.updatedAt, deviceIds: found.keys.map(\.deviceId),
                           rekey: found.rekey == true, type: shown?.0, title: shown?.1)
        }
    }

    func read(_ asked: String) async throws -> Opened {
        let id = asked.lowercased()
        let found = try await api.get(id)
        guard found.id == id else { throw Unavailable(message: String(localized: "The server answered with another entry.")) }
        let mine = try await privateKey()
        guard let entryKey = try key(found.keys, id, mine) else {
            throw Unavailable(message: String(localized: "This entry is not shared with this device."))
        }
        let body = try EntrySeal.openPart(entryKey, purpose: "body", bound: bound(id), revision: found.revision, sealed: found.body)
        guard case .ok(let entry) = EntrySchema.check(EntrySchema.parse(body), today: today()) else {
            throw Unavailable(message: String(localized: "This entry was saved by a newer app. Update Mexerica to open it."))
        }
        return Opened(entry: entry, revision: found.revision, deviceIds: found.keys.map(\.deviceId))
    }

    /// Saves under a new key for this phone and the enrolled `deviceIds`; `id` and `revision` as read, none for new.
    @discardableResult
    func save(_ entry: EntrySchema.Entry, id: String? = nil, revision: Int? = nil, deviceIds: [String] = []) async throws -> (id: String, revision: Int) {
        let reparsed = EntrySchema.parse(Data(EntrySchema.canonicalJSON(entry).utf8))
        let checked = EntrySchema.check(reparsed, today: today())
        guard case .ok(let ok) = checked else {
            if case .refused(let failures) = checked { throw Refused(failures: failures) }
            throw Refused(failures: [])
        }
        let target = (id ?? newId()).lowercased()
        let next = (revision ?? 0) + 1
        let entryKey = EntrySeal.newKey()
        let wanted = Set([deviceId] + deviceIds)
        let listed = try await devices().filter { $0.state == .enrolled && wanted.contains($0.id) }
        let keys = try await confirmed(listed, "entry:\(target)").map { device in
            guard let publicKey = Data(base64Encoded: device.publicKey) else { throw EntrySeal.Invalid() }
            return VaultAPI.Key(deviceId: device.id, wrapped: try EntrySeal.wrapKey(entryKey, bound: bound(target), to: publicKey))
        }
        let summaryObject: [String: Any] = ["v": EntrySchema.version, "type": ok.type, "title": ok.title]
        var summary = try JSONSerialization.data(withJSONObject: summaryObject, options: [.sortedKeys, .withoutEscapingSlashes])
        // Padded with spaces to a fixed size, so it says nothing of the title's length.
        summary.append(Data(repeating: 0x20, count: max(0, Self.summaryBytes - summary.count)))
        let saved = try await api.put(
            target,
            summary: try EntrySeal.sealPart(entryKey, purpose: "summary", bound: bound(target), revision: next, plain: summary),
            body: try EntrySeal.sealPart(entryKey, purpose: "body", bound: bound(target), revision: next, plain: Data(EntrySchema.canonicalJSON(ok).utf8)),
            keys: keys, revision: revision, files: ok.file.map { [$0.object] } ?? []
        )
        return (saved.id, saved.revision)
    }

    func remove(_ id: String, revision: Int) async throws { try await api.remove(id.lowercased(), revision: revision) }

    /// Seals again what a departed device held and this phone opens; returns how many.
    func rotateLeft() async throws -> Int {
        var done = 0
        for summary in try await list() where summary.rekey && summary.type != nil {
            guard let opened = try? await read(summary.id) else { continue }
            if (try? await save(opened.entry, id: summary.id, revision: opened.revision, deviceIds: opened.deviceIds)) != nil { done += 1 }
        }
        return done
    }

    /// Seals and uploads a document's file; nil for a file that is too large or of another kind.
    func attach(name: String, bytes: Data) async throws -> EntrySchema.FileRef? {
        guard !bytes.isEmpty, bytes.count <= EntrySchema.maxFileBytes, let mime = EntryFiles.sniff(bytes) else { return nil }
        let object = UUID().uuidString.lowercased()
        let fileKey = EntrySeal.newKey()
        try await api.putFile(object, sealed: try EntrySeal.sealFile(fileKey, userId: userId, object: object, plain: bytes))
        return EntrySchema.FileRef(object: object, name: name, mime: mime, size: bytes.count, key: fileKey.base64EncodedString())
    }

    /// The file of document `id`, opened, named with the extension of its checked kind.
    func fileOf(_ id: String) async throws -> (name: String, bytes: Data) {
        guard let file = try await read(id).entry.file, let fileKey = Data(base64Encoded: file.key) else {
            throw Unavailable(message: String(localized: "This entry has no file."))
        }
        let plain = try EntrySeal.openFile(fileKey, userId: userId, object: file.object, sealed: try await api.getFile(file.object))
        guard plain.count == file.size else { throw Unavailable(message: String(localized: "This file does not match its entry.")) }
        return (EntryFiles.withExtension(file.name, mime: file.mime), plain)
    }
}

nonisolated enum EntryFiles {
    /// The kind a file's first bytes say it is: PDF, JPEG or PNG, never by its name.
    static func sniff(_ bytes: Data) -> String? {
        let b = [UInt8](bytes.prefix(8))
        if b.count >= 5, b[0..<5] == [0x25, 0x50, 0x44, 0x46, 0x2d] { return "application/pdf" }
        if b.count >= 3, b[0] == 0xff, b[1] == 0xd8, b[2] == 0xff { return "image/jpeg" }
        if b == [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] { return "image/png" }
        return nil
    }

    static func withExtension(_ name: String, mime: String) -> String {
        let ext = ["application/pdf": ".pdf", "image/jpeg": ".jpg", "image/png": ".png"][mime] ?? ""
        let lower = name.lowercased()
        if lower.hasSuffix(ext) || (mime == "image/jpeg" && lower.hasSuffix(".jpeg")) { return name }
        var stem = name
        if let dot = name.lastIndex(of: "."), !name[name.index(after: dot)...].contains("/") { stem = String(name[..<dot]) }
        return (stem.isEmpty ? "file" : stem) + ext
    }
}
