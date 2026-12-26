import CryptoKit
import Foundation

/// The Vault password on iPhone (MEP-1017), as Desktop's `electron/mexerica/vault-password/service.ts`,
/// when the server announces `vaultPassword: 1`. A device in the Vault creates it: it makes the Vault
/// key, seals its private half under the password and wraps for it what it reads. A new iPhone types it
/// and joins the Vault with no other device; a device already in it types it once, so it trusts the key
/// as the person's and not the server's. The Vault key's private half never leaves this type and the
/// Keychain: not to the screen, a log or analytics.
struct VaultPasswordService {
    struct Own {
        let deviceId: String
        let privateKey: Curve25519.KeyAgreement.PrivateKey
        /// Always derived from the private key held here, never taken from the server.
        var publicKey: String { VaultPasswordCrypto.publicKey(of: privateKey) }
    }

    /// The Vault key as the Keychain keeps it.
    nonisolated struct Kept: Equatable, Sendable {
        let publicKey: String
        let privateKey: Data
    }

    struct Status: Equatable, Sendable {
        var available = false
        var set = false
        var kind: VaultPasswordCrypto.Kind?
        /// Whether this iPhone keeps the Vault key the password opens.
        var unlockedHere = false
    }

    enum Failure: LocalizedError, Equatable {
        case notInVault, mismatch, noPassword, wrongPassword, typeCurrentFirst, tooShort, incomplete, itemsLeft

        var errorDescription: String? {
            switch self {
            case .notInVault: String(localized: "Add this device to your Vault first.")
            case .mismatch: String(localized: "The Vault sent a key that does not match this device. Nothing was changed.")
            case .noPassword: String(localized: "This Vault has no password yet.")
            case .wrongPassword: String(localized: "This is not the Vault password.")
            case .typeCurrentFirst: String(localized: "Type the current Vault password on this device first.")
            case .tooShort: String(localized: "Use at least \(VaultPasswordCrypto.minPasswordLength) characters.")
            case .incomplete: String(localized: "This key is not complete.")
            case .itemsLeft: String(localized: "Some items in your Vault have not reached this device yet, so the password was not changed. Try again in a few minutes, or change it on a device that opens them.")
            }
        }
    }

    struct Deps {
        var routes: any VaultPasswordRoutes
        var userId: String
        var devices: () async throws -> [VaultAPI.Device]
        /// This iPhone's device id and its private key; nil when it holds none.
        var own: () async throws -> (deviceId: String, privateKey: Curve25519.KeyAgreement.PrivateKey)?
        /// This iPhone's device id, read without asking for Face ID.
        var ownId: () -> String?
        /// The kept Vault key's public half, read without asking for Face ID.
        var keptPublicKey: () -> String?
        var loadKey: () async throws -> Kept?
        var saveKey: (Kept) throws -> Void
        var forgetKey: () -> Void
        /// Whether `device`'s id and fingerprint were compared on this iPhone.
        var isTrusted: (VaultAPI.Device) -> Bool
        var trust: (_ print: String, _ deviceId: String) -> Void
        var sync: (_ own: VaultPasswordSync.Own, _ vault: Curve25519.KeyAgreement.PrivateKey, _ known: [VaultPasswordWrap],
                   _ putWraps: ([VaultPasswordWrap]) async throws -> Void) async throws -> VaultPasswordSync.Result
        /// Whether a sync pass has work to do, judged from the lists alone, so a pass with nothing to
        /// do asks for no key.
        var pending: (_ ownId: String, _ known: [VaultPasswordWrap]) async throws -> Bool
        /// Whether this iPhone does not read some item or entry of the wraps, or cannot tell.
        var someUnread: (_ ownId: String, _ wraps: [VaultPasswordWrap]) async throws -> Bool
        var kdf = VaultPasswordCrypto.defaultKdf
        var newVaultKey: () -> Curve25519.KeyAgreement.PrivateKey = { Curve25519.KeyAgreement.PrivateKey() }
        var salt: () -> Data = { SymmetricKey(size: .bits128).withUnsafeBytes { Data($0) } }
    }

    let d: Deps

    init(_ deps: Deps) { d = deps }

    private func own() async throws -> Own {
        guard let stored = try await d.own() else { throw Failure.notInVault }
        return Own(deviceId: stored.deviceId, privateKey: stored.privateKey)
    }

    /// The server's entry for this iPhone, only when it lists the public key this iPhone holds. A list
    /// with the same id twice is refused whole.
    private func listedSelf(_ listed: [VaultAPI.Device], _ mine: Own) throws -> VaultAPI.Device? {
        guard Set(listed.map(\.id)).count == listed.count else { throw Failure.mismatch }
        let me = listed.first { $0.id == mine.deviceId }
        if let me, me.publicKey != mine.publicKey { throw Failure.mismatch }
        return me
    }

    /// The Vault key kept here, only when its private half yields the record's public key. A kept key
    /// claiming the record's public half while its private half does not is erased.
    private func held(_ record: VaultPasswordRecord?) async throws -> Curve25519.KeyAgreement.PrivateKey? {
        guard let record, let kept = try await d.loadKey(), kept.publicKey == record.publicKey else { return nil }
        guard let key = try? Curve25519.KeyAgreement.PrivateKey(rawRepresentation: kept.privateKey),
              VaultPasswordCrypto.publicKey(of: key) == record.publicKey else {
            d.forgetKey()
            return nil
        }
        return key
    }

    private func syncNow(_ record: VaultPasswordRecord, _ vaultKey: Curve25519.KeyAgreement.PrivateKey, _ mine: Own) async throws {
        guard VaultPasswordCrypto.publicKey(of: vaultKey) == record.publicKey else { throw Failure.mismatch }
        let listed = try await d.devices()
        guard let me = try listedSelf(listed, mine) else {
            // Removed from the Vault: the Vault key is of no use here any more.
            d.forgetKey()
            return
        }
        guard me.state == .enrolled else { return }
        VaultPasswordSync.trustEndorsed(
            record, vaultKey: vaultKey, userId: d.userId, ownId: mine.deviceId, listed: listed,
            isTrusted: d.isTrusted, trust: d.trust
        )
        _ = try await d.sync(
            .init(deviceId: mine.deviceId, privateKey: mine.privateKey), vaultKey, try await d.routes.wraps()
        ) { try await d.routes.putWraps(publicKey: record.publicKey, wraps: $0) }
    }

    /// Writes the record. When the write fails, the server is asked what it holds: a record with this very
    /// seal is this write, whose answer was lost, so it stands. Anything else is the failure it was.
    private func save(_ write: VaultPasswordWrite) async throws -> VaultPasswordRecord {
        do {
            return try await d.routes.put(write)
        } catch {
            guard let now = try? await d.routes.record(),
                  now.sealed == write.sealed, now.publicKey == write.publicKey else { throw error }
            return now
        }
    }

    /// What a new Vault key takes over from `oldKey`, so nothing only the old one opens is left behind,
    /// read here or not. A server that takes no wraps with the key drops the old ones: there a pass runs
    /// first, and no new key is made while the old one opens something not read here.
    private func oldWraps(
        _ record: VaultPasswordRecord, _ oldKey: Curve25519.KeyAgreement.PrivateKey, to publicKey: Data, _ mine: Own
    ) async throws -> VaultPasswordOldWraps? {
        if await d.routes.takesWraps() {
            return try VaultPasswordSync.rewrap(try await d.routes.wraps(), userId: d.userId, oldKey: oldKey, to: publicKey)
        }
        try await syncNow(record, oldKey, mine)
        let live = try await d.routes.wraps().filter { $0.stale != true }
        let open = try VaultPasswordSync.rewrap(live, userId: d.userId, oldKey: oldKey, to: publicKey).wraps
        if !open.isEmpty, try await d.someUnread(mine.deviceId, open) { throw Failure.itemsLeft }
        return nil
    }

    /// After a create or an unlock, which already stand: a failed pass is tried once more with the keys in
    /// hand, so without Face ID, and then left to the next sync. A key that does not match still throws.
    /// Answers whether the pass went through.
    private func syncAfter(_ record: VaultPasswordRecord, _ vaultKey: Curve25519.KeyAgreement.PrivateKey, _ mine: Own) async throws -> Bool {
        for _ in 0..<2 {
            do {
                try await syncNow(record, vaultKey, mine)
                return true
            } catch let refused as Failure {
                throw refused
            } catch VaultDeviceKey.Failure.cancelled {
                return false
            } catch {
                // A timeout already took its time: a second one would double the wait.
                if (error as? URLError)?.code == .timedOut { return false }
            }
        }
        return false
    }

    /// Asks the server first; absent, nothing else is asked. Reads no private key: a kept key is checked
    /// whole by every use of it (sync, create), which erases one that does not hold.
    func status() async throws -> Status {
        guard await d.routes.available() else { return Status() }
        let record = try await d.routes.record()
        return Status(
            available: true, set: record != nil, kind: record?.kind,
            unlockedHere: record != nil && d.keptPublicKey() == record?.publicKey
        )
    }

    /// Creates the password, or changes it from a device that holds the Vault key. `fresh` makes a new
    /// Vault key: someone who saw the old password and its seal no longer opens anything new, and the new
    /// password opens all the old one did. Answers whether the sync pass that follows went through.
    @discardableResult
    func create(_ kind: VaultPasswordCrypto.Kind, secret: String, fresh: Bool = false) async throws -> Bool {
        let normalized = VaultPasswordCrypto.normalize(kind, secret)
        if kind == .password, normalized.utf16.count < VaultPasswordCrypto.minPasswordLength { throw Failure.tooShort }
        if kind == .generated, normalized.utf16.count != VaultPasswordCrypto.generatedLength { throw Failure.incomplete }
        let record = try await d.routes.record()
        let mine = try await own()
        let kept = try await held(record)
        if record != nil, kept == nil { throw Failure.typeCurrentFirst }
        let vaultKey = (fresh ? nil : kept) ?? d.newVaultKey()
        let publicKey = VaultPasswordCrypto.publicKey(of: vaultKey)
        let salt = d.salt().base64EncodedString()
        let kdf = d.kdf
        let derived = try await VaultPasswordCrypto.deriveKeyInBackground(kind, secret, salt: Data(base64Encoded: salt) ?? Data(), kdf: kdf)
        let sealed = try VaultPasswordCrypto.seal(
            derived, privateKey: vaultKey,
            at: .init(userId: d.userId, kind: kind, kdf: kdf, salt: salt, publicKey: publicKey)
        )
        let listed = try await d.devices()
        guard try listedSelf(listed, mine)?.state == .enrolled else { throw Failure.notInVault }
        let others = listed.filter {
            $0.id != mine.deviceId && $0.state == .enrolled && $0.computer != true && d.isTrusted($0)
        }
        let endorsements = ([(mine.deviceId, mine.publicKey)] + others.map { ($0.id, $0.publicKey) }).map { id, key in
            VaultPasswordRecord.Endorsement(
                deviceId: id,
                mac: VaultPasswordCrypto.endorsement(vaultKey, userId: d.userId, deviceId: id, devicePublicKey: key)
            )
        }
        var taken: VaultPasswordOldWraps?
        if fresh, let record, let kept {
            taken = try await oldWraps(record, kept, to: vaultKey.publicKey.rawRepresentation, mine)
        }
        let stored = try await save(.init(
            kind: kind, kdf: kdf, salt: salt, publicKey: publicKey, sealed: sealed,
            previous: record?.id, endorsements: endorsements, taken: taken
        ))
        guard stored.publicKey == publicKey else { throw Failure.mismatch }
        try d.saveKey(Kept(publicKey: publicKey, privateKey: vaultKey.rawRepresentation))
        return try await syncAfter(stored, vaultKey, mine)
    }

    /// Types the password on this iPhone. Waiting for approval, it joins the Vault with no other device;
    /// already in it, it trusts the Vault key from now on and wraps for it. Answers whether the sync pass
    /// that follows went through.
    @discardableResult
    func unlock(_ secret: String) async throws -> Bool {
        guard let record = try await d.routes.record() else { throw Failure.noPassword }
        let at = record.binding(userId: d.userId)
        guard let salt = Data(base64Encoded: record.salt) else { throw Failure.wrongPassword }
        let derived = try await VaultPasswordCrypto.deriveKeyInBackground(record.kind, secret, salt: salt, kdf: record.kdf)
        guard let vaultKey = VaultPasswordCrypto.open(derived, sealed: record.sealed, at: at) else { throw Failure.wrongPassword }
        guard VaultPasswordCrypto.publicKey(of: vaultKey) == record.publicKey else { throw Failure.mismatch }
        let mine = try await own()
        guard let me = try listedSelf(try await d.devices(), mine) else { throw Failure.notInVault }
        let endorsement = VaultPasswordCrypto.endorsement(vaultKey, userId: d.userId, deviceId: me.id, devicePublicKey: mine.publicKey)
        if me.state == .pending {
            let challenge = try await d.routes.challenge(me.id)
            let answer = try VaultProof.answer(
                vaultKey, ephemeral: challenge.ephemeral, nonce: challenge.nonce,
                userId: d.userId, challengeId: challenge.challengeId, deviceId: me.id
            )
            try await d.routes.enroll(challengeId: challenge.challengeId, answer: answer, endorsement: endorsement)
        } else {
            try await d.routes.endorse(publicKey: record.publicKey, deviceId: me.id, mac: endorsement)
        }
        try d.saveKey(Kept(publicKey: record.publicKey, privateKey: vaultKey.rawRepresentation))
        return try await syncAfter(record, vaultKey, mine)
    }

    /// One sync pass, when this iPhone keeps the record's Vault key. A pass the lists show
    /// has nothing to do (no device the Vault key endorses waits to be trusted, no item or entry to take in
    /// or wrap) reads no key and asks for no Face ID.
    func sync() async throws {
        guard let record = try await d.routes.record(), d.keptPublicKey() == record.publicKey,
              let ownId = d.ownId() else { return }
        let listed = try await d.devices()
        guard listed.contains(where: { $0.id == ownId }) else {
            // Removed from the Vault: the Vault key is of no use here any more.
            d.forgetKey()
            return
        }
        let waiting = record.endorsements.contains { endorsement in
            listed.contains {
                $0.id == endorsement.deviceId && $0.id != ownId && $0.state == .enrolled && $0.computer != true && !d.isTrusted($0)
            }
        }
        if !waiting, try await !d.pending(ownId, try await d.routes.wraps()) { return }
        guard let key = try await held(record) else { return }
        try await syncNow(record, key, try await own())
    }
}
