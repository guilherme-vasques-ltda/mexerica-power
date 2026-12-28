import CryptoKit
import Foundation
import Testing
@testable import nuphos_ios

/// MEP-1017: the Vault password by the server's contract (`client-contract.json`) and Desktop's tests. The
/// server, the Keychain and the device list are stand-ins in memory; Argon2id runs at the contract's floor
/// except for the vectors, which use the contract's own settings.
@MainActor enum VaultPasswordTests {
    private nonisolated static let contractURL = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        .appending(path: "../../backend/src/mexerica/vault-password/client-contract.json")
    private nonisolated static let user = "64b5f1c2e4b0a1d2c3e4f5a6"
    private nonisolated static let floor = VaultPasswordCrypto.Kdf(memoryKiB: 19_456, iterations: 2, parallelism: 1)
    private nonisolated static let secret = "café na varanda às sete horas"

    private static func contract() throws -> [String: Any] {
        try #require(try JSONSerialization.jsonObject(with: Data(contentsOf: contractURL)) as? [String: Any])
    }

    private static func bytes(_ value: Any?) throws -> Data {
        let text = try #require(value as? String)
        return try #require(Data(base64Encoded: text))
    }

    private static func json(_ value: Any) throws -> Data { try JSONSerialization.data(withJSONObject: value) }

    // MARK: Contract

    @Test static func limitsAndDefaultsAreTheServers() throws {
        let kdf = try #require(try contract()["kdf"] as? [String: Any])
        let limits = try #require(kdf["limits"] as? [String: Int])
        let mine = VaultPasswordCrypto.limits
        #expect([mine.minMemoryKiB, mine.maxMemoryKiB, mine.minIterations, mine.maxIterations, mine.maxParallelism]
            == [limits["minMemoryKiB"], limits["maxMemoryKiB"], limits["minIterations"], limits["maxIterations"], limits["maxParallelism"]])
        let fallback = try JSONDecoder().decode(VaultPasswordCrypto.Kdf.self, from: json(try #require(kdf["default"])))
        #expect(fallback == VaultPasswordCrypto.defaultKdf)
        #expect((try contract()["capability"] as? [String: Int])?["vaultPassword"] == 1)
        #expect((try contract()["password"] as? [String: Any])?["minLength"] as? Int == VaultPasswordCrypto.minPasswordLength)
    }

    @Test(arguments: ["password", "generated"])
    static func derivesSealsAndOpensAsTheContractSays(_ name: String) throws {
        let vectors = try #require(try contract()["vectors"] as? [String: Any])
        let one = try #require(vectors[name] as? [String: String])
        let kind = try #require(VaultPasswordCrypto.Kind(rawValue: one["kind"] ?? ""))
        let kdf = try JSONDecoder().decode(VaultPasswordCrypto.Kdf.self, from: json(try #require(vectors["kdf"])))
        let salt = try #require(vectors["salt"] as? String)
        let publicKey = try #require(vectors["vaultPublicKey"] as? String)
        let vault = try Curve25519.KeyAgreement.PrivateKey(
            rawRepresentation: try bytes(vectors["vaultPrivateKey"])
        )
        #expect(VaultPasswordCrypto.publicKey(of: vault) == publicKey)
        #expect(VaultPasswordCrypto.normalize(kind, one["secret"] ?? "") == one["normalized"])

        let derived = try VaultPasswordCrypto.deriveKey(kind, one["secret"] ?? "", salt: try #require(Data(base64Encoded: salt)), kdf: kdf)
        #expect(derived.base64EncodedString() == one["derivedKey"])
        let at = VaultPasswordCrypto.Binding(userId: try #require(vectors["userId"] as? String), kind: kind, kdf: kdf, salt: salt, publicKey: publicKey)
        #expect(VaultPasswordCrypto.aad(at).base64EncodedString() == one["aad"])
        let nonce = try bytes(vectors["nonce"])
        #expect(try VaultPasswordCrypto.seal(derived, privateKey: vault, at: at, nonce: nonce) == one["sealed"])
        #expect(VaultPasswordCrypto.open(derived, sealed: one["sealed"] ?? "", at: at)?.rawRepresentation == vault.rawRepresentation)
    }

    @Test static func aSealMovedToOtherSettingsOrAnotherKeyOpensNothing() throws {
        let vault = Curve25519.KeyAgreement.PrivateKey()
        let salt = Data(repeating: 3, count: 16)
        let at = VaultPasswordCrypto.Binding(userId: user, kind: .password, kdf: floor, salt: salt.base64EncodedString(), publicKey: VaultPasswordCrypto.publicKey(of: vault))
        let derived = try VaultPasswordCrypto.deriveKey(.password, secret, salt: salt, kdf: floor)
        let sealed = try VaultPasswordCrypto.seal(derived, privateKey: vault, at: at)
        #expect(VaultPasswordCrypto.open(derived, sealed: sealed, at: at) != nil)
        let wrong = try VaultPasswordCrypto.deriveKey(.password, "another long password here", salt: salt, kdf: floor)
        #expect(VaultPasswordCrypto.open(wrong, sealed: sealed, at: at) == nil)
        var moved = floor
        moved.iterations = 3
        #expect(VaultPasswordCrypto.open(derived, sealed: sealed, at: .init(userId: user, kind: .password, kdf: moved, salt: at.salt, publicKey: at.publicKey)) == nil)
        let other = VaultPasswordCrypto.publicKey(of: Curve25519.KeyAgreement.PrivateKey())
        #expect(VaultPasswordCrypto.open(derived, sealed: sealed, at: .init(userId: user, kind: .password, kdf: floor, salt: at.salt, publicKey: other)) == nil)
        #expect(VaultPasswordCrypto.open(derived, sealed: sealed, at: .init(userId: "someone-else", kind: .password, kdf: floor, salt: at.salt, publicKey: at.publicKey)) == nil)
    }

    @Test static func settingsPastTheLimitsAreNeverDerivedWith() {
        let salt = Data(repeating: 3, count: 16)
        for kdf in [
            VaultPasswordCrypto.Kdf(memoryKiB: 262_145, iterations: 3, parallelism: 1),
            VaultPasswordCrypto.Kdf(memoryKiB: 19_455, iterations: 3, parallelism: 1),
            VaultPasswordCrypto.Kdf(memoryKiB: 65_536, iterations: 11, parallelism: 1),
            VaultPasswordCrypto.Kdf(memoryKiB: 65_536, iterations: 1, parallelism: 1),
            VaultPasswordCrypto.Kdf(memoryKiB: 65_536, iterations: 3, parallelism: 5),
            VaultPasswordCrypto.Kdf(memoryKiB: 65_536, iterations: 3, parallelism: 0),
            VaultPasswordCrypto.Kdf(name: "scrypt", memoryKiB: 65_536, iterations: 3, parallelism: 1),
        ] {
            #expect(throws: VaultPasswordCrypto.OutOfRange.self) { try VaultPasswordCrypto.deriveKey(.password, secret, salt: salt, kdf: kdf) }
        }
    }

    @Test static func anEndorsementIsTheContractsAndAnotherKeyNeverMatchesIt() throws {
        let vectors = try #require(try contract()["vectors"] as? [String: Any])
        let one = try #require(vectors["endorsement"] as? [String: String])
        let vault = try Curve25519.KeyAgreement.PrivateKey(
            rawRepresentation: try bytes(vectors["vaultPrivateKey"])
        )
        let userId = try #require(vectors["userId"] as? String)
        let deviceId = one["deviceId"] ?? "", devicePublicKey = one["devicePublicKey"] ?? ""
        #expect(VaultPasswordCrypto.endorsement(vault, userId: userId, deviceId: deviceId, devicePublicKey: devicePublicKey) == one["mac"])
        #expect(VaultPasswordCrypto.endorsementMatches(vault, mac: one["mac"] ?? "", userId: userId, deviceId: deviceId, devicePublicKey: devicePublicKey))
        let other = VaultPasswordCrypto.publicKey(of: Curve25519.KeyAgreement.PrivateKey())
        #expect(!VaultPasswordCrypto.endorsementMatches(vault, mac: one["mac"] ?? "", userId: userId, deviceId: deviceId, devicePublicKey: other))
        #expect(!VaultPasswordCrypto.endorsementMatches(Curve25519.KeyAgreement.PrivateKey(), mac: one["mac"] ?? "", userId: userId, deviceId: deviceId, devicePublicKey: devicePublicKey))
    }

    @Test static func theServersAnswersParse() throws {
        let examples = try #require(try contract()["examples"] as? [String: Any])
        struct Reply: Decodable { let password: VaultPasswordRecord? }
        struct Wraps: Decodable { let wraps: [VaultPasswordWrap] }
        let example = try #require(examples["password"])
        let record = try #require(try JSONDecoder().decode(Reply.self, from: json(example)).password)
        #expect(record.kind == .password && record.kdf == VaultPasswordCrypto.defaultKdf && record.endorsements.count == 1)
        #expect(try JSONDecoder().decode(Reply.self, from: json(try #require(examples["passwordNone"]))).password == nil)
        let wraps = try JSONDecoder().decode(Wraps.self, from: json(try #require(examples["wraps"]))).wraps
        #expect(wraps.map(\.stale) == [false, true])
        #expect(try JSONDecoder().decode(VaultApprovalAPI.Challenge.self, from: json(try #require(examples["challenge"]))).challengeId.isEmpty == false)
        let errors = try #require(try contract()["errors"] as? [String])
        #expect(errors.contains(VaultPasswordAPI.holderRequired))
    }

    @Test static func aWriteSendsPreviousAsNullAndAWrapWithoutStale() throws {
        let write = VaultPasswordWrite(kind: .password, kdf: floor, salt: "s", publicKey: "p", sealed: "x", previous: nil, endorsements: [])
        let body = try #require(try JSONSerialization.jsonObject(with: JSONEncoder().encode(write)) as? [String: Any])
        #expect(body.keys.contains("previous") && body["previous"] is NSNull)
        let wrap = VaultPasswordWrap(target: "item", ref: "A", revision: "1", wrapped: "w", stale: true)
        let sent = try #require(try JSONSerialization.jsonObject(with: JSONEncoder().encode(wrap)) as? [String: Any])
        #expect(Set(sent.keys) == ["target", "ref", "revision", "wrapped"])
    }

    @Test static func aGeneratedKeyIs24CharactersOfTheAlphabetInGroupsOfFour() throws {
        let generated = try #require(try contract()["generated"] as? [String: Any])
        let alphabet = Set(try #require(generated["alphabet"] as? String))
        let key = VaultPasswordCrypto.newRecoveryKey()
        let groups = key.split(separator: "-")
        #expect(groups.count == 6 && groups.allSatisfy { $0.count == 4 })
        #expect(key.filter { $0 != "-" }.allSatisfy(alphabet.contains))
        #expect(VaultPasswordCrypto.normalize(.generated, key.lowercased()).count == 24)
    }

    // MARK: Strength (Desktop's strength.test.ts)

    @Test static func strengthMatchesDesktop() {
        #expect(VaultPasswordStrength.score("Ab1!Ab1!Ab1") == 0)
        #expect(!VaultPasswordStrength.strongEnough("Ab1!Ab1!Ab1"))
        #expect(VaultPasswordStrength.strongEnough("café na varanda às sete"))
        #expect(VaultPasswordStrength.score("Café na varanda às 7 horas!") == 4)
        #expect(!VaultPasswordStrength.strongEnough("aaaaaaaaaaaaaaaaaaaa"))
        #expect(!VaultPasswordStrength.strongEnough("minhasenha1234567"))
    }

    // MARK: A server, a Keychain and a device list in memory

    struct Device {
        let id: String
        var state = VaultAPI.Device.State.enrolled
        var computer = false
        let key = Curve25519.KeyAgreement.PrivateKey()
        var publicKey: String { VaultPasswordCrypto.publicKey(of: key) }
    }

    final class World: VaultPasswordRoutes, @unchecked Sendable {
        var available = true
        var record: VaultPasswordRecord?
        var listed: [VaultAPI.Device] = []
        var calls: [String] = []
        var written: VaultPasswordWrite?
        var endorsed: (publicKey: String, deviceId: String, mac: String)?
        var enrolled: (challengeId: String, answer: String, endorsement: String)?
        var kept: VaultPasswordService.Kept?
        var trusted: Set<String> = []
        var stored: ((VaultPasswordRecord) -> VaultPasswordRecord)?
        var knownWraps: [VaultPasswordWrap] = []
        var pending = true
        var takesWraps = true
        /// What this iPhone does not read, asked on a server that takes no wraps with a new key.
        var unread: Set<String> = []
        /// What the server answers a write with, instead of saving it.
        var refuse: (any Error)?
        /// What is lost on the way back of a write the server saved.
        var lost: (any Error)?
        /// `GET /password` after a write.
        var recordAfter: ((VaultPasswordRecord?) throws -> VaultPasswordRecord?)?
        /// What the next passes throw, in order.
        var refusals: [any Error] = []
        let me: Device

        init(me: Device, others: [Device] = [], record: VaultPasswordRecord? = nil, listedKeys: [String: String] = [:]) {
            self.me = me
            self.record = record
            listed = ([me] + others).map {
                VaultAPI.Device(id: $0.id, name: $0.id, publicKey: listedKeys[$0.id] ?? $0.publicKey, state: $0.state, computer: $0.computer)
            }
        }

        func available() async -> Bool { calls.append("available"); return available }
        func takesWraps() async -> Bool { takesWraps }
        func record() async throws -> VaultPasswordRecord? {
            if calls.contains("put"), let recordAfter { return try recordAfter(record) }
            return record
        }
        func put(_ write: VaultPasswordWrite) async throws -> VaultPasswordRecord {
            calls.append("put")
            if let refuse { throw refuse }
            written = write
            let saved = VaultPasswordRecord(
                id: "record-2", kind: write.kind, kdf: write.kdf, salt: write.salt, publicKey: write.publicKey,
                sealed: write.sealed, endorsements: write.endorsements
            )
            if let lost { record = saved; throw lost }
            return stored?(saved) ?? saved
        }
        func endorse(publicKey: String, deviceId: String, mac: String) async throws {
            calls.append("endorse")
            endorsed = (publicKey, deviceId, mac)
        }
        func challenge(_ deviceId: String) async throws -> VaultApprovalAPI.Challenge {
            calls.append("challenge")
            return .init(challengeId: "c-1", ephemeral: VaultPasswordCrypto.publicKey(of: Curve25519.KeyAgreement.PrivateKey()),
                         nonce: Data(repeating: 5, count: 32).base64EncodedString())
        }
        func enroll(challengeId: String, answer: String, endorsement: String) async throws {
            calls.append("enroll")
            enrolled = (challengeId, answer, endorsement)
        }
        func wraps() async throws -> [VaultPasswordWrap] {
            if !refusals.isEmpty { throw refusals.removeFirst() }
            return knownWraps
        }
        func putWraps(publicKey: String, wraps: [VaultPasswordWrap]) async throws { calls.append("putWraps") }

        func service() -> VaultPasswordService {
            VaultPasswordService(.init(
                routes: self, userId: VaultPasswordTests.user,
                devices: { self.listed },
                own: { (self.me.id, self.me.key) },
                ownId: { self.me.id },
                keptPublicKey: { self.kept?.publicKey },
                loadKey: { self.kept },
                saveKey: { self.calls.append("saveKey"); self.kept = $0 },
                forgetKey: { self.calls.append("forgetKey"); self.kept = nil },
                isTrusted: { self.trusted.contains("\($0.id)\t\(VaultTrust.print(of: $0.publicKey))") },
                trust: { print, id in self.calls.append("trust:\(id)"); self.trusted.insert("\(id)\t\(print)") },
                sync: { _, vault, _, putWraps in
                    self.calls.append("sync:\(VaultPasswordCrypto.publicKey(of: vault))")
                    try await putWraps([])
                    return .init(healed: 0, wrapped: 0)
                },
                pending: { _, _ in self.pending },
                someUnread: { _, wraps in wraps.contains { self.unread.contains($0.ref) } },
                kdf: VaultPasswordTests.floor
            ))
        }

        func confirm(_ device: Device) { trusted.insert("\(device.id)\t\(VaultTrust.print(of: device.publicKey))") }
    }

    private static func record(_ secret: String = VaultPasswordTests.secret, vault: Curve25519.KeyAgreement.PrivateKey = .init()) throws -> VaultPasswordRecord {
        let salt = Data((0..<16).map { _ in UInt8.random(in: 0 ... 255) }).base64EncodedString()
        let publicKey = VaultPasswordCrypto.publicKey(of: vault)
        let derived = try VaultPasswordCrypto.deriveKey(.password, secret, salt: try #require(Data(base64Encoded: salt)), kdf: floor)
        return VaultPasswordRecord(
            id: "record-1", kind: .password, kdf: floor, salt: salt, publicKey: publicKey,
            sealed: try VaultPasswordCrypto.seal(derived, privateKey: vault, at: .init(userId: user, kind: .password, kdf: floor, salt: salt, publicKey: publicKey)),
            endorsements: []
        )
    }

    private static func opens(_ record: VaultPasswordRecord, with secret: String) throws -> Curve25519.KeyAgreement.PrivateKey? {
        let derived = try VaultPasswordCrypto.deriveKey(record.kind, secret, salt: try #require(Data(base64Encoded: record.salt)), kdf: record.kdf)
        return VaultPasswordCrypto.open(derived, sealed: record.sealed, at: record.binding(userId: user))
    }

    // MARK: Service

    @Test static func withoutTheCapabilityNothingElseIsAsked() async throws {
        let world = World(me: Device(id: "phone"), record: try record())
        world.available = false
        #expect(try await world.service().status() == .init())
        #expect(world.calls == ["available"])
    }

    @Test static func aDeviceInTheVaultCreatesThePasswordAndEndorsesWhatItTrusts() async throws {
        let trusted = Device(id: "tablet"), unknown = Device(id: "laptop"), computer = Device(id: "bot", computer: true)
        let waiting = Device(id: "new", state: .pending)
        let world = World(me: Device(id: "phone"), others: [trusted, unknown, computer, waiting])
        world.confirm(trusted)
        world.confirm(computer)
        world.confirm(waiting)
        try await world.service().create(.password, secret: secret)

        let write = try #require(world.written)
        #expect(write.previous == nil)
        #expect(write.endorsements.map(\.deviceId) == ["phone", "tablet"])
        let saved = VaultPasswordRecord(id: "r", kind: write.kind, kdf: write.kdf, salt: write.salt, publicKey: write.publicKey, sealed: write.sealed, endorsements: [])
        let vault = try #require(try opens(saved, with: secret))
        #expect(try opens(saved, with: "not the vault password at all") == nil)
        #expect(VaultPasswordCrypto.endorsementMatches(vault, mac: write.endorsements[0].mac, userId: user, deviceId: "phone", devicePublicKey: world.me.publicKey))
        #expect(VaultPasswordCrypto.endorsementMatches(vault, mac: write.endorsements[1].mac, userId: user, deviceId: "tablet", devicePublicKey: trusted.publicKey))
        #expect(world.kept == .init(publicKey: write.publicKey, privateKey: vault.rawRepresentation))
        #expect(world.calls.suffix(3) == ["saveKey", "sync:\(write.publicKey)", "putWraps"])
        #expect(try await world.service().status() == .init(available: true, set: false, kind: nil, unlockedHere: false))
    }

    @Test static func aShortOrWeakSecretIsRefusedBeforeAnything() async throws {
        let world = World(me: Device(id: "phone"))
        await #expect(throws: VaultPasswordService.Failure.tooShort) { try await world.service().create(.password, secret: "short one") }
        await #expect(throws: VaultPasswordService.Failure.incomplete) { try await world.service().create(.generated, secret: "ABCD-EFGH") }
        #expect(world.calls.isEmpty)
    }

    @Test static func aWaitingIPhoneJoinsWithThePasswordAlone() async throws {
        let vault = Curve25519.KeyAgreement.PrivateKey()
        let world = World(me: Device(id: "phone", state: .pending), record: try record(vault: vault))
        try await world.service().unlock(secret)

        let enrolled = try #require(world.enrolled)
        #expect(enrolled.challengeId == "c-1")
        #expect(VaultPasswordCrypto.endorsementMatches(vault, mac: enrolled.endorsement, userId: user, deviceId: "phone", devicePublicKey: world.me.publicKey))
        #expect(world.kept?.privateKey == vault.rawRepresentation)
        #expect(world.endorsed == nil)
        // Still waiting in this list, so nothing is wrapped yet; the next sync does it.
        #expect(world.calls == ["challenge", "enroll", "saveKey"])
    }

    @Test static func aWrongPasswordAsksNothingOfTheServer() async throws {
        let world = World(me: Device(id: "phone", state: .pending), record: try record())
        await #expect(throws: VaultPasswordService.Failure.wrongPassword) { try await world.service().unlock("this is not the password") }
        #expect(world.calls.isEmpty && world.kept == nil)
    }

    @Test static func aDeviceInTheVaultTypesItOnceAndEndorsesItself() async throws {
        let vault = Curve25519.KeyAgreement.PrivateKey()
        let record = try record(vault: vault)
        let world = World(me: Device(id: "phone"), record: record)
        try await world.service().unlock(secret)
        let endorsed = try #require(world.endorsed)
        #expect(endorsed.publicKey == record.publicKey && endorsed.deviceId == "phone")
        #expect(VaultPasswordCrypto.endorsementMatches(vault, mac: endorsed.mac, userId: user, deviceId: "phone", devicePublicKey: world.me.publicKey))
        #expect(!world.calls.contains("enroll"))
        #expect(world.calls == ["endorse", "saveKey", "sync:\(record.publicKey)", "putWraps"])
        #expect(try await world.service().status().unlockedHere)
    }

    @Test static func aFailedPassLeavesTheCreateAndTheUnlockDoneAndTheNextSyncDue() async throws {
        let busy = NuphosAPI.Failure.http(409, message: nil, serverCode: "vault_busy"), dropped = URLError(.networkConnectionLost)
        // Once: the second try goes through, with no other read of the kept key.
        let once = World(me: Device(id: "phone"), record: try record())
        once.refusals = [busy]
        #expect(try await once.service().unlock(secret))
        #expect(once.calls.suffix(2) == ["sync:\(once.record!.publicKey)", "putWraps"])

        let joining = World(me: Device(id: "phone"), record: try record())
        joining.refusals = [dropped, busy]
        let model = VaultPasswordModel()
        model.attach(joining.service())
        #expect(await model.unlock(secret))
        #expect(model.failure == nil && model.status.unlockedHere && joining.kept != nil)
        #expect(!joining.calls.contains("putWraps"))
        await model.syncOnOpen()
        #expect(joining.calls.contains("putWraps"))

        let creating = World(me: Device(id: "phone"))
        creating.refusals = [URLError(.timedOut), busy]
        #expect(try await !creating.service().create(.password, secret: secret))
        #expect(creating.kept?.publicKey == creating.written?.publicKey && creating.refusals.count == 1)
    }

    @Test static func aKeyTheServerSwappedAfterTheUnlockStillStopsIt() async throws {
        let world = World(me: Device(id: "phone"), record: try record())
        var service = world.service().d, reads = 0
        let swapped = VaultAPI.Device(id: "phone", name: "phone", publicKey: VaultPasswordCrypto.publicKey(of: .init()), state: .enrolled, computer: false)
        service.devices = { reads += 1; return reads == 1 ? world.listed : [swapped] }
        await #expect(throws: VaultPasswordService.Failure.mismatch) { try await VaultPasswordService(service).unlock(secret) }
        #expect(!world.calls.contains("putWraps"))
    }

    @Test static func aPasswordTheServerSavedIsKeptWhenItsAnswerIsLost() async throws {
        let vault = Curve25519.KeyAgreement.PrivateKey(), before = try record(vault: vault)
        let kept = VaultPasswordService.Kept(publicKey: before.publicKey, privateKey: vault.rawRepresentation)
        func world(_ lost: any Error, _ after: ((VaultPasswordRecord?) throws -> VaultPasswordRecord?)? = nil) -> World {
            let world = World(me: Device(id: "phone"), record: before)
            (world.kept, world.lost, world.recordAfter) = (kept, lost, after)
            return world
        }
        // Also when the write went out twice and the second one found the first already saved.
        for lost in [URLError(.networkConnectionLost), NuphosAPI.Failure.http(409, message: nil, serverCode: "vault_password_changed")] as [any Error] {
            let saved = world(lost)
            try await saved.service().create(.password, secret: "a brand new phrase for the vault", fresh: true)
            #expect(saved.calls.filter { $0 == "put" }.count == 1)
            #expect(saved.kept?.publicKey == saved.written?.publicKey && saved.kept != kept)
            #expect(try await saved.service().status().unlockedHere)
        }
        let others: [(VaultPasswordRecord?) throws -> VaultPasswordRecord?] = [
            { _ in before }, { _ in nil }, { _ in throw URLError(.notConnectedToInternet) },
            { now in
                let now = try #require(now)
                return VaultPasswordRecord(
                    id: now.id, kind: now.kind, kdf: now.kdf, salt: now.salt, publicKey: now.publicKey,
                    sealed: before.sealed, endorsements: now.endorsements
                )
            },
        ]
        for after in others {
            let failed = world(URLError(.networkConnectionLost), after)
            let error = await #expect(throws: URLError.self) {
                try await failed.service().create(.password, secret: "a brand new phrase for the vault", fresh: true)
            }
            #expect(error?.code == .networkConnectionLost && failed.kept == kept)
        }
    }

    @Test static func thisIPhoneIsNeverEndorsedUnderAKeyTheServerSwapped() async throws {
        let me = Device(id: "phone")
        let swapped = VaultPasswordCrypto.publicKey(of: Curve25519.KeyAgreement.PrivateKey())
        let world = World(me: me, record: try record(), listedKeys: ["phone": swapped])
        await #expect(throws: VaultPasswordService.Failure.mismatch) { try await world.service().unlock(secret) }
        #expect(world.endorsed == nil && world.kept == nil)

        let creating = World(me: me, listedKeys: ["phone": swapped])
        await #expect(throws: VaultPasswordService.Failure.mismatch) { try await creating.service().create(.password, secret: secret) }
        #expect(creating.written == nil && creating.kept == nil)
    }

    @Test static func aListNamingADeviceTwiceIsRefusedWhole() async throws {
        let other = Device(id: "tablet")
        let world = World(me: Device(id: "phone"), others: [other])
        world.confirm(other)
        world.listed.append(VaultAPI.Device(id: "tablet", name: "tablet", publicKey: VaultPasswordCrypto.publicKey(of: .init()), state: .enrolled, computer: false))
        await #expect(throws: VaultPasswordService.Failure.mismatch) { try await world.service().create(.password, secret: secret) }
        #expect(world.written == nil && world.kept == nil)
    }

    @Test static func aRecordStoredUnderAnotherKeyIsNotKept() async throws {
        let world = World(me: Device(id: "phone"))
        let other = VaultPasswordCrypto.publicKey(of: Curve25519.KeyAgreement.PrivateKey())
        world.stored = { saved in
            VaultPasswordRecord(id: saved.id, kind: saved.kind, kdf: saved.kdf, salt: saved.salt, publicKey: other, sealed: saved.sealed, endorsements: saved.endorsements)
        }
        await #expect(throws: VaultPasswordService.Failure.mismatch) { try await world.service().create(.password, secret: secret) }
        #expect(world.kept == nil && !world.calls.contains { $0.hasPrefix("sync") || $0 == "putWraps" })
    }

    @Test static func aKeptKeyWhosePrivateHalfDoesNotYieldTheRecordKeyIsNotUsed() async throws {
        let record = try record()
        let world = World(me: Device(id: "phone"), record: record)
        world.kept = .init(publicKey: record.publicKey, privateKey: Curve25519.KeyAgreement.PrivateKey().rawRepresentation)
        try await world.service().sync()
        #expect(!world.calls.contains { $0.hasPrefix("sync") || $0 == "putWraps" })
        #expect(world.calls.contains("forgetKey") && world.kept == nil)

        world.kept = .init(publicKey: record.publicKey, privateKey: Curve25519.KeyAgreement.PrivateKey().rawRepresentation)
        await #expect(throws: VaultPasswordService.Failure.typeCurrentFirst) { try await world.service().create(.password, secret: secret, fresh: true) }
        #expect(world.written == nil)
    }

    @Test static func anIPhoneRemovedFromTheVaultForgetsTheVaultKey() async throws {
        let vault = Curve25519.KeyAgreement.PrivateKey()
        let record = try record(vault: vault)
        let world = World(me: Device(id: "phone"), others: [Device(id: "tablet")], record: record)
        world.kept = .init(publicKey: record.publicKey, privateKey: vault.rawRepresentation)
        world.listed.removeAll { $0.id == "phone" }
        try await world.service().sync()
        #expect(world.kept == nil && world.calls == ["forgetKey"])
    }

    @Test static func aSyncWithNothingToDoReadsNoKey() async throws {
        let vault = Curve25519.KeyAgreement.PrivateKey()
        let record = try record(vault: vault)
        let world = World(me: Device(id: "phone"), record: record)
        world.kept = .init(publicKey: record.publicKey, privateKey: vault.rawRepresentation)
        world.pending = false
        try await world.service().sync()
        #expect(world.calls.isEmpty)
        world.pending = true
        try await world.service().sync()
        #expect(world.calls == ["sync:\(record.publicKey)", "putWraps"])
    }

    @Test static func aFreshVaultKeyReplacesTheOld() async throws {
        let old = Curve25519.KeyAgreement.PrivateKey()
        let record = try record(vault: old)
        let world = World(me: Device(id: "phone"), record: record)
        world.kept = .init(publicKey: record.publicKey, privateKey: old.rawRepresentation)

        try await world.service().create(.password, secret: "a brand new phrase for the vault", fresh: false)
        #expect(world.written?.publicKey == record.publicKey)

        world.record = record
        world.kept = .init(publicKey: record.publicKey, privateKey: old.rawRepresentation)
        try await world.service().create(.password, secret: "a brand new phrase for the vault", fresh: true)
        let write = try #require(world.written)
        #expect(write.previous == "record-1")
        #expect(write.publicKey != record.publicKey)
        let saved = VaultPasswordRecord(id: "r", kind: write.kind, kdf: write.kdf, salt: write.salt, publicKey: write.publicKey, sealed: write.sealed, endorsements: [])
        let fresh = try #require(try opens(saved, with: "a brand new phrase for the vault"))
        #expect(fresh.rawRepresentation != old.rawRepresentation)
        #expect(!VaultPasswordCrypto.endorsementMatches(old, mac: write.endorsements[0].mac, userId: user, deviceId: "phone", devicePublicKey: world.me.publicKey))
        #expect(world.kept?.publicKey == write.publicKey && world.calls.last == "putWraps" && world.calls.contains("sync:\(write.publicKey)"))
    }

    /// The old key's wraps: an item, a stale one, an entry, and one no key opens.
    private static func wrapped(_ old: Curve25519.KeyAgreement.PrivateKey) throws -> (item: Data, entry: Data, listed: [VaultPasswordWrap]) {
        let item = Data(repeating: 7, count: 32), entry = Data(repeating: 9, count: 32), to = old.publicKey.rawRepresentation
        return (item, entry, [
            .init(target: "item", ref: "ONE", revision: "r-1", wrapped: try VaultFormat.wrap(item, name: "ONE", to: to), stale: false),
            .init(target: "item", ref: "OLDER", revision: "r-0", wrapped: try VaultFormat.wrap(item, name: "OLDER", to: to), stale: true),
            .init(target: "entry", ref: "e-1", revision: "3", wrapped: try EntrySeal.wrapKey(entry, bound: .init(userId: user, id: "e-1"), to: to), stale: false),
            .init(target: "item", ref: "DAMAGED", revision: "r-1", wrapped: Data(repeating: 1, count: 80).base64EncodedString(), stale: false),
        ])
    }

    @Test static func aFreshVaultKeyTakesEveryWrapTheOldOneOpens() async throws {
        let old = Curve25519.KeyAgreement.PrivateKey()
        let (item, entry, listed) = try wrapped(old)
        let world = World(me: Device(id: "phone"), record: try record(vault: old))
        world.kept = .init(publicKey: VaultPasswordCrypto.publicKey(of: old), privateKey: old.rawRepresentation)
        world.knownWraps = listed
        world.unread = ["ONE", "OLDER", "e-1", "DAMAGED"]
        try await world.service().create(.password, secret: "a brand new phrase for the vault", fresh: true)

        let taken = try #require(world.written?.taken)
        let now = try Curve25519.KeyAgreement.PrivateKey(rawRepresentation: try #require(world.kept).privateKey)
        #expect(taken.wraps.map { "\($0.target):\($0.ref)@\($0.revision)" } == ["item:ONE@r-1", "item:OLDER@r-0", "entry:e-1@3"])
        #expect(try VaultFormat.unwrap(taken.wraps[0].wrapped, name: "ONE", with: now) == item)
        #expect(try VaultFormat.unwrap(taken.wraps[1].wrapped, name: "OLDER", with: now) == item)
        #expect(try EntrySeal.unwrapKey(taken.wraps[2].wrapped, bound: .init(userId: user, id: "e-1"), with: now) == entry)
        #expect((try? VaultFormat.unwrap(taken.wraps[0].wrapped, name: "ONE", with: old)) == nil)
        #expect(taken.unopened == [.init(target: "item", ref: "DAMAGED", revision: "r-1")])

        // The same key under another password sends none: the server keeps them.
        let same = World(me: Device(id: "phone"), record: try record(vault: old))
        same.kept = .init(publicKey: VaultPasswordCrypto.publicKey(of: old), privateKey: old.rawRepresentation)
        same.knownWraps = listed
        try await same.service().create(.password, secret: "a brand new phrase for the vault", fresh: false)
        #expect(same.written != nil && same.written?.taken == nil)
    }

    @Test static func onAnOlderServerNoFreshKeyIsMadeWhileTheOldOneOpensWhatThisIPhoneDoesNot() async throws {
        let old = Curve25519.KeyAgreement.PrivateKey()
        let record = try record(vault: old)
        func world(unread: Set<String>) throws -> World {
            let world = World(me: Device(id: "phone"), record: record)
            world.kept = .init(publicKey: record.publicKey, privateKey: old.rawRepresentation)
            world.knownWraps = try wrapped(old).listed
            world.takesWraps = false
            world.unread = unread
            return world
        }
        let waiting = try world(unread: ["ONE"])
        await #expect(throws: VaultPasswordService.Failure.itemsLeft) {
            try await waiting.service().create(.password, secret: "a brand new phrase for the vault", fresh: true)
        }
        // A pass went first, under the old key, and nothing changed.
        #expect(waiting.calls == ["sync:\(record.publicKey)", "putWraps"])
        #expect(waiting.kept?.publicKey == record.publicKey)

        // A stale one and one no key opens never hold it back, and the server gets no field it refuses.
        let ready = try world(unread: ["OLDER", "DAMAGED"])
        try await ready.service().create(.password, secret: "a brand new phrase for the vault", fresh: true)
        #expect(ready.written != nil && ready.written?.taken == nil)
    }

    @Test static func aRefusedChangeLeavesTheKeyAndTheOldPasswordWorking() async throws {
        let old = Curve25519.KeyAgreement.PrivateKey()
        let record = try record(vault: old)
        let world = World(me: Device(id: "phone"), record: record)
        let kept = VaultPasswordService.Kept(publicKey: record.publicKey, privateKey: old.rawRepresentation)
        world.kept = kept
        world.refuse = NuphosAPI.Failure.http(422, message: "Not yet", serverCode: "vault_password_items_left")
        await #expect(throws: NuphosAPI.Failure.self) {
            try await world.service().create(.password, secret: "a brand new phrase for the vault", fresh: true)
        }
        #expect(world.kept == kept && !world.calls.contains("saveKey") && !world.calls.contains("forgetKey"))
        #expect(world.calls.filter { $0 == "put" }.count == 1)
        #expect(try await world.service().status().unlockedHere)
        try await world.service().unlock(secret)
        #expect(world.kept == kept)
    }

    @Test static func anItemOrEntryCountsAsReadOnlyWhenTheListsSaySo() async throws {
        struct Lost: Error {}
        let wraps = [VaultPasswordWrap(target: "item", ref: "ONE", revision: "r", wrapped: "w"),
                     VaultPasswordWrap(target: "entry", ref: "e-1", revision: "1", wrapped: "w")]
        func unread(_ readers: [String], entries: @escaping () throws -> [VaultPasswordSync.Entry]) async throws -> Bool {
            try await VaultPasswordSync(routes: .init(
                items: { [.init(name: "ONE", updatedAt: "r", deviceIds: readers)] }, item: { _ in throw Lost() },
                putItem: { _, _, _, _ in "" }, entries: { try entries() }, entry: { _ in throw Lost() }, putEntry: { _, _, _, _, _, _ in 0 }
            )).someUnread(ownId: "phone", wraps: wraps)
        }
        let entry = VaultPasswordSync.Entry(id: "e-1", revision: 1, summary: "", keys: [.init(deviceId: "phone", wrapped: "w")])
        #expect(try await !unread(["phone", "tablet"]) { [entry] })
        #expect(try await unread(["tablet"]) { [entry] })
        #expect(try await unread(["phone"]) { [] })
        #expect(try await unread(["phone"]) { throw Lost() })
    }

    @Test static func theOldWrapsAreSentOnlyWhenThereAreSome() throws {
        func sent(_ taken: VaultPasswordOldWraps?) throws -> [String: Any] {
            let write = VaultPasswordWrite(kind: .password, kdf: floor, salt: "s", publicKey: "p", sealed: "x", previous: nil, endorsements: [], taken: taken)
            return try #require(try JSONSerialization.jsonObject(with: JSONEncoder().encode(write)) as? [String: Any])
        }
        let bare = try sent(nil)
        #expect(bare["wraps"] == nil && bare["unopened"] == nil)
        let full = try sent(.init(wraps: [.init(target: "item", ref: "A", revision: "r", wrapped: "w", stale: true)],
                                  unopened: [.init(target: "item", ref: "B", revision: "r")]))
        #expect(full["wraps"] as? [[String: String]] == [["target": "item", "ref": "A", "revision": "r", "wrapped": "w"]])
        #expect(full["unopened"] as? [[String: String]] == [["target": "item", "ref": "B", "revision": "r"]])
    }

    @Test static func theServerSaysWhetherItTakesTheOldWraps() async {
        func api(_ caps: String) -> VaultPasswordAPI {
            VaultPasswordAPI(call: { _, _, _ in Data() }, capabilities: { Data(caps.utf8) }, userId: user, device: { ("phone", .init()) })
        }
        let newer = api(#"{"vaultPassword":1,"vaultPasswordWraps":1}"#), older = api(#"{"vaultPassword":1}"#)
        #expect(await newer.takesWraps())
        #expect(await newer.available())
        #expect(await !older.takesWraps())
        #expect(await older.available())
    }

    // MARK: Trust and sync

    @Test static func onlyDevicesTheVaultKeyEndorsesAreTrustedByTheListsKey() throws {
        let vault = Curve25519.KeyAgreement.PrivateKey()
        let tablet = Device(id: "tablet"), forged = Device(id: "forged"), bot = Device(id: "bot", computer: true), swapped = Device(id: "swapped")
        let me = Device(id: "phone")
        let mac = { (id: String, key: String) in VaultPasswordCrypto.endorsement(vault, userId: user, deviceId: id, devicePublicKey: key) }
        let record = VaultPasswordRecord(id: "r", kind: .password, kdf: floor, salt: "", publicKey: VaultPasswordCrypto.publicKey(of: vault), sealed: "", endorsements: [
            .init(deviceId: "tablet", mac: mac("tablet", tablet.publicKey)),
            .init(deviceId: "forged", mac: VaultPasswordCrypto.endorsement(.init(), userId: user, deviceId: "forged", devicePublicKey: forged.publicKey)),
            .init(deviceId: "bot", mac: mac("bot", bot.publicKey)),
            .init(deviceId: "phone", mac: mac("phone", me.publicKey)),
            .init(deviceId: "swapped", mac: mac("swapped", swapped.publicKey)),
        ])
        let listed = [me, tablet, forged, bot].map { VaultAPI.Device(id: $0.id, name: $0.id, publicKey: $0.publicKey, state: .enrolled, computer: $0.computer) }
            + [VaultAPI.Device(id: "swapped", name: "swapped", publicKey: VaultPasswordCrypto.publicKey(of: .init()), state: .enrolled, computer: false)]
        var trusted: [String] = []
        let added = VaultPasswordSync.trustEndorsed(record, vaultKey: vault, userId: user, ownId: "phone", listed: listed,
                                                    isTrusted: { _ in false }, trust: { _, id in trusted.append(id) })
        #expect(added == 1 && trusted == ["tablet"])
    }

    @Test static func syncTakesInAnItemOnlyTheVaultKeyReachesAndWrapsWhatThisIPhoneReads() async throws {
        let vault = Curve25519.KeyAgreement.PrivateKey(), me = Curve25519.KeyAgreement.PrivateKey()
        let itemKey = Data(repeating: 7, count: 32)
        let theirs = VaultAPI.Item(ciphertext: try VaultFormat.seal(Data("v".utf8), name: "A", with: itemKey), keys: [], updatedAt: "1")
        let mine = VaultAPI.Item(ciphertext: try VaultFormat.seal(Data("w".utf8), name: "B", with: itemKey),
                                 keys: [.init(deviceId: "phone", wrapped: try VaultFormat.wrap(itemKey, name: "B", to: me.publicKey.rawRepresentation))], updatedAt: "5")
        var put: [String: [VaultAPI.Key]] = [:]
        var wrote: [VaultPasswordWrap] = []
        let sync = VaultPasswordSync(routes: .init(
            items: { [.init(name: "A", updatedAt: "1", deviceIds: ["tablet"]), .init(name: "B", updatedAt: "5", deviceIds: ["phone"]),
                      .init(name: "C", updatedAt: "1", deviceIds: ["tablet"])] },
            item: { $0 == "A" ? theirs : mine },
            putItem: { name, _, keys, _ in put[name] = keys; return "2" },
            entries: { [] }, entry: { _ in throw CancellationError() },
            putEntry: { _, _, _, _, _, _ in 0 }
        ))
        let known = [VaultPasswordWrap(target: "item", ref: "A", revision: "1", wrapped: try VaultFormat.wrap(itemKey, name: "A", to: vault.publicKey.rawRepresentation), stale: false)]
        #expect(try await sync.pending(ownId: "phone", known: known))
        let result = try await sync.run(userId: user, own: .init(deviceId: "phone", privateKey: me), vault: vault, known: known) { wrote = $0 }
        #expect(result == .init(healed: 1, wrapped: 2))
        let added = try #require(put["A"]?.first { $0.deviceId == "phone" })
        #expect(try VaultFormat.unwrap(added.wrapped, name: "A", with: me) == itemKey)
        #expect(wrote.map { "\($0.ref)@\($0.revision)" } == ["A@2", "B@5"])
        #expect(try VaultFormat.unwrap(wrote[1].wrapped, name: "B", with: vault) == itemKey)

        let caughtUp = wrote.map { VaultPasswordWrap(target: $0.target, ref: $0.ref, revision: $0.revision, wrapped: $0.wrapped, stale: false) }
        let after = VaultPasswordSync(routes: .init(
            items: { [.init(name: "A", updatedAt: "2", deviceIds: ["tablet", "phone"]), .init(name: "B", updatedAt: "5", deviceIds: ["phone"])] },
            item: { _ in throw CancellationError() }, putItem: { _, _, _, _ in "" }, entries: { [] }, entry: { _ in throw CancellationError() },
            putEntry: { _, _, _, _, _, _ in 0 }
        ))
        #expect(try await !after.pending(ownId: "phone", known: caughtUp))
    }

    @Test static func aConflictOnPutWrapsStopsThePass() async throws {
        struct Conflict: Error {}
        let me = Curve25519.KeyAgreement.PrivateKey(), itemKey = Data(repeating: 7, count: 32)
        let item = VaultAPI.Item(ciphertext: try VaultFormat.seal(Data("w".utf8), name: "B", with: itemKey),
                                 keys: [.init(deviceId: "phone", wrapped: try VaultFormat.wrap(itemKey, name: "B", to: me.publicKey.rawRepresentation))], updatedAt: "5")
        let sync = VaultPasswordSync(routes: .init(
            items: { [.init(name: "B", updatedAt: "5", deviceIds: ["phone"])] }, item: { _ in item }, putItem: { _, _, _, _ in "" },
            entries: { [] }, entry: { _ in throw CancellationError() }, putEntry: { _, _, _, _, _, _ in 0 }
        ))
        await #expect(throws: Conflict.self) {
            _ = try await sync.run(userId: user, own: .init(deviceId: "phone", privateKey: me), vault: .init(), known: []) { _ in throw Conflict() }
        }
    }

    // MARK: Holder proof

    @Test static func aWriteRefusedForTheHolderProvesItOnceAndIsAskedAgainOnce() async throws {
        let me = Curve25519.KeyAgreement.PrivateKey()
        nonisolated final class Log: @unchecked Sendable { var calls: [String] = []; var refuse = 1 }
        let log = Log()
        let api = VaultPasswordAPI(
            call: { method, path, _ in
                log.calls.append("\(method) \(path)")
                switch path {
                case "/holder/challenge":
                    return try JSONEncoder().encode(["challengeId": "h-1", "ephemeral": VaultPasswordCrypto.publicKey(of: .init()),
                                                     "nonce": Data(repeating: 5, count: 32).base64EncodedString()])
                case "/endorsements" where log.refuse > 0:
                    log.refuse -= 1
                    throw NuphosAPI.Failure.http(403, message: nil, serverCode: VaultPasswordAPI.holderRequired)
                default:
                    return Data("{}".utf8)
                }
            },
            capabilities: { nil }, userId: user, device: { ("phone", me) }
        )
        try await api.endorse(publicKey: "p", deviceId: "phone", mac: "m")
        #expect(log.calls == ["POST /endorsements", "POST /holder/challenge", "POST /holder/proof", "POST /endorsements"])

        log.calls = []
        log.refuse = 2
        await #expect(throws: NuphosAPI.Failure.self) { try await api.endorse(publicKey: "p", deviceId: "phone", mac: "m") }
        #expect(log.calls == ["POST /endorsements", "POST /holder/challenge", "POST /holder/proof", "POST /endorsements"])
        #expect(await !api.available())
    }
}
