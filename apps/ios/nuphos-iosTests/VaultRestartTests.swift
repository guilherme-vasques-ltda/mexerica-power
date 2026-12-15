import CryptoKit
import Foundation
import Testing
@testable import nuphos_ios

/// MEP-731: starting the Vault again on iPhone, against the server's shared contract and a stand-in server.
/// The key store is handed in, so no Keychain is needed.
@MainActor enum VaultRestartTests {
    nonisolated private static let contractURL = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        .appending(path: "../../backend/src/mexerica/vault-restart/client-contract.json")

    nonisolated private static func contract() throws -> [String: Any] {
        try #require(try JSONSerialization.jsonObject(with: Data(contentsOf: contractURL)) as? [String: Any])
    }

    nonisolated private static func example<T: Decodable>(_ name: String, as: T.Type = T.self) throws -> T {
        let examples = try #require(try contract()["examples"] as? [String: Any])
        let data = try JSONSerialization.data(withJSONObject: try #require(examples[name]))
        return try JSONDecoder().decode(T.self, from: data)
    }

    @Test static func everyExampleOfTheContractReads() throws {
        let password: VaultRestart.Challenge = try example("challengePassword")
        #expect(password.steps == ["password"])
        #expect(password.browserUrl == nil)
        let social: VaultRestart.Challenge = try example("challengeSocial")
        #expect(social.steps == ["social"])
        #expect(social.browserUrl?.hasPrefix("https://") == true)
        #expect(try example("answerPending", as: VaultRestart.Answer.self).steps == ["mfa"])
        let done: VaultRestart.Answer = try example("answerDone")
        #expect(done.steps.isEmpty && done.receipt?.count == 43)
        let restarted: VaultRestart.Restarted = try example("restart")
        #expect(restarted.generation == 1 && restarted.sessionsEnded == 2 && restarted.device.state == "enrolled")
        #expect(try example("notice", as: VaultRestart.Notice.self) == .init(generation: 1, restartedAt: "2026-01-01T00:04:00.000Z", retiredHere: false))
        #expect(try example("noticeRetired", as: VaultRestart.Notice.self).retiredHere)
        #expect(try example("noticeNever", as: VaultRestart.Notice.self) == .init(generation: 0))
        let contract = try contract()
        #expect(contract["methods"] as? [String] == VaultRestartFlow.methods)
        #expect(contract["steps"] as? [String] == [VaultRestartFlow.password, VaultRestartFlow.social, VaultRestartFlow.emailCode, VaultRestartFlow.mfa])
        #expect((contract["capability"] as? [String: Int])?["vaultRestart"] == VaultRestart.announced)
    }

    @Test static func everyRestartErrorIsSaidByItsCode() throws {
        let codes = try #require(try contract()["errors"] as? [String]).filter { $0.hasPrefix("vault_restart") }
        #expect(codes.count == 12)
        for code in codes {
            #expect(ServerErrorCopy.text(for: code) != nil, "\(code)")
            #expect(NuphosAPI.Failure.http(400, message: "server words", serverCode: code).errorDescription != "server words", "\(code)")
        }
        #expect(NuphosAPI.Failure.http(400, message: "x", serverCode: "vault_restart_method").errorDescription == "This account does not sign in this way.")
    }

    @Test static func theRequestBodiesAreWhatTheServerReads() throws {
        let encoder = JSONEncoder()
        encoder.outputFormatting = .sortedKeys
        func json(_ value: some Encodable) throws -> String { String(decoding: try encoder.encode(value), as: UTF8.self) }
        #expect(try json(VaultRestartAPI.ChallengeBody(method: "password")) == #"{"method":"password"}"#)
        #expect(try json(VaultRestartAPI.AnswerBody(challengeId: "c1")) == #"{"challengeId":"c1"}"#)
        #expect(try json(VaultRestartAPI.AnswerBody(challengeId: "c1", password: "p", mfaCode: "1", emailCode: "2"))
            == #"{"challengeId":"c1","emailCode":"2","mfaCode":"1","password":"p"}"#)
        #expect(try json(VaultRestartAPI.RestartBody(receipt: "r", device: .init(name: "iPhone", publicKey: "k"), endOtherSessions: true))
            == #"{"device":{"name":"iPhone","publicKey":"k"},"endOtherSessions":true,"receipt":"r"}"#)
    }

    /// `events` is what happened to the Vault key and trust; `log` adds the held key, all in order.
    private final class Keys: RestartKeys {
        var events: [String] = []
        var log: [String] = []
        var failKeep = 0
        var holding: Curve25519.KeyAgreement.PrivateKey?
        var unlocks = true
        func forgetOld() { events.append("forget"); log.append("forget") }
        func keep(deviceId: String, key: Curve25519.KeyAgreement.PrivateKey) throws {
            if failKeep > 0 { failKeep -= 1; throw VaultDeviceKey.Failure.noPasscode }
            let kept = "keep \(deviceId) \(key.publicKey.rawRepresentation.base64EncodedString())"
            events.append(kept)
            log.append(kept)
        }
        func hold(_ key: Curve25519.KeyAgreement.PrivateKey) throws {
            holding = key
            log.append("hold \(key.publicKey.rawRepresentation.base64EncodedString())")
        }
        func held() -> String? { holding?.publicKey.rawRepresentation.base64EncodedString() }
        func heldKey() async -> Curve25519.KeyAgreement.PrivateKey? { unlocks ? holding : nil }
        func dropHeld() { holding = nil; log.append("drop") }
    }

    /// A stand-in server: answers are taken in order; every call is written down.
    private final class Server: VaultRestartRoutes, @unchecked Sendable {
        var announce = true
        var challengeName = "challengePassword"
        var answers = ["answerDone"]
        var restartError: Error?
        var challengeError: Error?
        var noticeName = "notice"
        var noticeError: Error?
        var devices: [VaultRestart.Device] = []
        var devicesError: Error?
        var onRestart: () -> Void = {}
        var calls: [String] = []
        var keys: [String] = []

        func announced() async -> Bool { calls.append("capabilities"); return announce }
        func challenge(method: String) async throws -> VaultRestart.Challenge {
            calls.append("challenge \(method)")
            if let challengeError { throw challengeError }
            return try VaultRestartTests.example(challengeName)
        }
        func answer(challengeId: String, password: String?, mfaCode: String?, emailCode: String?) async throws -> VaultRestart.Answer {
            calls.append("answer " + [password.map { "password=\($0)" }, mfaCode.map { "mfa=\($0)" }, emailCode.map { "email=\($0)" }]
                .compactMap { $0 }.joined(separator: " "))
            return try VaultRestartTests.example(answers.removeFirst())
        }
        func sendEmailCode(challengeId: String) async throws { calls.append("email-code \(challengeId)") }
        func restart(receipt: String, name: String, publicKey: String, endOtherSessions: Bool) async throws -> VaultRestart.Restarted {
            calls.append("restart \(name) \(endOtherSessions)")
            keys.append(publicKey)
            onRestart()
            if let restartError { throw restartError }
            return try VaultRestartTests.example("restart")
        }
        func notice() async throws -> VaultRestart.Notice {
            calls.append("notice")
            if let noticeError { throw noticeError }
            return try VaultRestartTests.example(noticeName)
        }
        func devices() async throws -> [VaultRestart.Device] {
            calls.append("devices")
            if let devicesError { throw devicesError }
            return devices
        }
    }

    private static let deviceId = "8b3e4c1a-3d6f-4e50-9c91-4f7a0d3e2c33"

    @Test static func passwordWarningProofNewKeySummary() async throws {
        let server = Server()
        let keys = Keys()
        let flow = VaultRestartFlow(routes: server, keys: keys, deviceName: "iPhone (iOS)")
        #expect(flow.stage == .warning)
        #expect(flow.endOtherSessions)
        await #expect(throws: VaultRestartFlow.NotNow.self) { try await flow.choose("password") }
        #expect(server.calls.isEmpty)
        flow.accept()
        try await flow.choose("password")
        #expect(flow.stage.step == VaultRestartFlow.password)
        try await flow.answer(password: "fictional-password")
        guard case .ready = flow.stage else { Issue.record("not ready"); return }
        #expect(keys.events.isEmpty)
        try await flow.finish()
        #expect(flow.stage == .done(generation: 1, sessionsEnded: 2))
        #expect(server.calls == ["challenge password", "answer password=fictional-password", "restart iPhone (iOS) true"])
        #expect(keys.events == ["keep \(deviceId) \(server.keys[0])", "forget"])
        #expect(keys.held() == nil)
        #expect(Data(base64Encoded: server.keys[0])?.count == 32)
    }

    @Test static func socialThenAnEmptyAnswerForWhatIsLeft() async throws {
        let server = Server()
        server.challengeName = "challengeSocial"
        server.answers = ["answerPending", "answerDone"]
        let flow = VaultRestartFlow(routes: server, keys: Keys(), deviceName: "iPhone")
        flow.accept()
        try await flow.choose("google")
        #expect(flow.stage.step == VaultRestartFlow.social)
        guard case .proving(_, _, let url, _) = flow.stage else { Issue.record("not proving"); return }
        #expect(url == "https://mexerica.example/auth/social/vault-restart/begin?t=fictional")
        try await flow.returnedFromBrowser()
        #expect(flow.stage.step == VaultRestartFlow.mfa)
        try await flow.answer(mfaCode: "123456")
        guard case .ready = flow.stage else { Issue.record("not ready"); return }
        #expect(server.calls == ["challenge google", "answer ", "answer mfa=123456"])
    }

    @Test static func emailCodeSentOnRequestThenAnswered() async throws {
        final class EmailServer: VaultRestartRoutes, @unchecked Sendable {
            var calls: [String] = []
            func announced() async -> Bool { true }
            func challenge(method: String) async throws -> VaultRestart.Challenge {
                calls.append("challenge \(method)")
                return .init(challengeId: "c1", expiresAt: "2026-01-01T00:05:00.000Z", steps: ["social", "email_code"], browserUrl: "https://mexerica.example/x")
            }
            func answer(challengeId: String, password: String?, mfaCode: String?, emailCode: String?) async throws -> VaultRestart.Answer {
                calls.append("answer \(emailCode ?? "")")
                return emailCode == nil ? .init(steps: ["email_code"]) : .init(steps: [], receipt: String(repeating: "r", count: 43))
            }
            func sendEmailCode(challengeId: String) async throws { calls.append("email-code \(challengeId)") }
            func restart(receipt: String, name: String, publicKey: String, endOtherSessions: Bool) async throws -> VaultRestart.Restarted {
                throw NuphosAPI.Failure.invalidResponse
            }
            func notice() async throws -> VaultRestart.Notice { .init(generation: 0) }
            func devices() async throws -> [VaultRestart.Device] { [] }
        }
        let server = EmailServer()
        let flow = VaultRestartFlow(routes: server, keys: Keys(), deviceName: "iPhone")
        flow.accept()
        try await flow.choose("apple")
        try await flow.returnedFromBrowser()
        #expect(flow.stage == .proving(challengeId: "c1", steps: ["email_code"], browserUrl: "https://mexerica.example/x", emailSent: false))
        try await flow.sendEmailCode()
        #expect(flow.stage == .proving(challengeId: "c1", steps: ["email_code"], browserUrl: "https://mexerica.example/x", emailSent: true))
        try await flow.answer(emailCode: "654321")
        #expect(flow.stage == .ready(receipt: String(repeating: "r", count: 43)))
        #expect(server.calls == ["challenge apple", "answer ", "email-code c1", "answer 654321"])
    }

    @Test static func mfaAfterThePasswordAndKeepingTheOtherSessions() async throws {
        let server = Server()
        server.answers = ["answerPending", "answerDone"]
        let flow = VaultRestartFlow(routes: server, keys: Keys(), deviceName: "iPhone")
        flow.accept()
        try await flow.choose("password")
        try await flow.answer(password: "fictional-password")
        #expect(flow.stage.step == VaultRestartFlow.mfa)
        try await flow.answer(mfaCode: "000111")
        flow.endOtherSessions = false
        try await flow.finish()
        #expect(server.calls.last == "restart iPhone false")
    }

    @Test static func aServerWithoutTheAnnouncementOffersNothing() async {
        let server = Server()
        server.announce = false
        #expect(await VaultRestartNotice.onOpen(routes: server) == .init(announced: false, notice: nil))
        #expect(server.calls == ["capabilities"])
        let enrolled = VaultAPI.Device(id: "d", name: "Phone", publicKey: "k", state: .enrolled, computer: false)
        let pending = VaultAPI.Device(id: "d", name: "Phone", publicKey: "k", state: .pending, computer: false)
        #expect(!VaultRestartNotice.offered(announced: false, thisDevice: nil))
        #expect(!VaultRestartNotice.offered(announced: true, thisDevice: enrolled))
        #expect(VaultRestartNotice.offered(announced: true, thisDevice: nil))
        #expect(VaultRestartNotice.offered(announced: true, thisDevice: pending))
    }

    @Test static func vaultRestartedOnAWriteShowsTheNotice() async {
        let retired = NuphosAPI.Failure.http(403, message: "Your Vault was started again on another device.", serverCode: "vault_restarted")
        let server = Server()
        server.noticeName = "noticeRetired"
        let text = await VaultRestartNotice.forFailure(retired, routes: server) { _ in "1 Jan 2026" }
        #expect(text == "Your Vault was started again on 1 Jan 2026 (generation 1). This device is no longer in it, so it cannot change the Vault.")
        #expect(await VaultRestartNotice.forFailure(NuphosAPI.Failure.http(409, message: nil, serverCode: "vault_devices_changed"), routes: server) == nil)
        server.noticeError = NuphosAPI.Failure.http(500, message: nil, serverCode: nil)
        let general = "Your Vault was started again on another device. This device is no longer in it."
        #expect(await VaultRestartNotice.forFailure(retired, routes: server) == general)
        #expect(retired.errorDescription == general)
        server.noticeError = nil
        let opened = await VaultRestartNotice.onOpen(routes: server) { at in
            #expect(at == Date(timeIntervalSince1970: 1_767_225_840))
            return "1 Jan 2026"
        }
        #expect(opened == .init(announced: true, notice: text))
        server.noticeName = "notice"
        #expect(await VaultRestartNotice.onOpen(routes: server) == .init(announced: true, notice: nil))
    }

    @Test static func aRefusedMethodKeepsThePersonOnTheChoice() async {
        let server = Server()
        server.challengeError = NuphosAPI.Failure.http(400, message: "No", serverCode: "vault_restart_method")
        let flow = VaultRestartFlow(routes: server, keys: Keys(), deviceName: "iPhone")
        flow.accept()
        do {
            try await flow.choose("apple")
            Issue.record("not refused")
        } catch {
            #expect(error.localizedDescription == "This account does not sign in this way.")
        }
        #expect(flow.stage == .method)
    }

    @Test static func theOldKeyIsForgottenOnlyAfterThe201() async throws {
        let keys = Keys()
        let server = Server()
        server.answers = ["answerDone", "answerDone"]
        server.restartError = NuphosAPI.Failure.http(409, message: nil, serverCode: "vault_restart_conflict")
        let flow = VaultRestartFlow(routes: server, keys: keys, deviceName: "iPhone")
        flow.accept()
        try await flow.choose("password")
        try await flow.answer(password: "p")
        await #expect(throws: NuphosAPI.Failure.self) { try await flow.finish() }
        #expect(keys.events.isEmpty)
        #expect(keys.held() == nil)
        guard case .ready = flow.stage else { Issue.record("not ready"); return }

        server.restartError = NuphosAPI.Failure.http(403, message: nil, serverCode: "vault_restart_proof_invalid")
        await #expect(throws: NuphosAPI.Failure.self) { try await flow.finish() }
        #expect(keys.events.isEmpty)
        #expect(flow.stage == .method)

        server.restartError = nil
        keys.failKeep = 1
        try await flow.choose("password")
        try await flow.answer(password: "p")
        await #expect(throws: VaultDeviceKey.Failure.self) { try await flow.finish() }
        #expect(keys.events.isEmpty)
        #expect(keys.held() == server.keys.last)
        #expect(flow.stage == .keeping(generation: 1, sessionsEnded: 2, deviceId: deviceId))
        try flow.keep()
        #expect(flow.stage == .done(generation: 1, sessionsEnded: 2))
        #expect(keys.events == ["keep \(deviceId) \(server.keys.last ?? "")", "forget"])
        #expect(keys.held() == nil)
    }

    /// The server's refusal while an item opens only on a Box (MEP-733), as the contract shows it.
    nonisolated private static func boxReader() throws -> NuphosAPI.Failure {
        let examples = try #require(try contract()["examples"] as? [String: Any])
        let refused = try #require(examples["refusedBoxReader"] as? [String: Any])
        let error = try #require(refused["error"] as? [String: String])
        #expect(Set(error.keys) == ["code", "message"])
        return .http(try #require(refused["status"] as? Int), message: error["message"], serverCode: error["code"])
    }

    private static let boxReaderText =
        "The restart was not done. An item opens only on a Box. Keep a copy on a personal device and check that you can open it there before trying again."

    @Test static func anItemOnlyABoxOpensRefusesTheChallengeAndNothingChanges() async throws {
        let keys = Keys()
        let server = Server()
        server.challengeError = try boxReader()
        let flow = VaultRestartFlow(routes: server, keys: keys, deviceName: "iPhone")
        flow.accept()
        do {
            try await flow.choose("password")
            Issue.record("not refused")
        } catch {
            #expect(error.localizedDescription == boxReaderText)
        }
        #expect(flow.stage == .method)
        #expect(server.calls == ["challenge password"])
        #expect(keys.events.isEmpty)
    }

    @Test static func anItemOnlyABoxOpensRefusesTheRestartAtTheEndAndNothingChanges() async throws {
        let keys = Keys()
        let server = Server()
        server.restartError = try boxReader()
        let flow = VaultRestartFlow(routes: server, keys: keys, deviceName: "iPhone")
        flow.accept()
        try await flow.choose("password")
        try await flow.answer(password: "p")
        let ready = flow.stage
        do {
            try await flow.finish()
            Issue.record("not refused")
        } catch {
            #expect(error.localizedDescription == boxReaderText)
        }
        #expect(flow.stage == ready)
        #expect(keys.events.isEmpty)
        #expect(keys.log == ["hold \(server.keys[0])", "drop"])
        #expect(server.calls == ["challenge password", "answer password=p", "restart iPhone true"])
    }

    private static func ready(_ server: Server, _ keys: Keys) async throws -> VaultRestartFlow {
        let flow = VaultRestartFlow(routes: server, keys: keys, deviceName: "iPhone")
        flow.accept()
        try await flow.choose("password")
        try await flow.answer(password: "p")
        return flow
    }

    @Test static func theNewKeyIsHeldBeforeItIsSentAndTheVaultKeyIsUntouchedUntilThe201() async throws {
        let keys = Keys()
        let server = Server()
        var seenAtRestart: (held: String?, events: [String])?
        server.onRestart = { seenAtRestart = (keys.held(), keys.events) }
        let flow = try await ready(server, keys)
        try await flow.finish()
        let sent = server.keys[0]
        #expect(seenAtRestart?.held == sent)
        #expect(seenAtRestart?.events == [])
        #expect(keys.log == ["hold \(sent)", "keep \(deviceId) \(sent)", "drop", "forget"])
        #expect(keys.held() == nil)
    }

    @Test static func aRefusalFromTheServerDropsTheHeldKeyAndKeepsTheVaultKey() async throws {
        let refusals: [Error] = [
            NuphosAPI.Failure.http(400, message: nil, serverCode: "vault_restart_invalid"),
            NuphosAPI.Failure.http(429, message: nil, serverCode: "vault_restart_rate_limited"),
            try boxReader(), NuphosAPI.Failure.http(500, message: nil, serverCode: "internal_error"), NuphosAPI.Failure.unauthorized,
        ]
        for refusal in refusals {
            let keys = Keys()
            let server = Server()
            server.restartError = refusal
            let flow = try await ready(server, keys)
            await #expect(throws: NuphosAPI.Failure.self) { try await flow.finish() }
            #expect(keys.events.isEmpty)
            #expect(keys.held() == nil)
            #expect(keys.log == ["hold \(server.keys[0])", "drop"])
        }
    }

    @Test static func noAnswerAtAllKeepsTheHeldKey() async throws {
        let lost: [Error] = [
            URLError(.notConnectedToInternet), URLError(.timedOut), NuphosAPI.Failure.invalidResponse,
            NuphosAPI.Failure.http(502, message: "Bad Gateway", serverCode: nil), NuphosAPI.Failure.http(504, message: nil, serverCode: nil),
        ]
        for failure in lost {
            let keys = Keys()
            let server = Server()
            server.restartError = failure
            let flow = try await ready(server, keys)
            do { try await flow.finish(); Issue.record("no failure") } catch {}
            #expect(keys.events.isEmpty)
            #expect(keys.held() == server.keys[0])
            #expect(keys.log == ["hold \(server.keys[0])"])
            guard case .ready = flow.stage else { Issue.record("not ready"); return }
        }
    }

    @Test static func theHeldKeyIsKeptApartPerPersonAndPerServer() {
        let here = PhoneRestartKeys.heldAccount(userId: "u1", server: "https://mexerica.example")
        #expect(here == PhoneRestartKeys.heldAccount(userId: "u1", server: "https://Mexerica.example/"))
        #expect(here != PhoneRestartKeys.heldAccount(userId: "u1", server: "https://other.example"))
        #expect(here != PhoneRestartKeys.heldAccount(userId: "u2", server: "https://mexerica.example"))
        #expect(here.hasPrefix("u1-restart-"))
    }

    @Test static func aLostAnswerThenAServerSwitchNeverUsesTheHeldKeyElsewhere() async throws {
        let keys = Keys()
        let first = Server()
        first.restartError = NuphosAPI.Failure.http(504, message: nil, serverCode: nil)
        let flow = try await ready(first, keys)
        do { try await flow.finish(); Issue.record("no failure") } catch {}
        #expect(keys.held() == first.keys[0])
        // Another server keeps its own slot: nothing held there, nothing to finish.
        #expect(try await VaultRestartFlow.reconcile(routes: Server(), keys: Keys()) == false)
        #expect(keys.events.isEmpty)
    }

    @Test static func aNewStartReplacesTheHeldKey() async throws {
        let keys = Keys()
        let server = Server()
        server.answers = ["answerDone"]
        server.restartError = URLError(.networkConnectionLost)
        let flow = try await ready(server, keys)
        do { try await flow.finish(); Issue.record("no failure") } catch {}
        server.restartError = nil
        try await flow.finish()
        #expect(server.keys[0] != server.keys[1])
        #expect(keys.log == ["hold \(server.keys[0])", "hold \(server.keys[1])", "keep \(deviceId) \(server.keys[1])", "drop", "forget"])
    }

    private static func holding(_ keys: Keys) throws -> String {
        try keys.hold(Curve25519.KeyAgreement.PrivateKey())
        keys.log.removeAll()
        return try #require(keys.held())
    }

    private static func device(_ id: String, _ name: String, _ publicKey: String, _ state: String) -> VaultRestart.Device {
        VaultRestart.Device(id: id, name: name, publicKey: publicKey, state: state)
    }

    @Test static func reconcilingPromotesOnlyTheDeviceWithTheExactPublicKey() async throws {
        let keys = Keys()
        let publicKey = try holding(keys)
        let server = Server()
        server.devices = [
            device("first", "iPhone (iOS)", "b3RoZXI=", "enrolled"),
            device("waiting", "iPhone (iOS)", publicKey, "pending"),
            device("mine", "Another name", publicKey, "enrolled"),
        ]
        #expect(try await VaultRestartFlow.reconcile(routes: server, keys: keys))
        #expect(server.calls == ["capabilities", "devices"])
        #expect(keys.log == ["keep mine \(publicKey)", "drop", "forget"])
        #expect(keys.held() == nil)
        #expect(try await VaultRestartFlow(routes: Server(), keys: keys, deviceName: "iPhone").reconcile() == false)
    }

    @Test static func reconcilingWithoutAMatchChangesNothing() async throws {
        let keys = Keys()
        let publicKey = try holding(keys)
        let unmatched = Server()
        unmatched.devices = [device("same-name", "iPhone (iOS)", "b3RoZXI=", "enrolled"), device("waiting", "iPhone (iOS)", publicKey, "pending")]
        #expect(try await VaultRestartFlow.reconcile(routes: unmatched, keys: keys) == false)
        let quiet = Server()
        quiet.announce = false
        quiet.devices = [device("mine", "iPhone", publicKey, "enrolled")]
        #expect(try await VaultRestartFlow.reconcile(routes: quiet, keys: keys) == false)
        #expect(quiet.calls == ["capabilities"])
        keys.unlocks = false
        let locked = Server()
        locked.devices = [device("mine", "iPhone", publicKey, "enrolled")]
        #expect(try await VaultRestartFlow.reconcile(routes: locked, keys: keys) == false)
        keys.unlocks = true
        let failing = Server()
        failing.devicesError = URLError(.notConnectedToInternet)
        await #expect(throws: URLError.self) { try await VaultRestartFlow.reconcile(routes: failing, keys: keys) }
        #expect(keys.held() == publicKey)
        #expect(keys.log.isEmpty)
        let nothingHeld = Server()
        nothingHeld.devices = [device("mine", "iPhone", publicKey, "enrolled")]
        #expect(try await VaultRestartFlow.reconcile(routes: nothingHeld, keys: Keys()) == false)
        #expect(nothingHeld.calls.isEmpty)
    }

    @Test static func forgettingTheOldTrust() throws {
        let defaults = UserDefaults(suiteName: "vault-restart-\(UUID().uuidString)")!
        let trust = VaultTrust(userId: "u1", defaults: defaults)
        let laptop = Curve25519.KeyAgreement.PrivateKey().publicKey.rawRepresentation.base64EncodedString()
        let device = VaultAPI.Device(id: "laptop", name: "laptop", publicKey: laptop, state: .enrolled, computer: false)
        let me = VaultDeviceKey.Meta(deviceId: "phone", publicKey: Data(repeating: 1, count: 32))
        trust.trust(VaultTrust.print(of: laptop), deviceId: "laptop")
        #expect(trust.isConfirmed(device, me: me))
        trust.forgetAll()
        #expect(!trust.isConfirmed(device, me: me))
    }
}
