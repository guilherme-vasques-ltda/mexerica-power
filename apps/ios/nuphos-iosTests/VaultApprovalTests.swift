import CryptoKit
import Foundation
import Testing
@testable import nuphos_ios

/// MEP-539: the device proof and what approving and removing tell the person, by the server's contract.
/// The server is a stand-in; the phone's key is handed in, so no Keychain is needed.
@MainActor enum VaultApprovalTests {
    private static let vectors = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        .appending(path: "../../backend/src/mexerica/vault-approval/proof-vectors.json")

    @Test static func answerMatchesTheServersVector() throws {
        let vector = try #require(try JSONSerialization.jsonObject(with: Data(contentsOf: vectors)) as? [String: String])
        let key = try Curve25519.KeyAgreement.PrivateKey(rawRepresentation: try #require(Data(base64Encoded: vector["devicePrivateKey"] ?? "")))
        #expect(key.publicKey.rawRepresentation.base64EncodedString() == vector["devicePublicKey"])
        let answer = try VaultProof.answer(
            key, ephemeral: vector["ephemeral"] ?? "", nonce: vector["nonce"] ?? "",
            userId: vector["userId"] ?? "", challengeId: vector["challengeId"] ?? "", deviceId: vector["deviceId"] ?? ""
        )
        #expect(answer == vector["answer"])
    }

    private final class Routes: VaultApprovalRoutes, @unchecked Sendable {
        var refuse: Int
        let removed: Bool?
        let proofError: Error?
        let ephemeral = Curve25519.KeyAgreement.PrivateKey()
        let nonce = Data(repeating: 5, count: 32).base64EncodedString()
        var calls: [String] = []

        init(refuse: Int = 1, removed: Bool? = true, proofError: Error? = nil) {
            self.refuse = refuse
            self.removed = removed
            self.proofError = proofError
        }

        private func gate(_ what: String) throws {
            calls.append(what)
            if refuse > 0 {
                refuse -= 1
                throw NuphosAPI.Failure.http(403, message: "Do this from another device already in your Vault", serverCode: "vault_approver_required")
            }
        }

        func challenge(_ deviceId: String) async throws -> VaultApprovalAPI.Challenge {
            calls.append("challenge \(deviceId)")
            return .init(challengeId: "c1", ephemeral: ephemeral.publicKey.rawRepresentation.base64EncodedString(), nonce: nonce)
        }

        func prove(challengeId: String, answer: String) async throws -> String {
            calls.append("prove \(challengeId) \(answer)")
            if let proofError { throw proofError }
            return "phone"
        }

        func approve(_ deviceId: String) async throws { try gate("approve \(deviceId)") }

        func remove(_ deviceId: String) async throws -> Bool? {
            try gate("remove \(deviceId)")
            return removed
        }
    }

    private static let phone = Curve25519.KeyAgreement.PrivateKey()

    private static func approver(_ routes: Routes, version: Int? = 2, enrolled: String? = "phone", asked: (() -> Void)? = nil) -> VaultApprover {
        VaultApprover(
            routes: routes, userId: "user", approvalVersion: { asked?(); return version },
            enrolledDevice: { enrolled }, privateKey: { phone }
        )
    }

    private static func serverCode(_ error: Error) -> String? {
        if case NuphosAPI.Failure.http(_, _, let code) = error { return code }
        return nil
    }

    @Test static func refusedApprovalProvesThisKeyAndTriesOnceMore() async throws {
        let routes = Routes()
        try await approver(routes).approve("laptop")
        let expected = try VaultProof.answer(
            routes.ephemeral, ephemeral: phone.publicKey.rawRepresentation.base64EncodedString(), nonce: routes.nonce,
            userId: "user", challengeId: "c1", deviceId: "phone"
        )
        #expect(routes.calls == ["approve laptop", "challenge phone", "prove c1 \(expected)", "approve laptop"])
    }

    @Test static func aSecondRefusalIsNotRetriedAgain() async {
        let routes = Routes(refuse: 2)
        do {
            try await approver(routes).approve("laptop")
            Issue.record("expected the refusal")
        } catch { #expect(serverCode(error) == "vault_approver_required") }
        #expect(routes.calls.map { $0.hasPrefix("prove") ? "prove" : $0 } == ["approve laptop", "challenge phone", "prove", "approve laptop"])
    }

    @Test static func withoutVaultApprovalNothingIsProven() async {
        for version in [nil, 1] as [Int?] {
            let routes = Routes()
            await #expect(throws: NuphosAPI.Failure.self) { try await approver(routes, version: version).approve("laptop") }
            #expect(routes.calls == ["approve laptop"])
        }
    }

    @Test static func aPhoneNotEnrolledHereNeverAsksForAChallenge() async {
        let routes = Routes()
        var asked = false
        await #expect(throws: NuphosAPI.Failure.self) {
            _ = try await approver(routes, enrolled: nil, asked: { asked = true }).remove("laptop")
        }
        #expect(routes.calls == ["remove laptop"])
        #expect(!asked)
    }

    @Test static func aFailedProofShowsTheServersError() async {
        let failure = NuphosAPI.Failure.http(403, message: "This device could not be confirmed; try again", serverCode: "vault_proof_failed")
        let routes = Routes(proofError: failure)
        do {
            try await approver(routes).approve("laptop")
            Issue.record("expected the proof to fail")
        } catch {
            #expect(serverCode(error) == "vault_proof_failed")
            #expect(error.localizedDescription == "This device could not be confirmed; try again")
        }
    }

    @Test static func eachServerErrorReadsAsTheServerSaidIt() {
        let said = [
            "vault_approver_required": (403, "Do this from another device already in your Vault"),
            "vault_proof_failed": (403, "This device could not be confirmed; try again"),
            "vault_proof_limit": (429, "Too many attempts; try again in a few minutes"),
            "vault_last_enrolled": (409, "This is the last device in your Vault; it stays"),
            "vault_session_required": (403, "Sign in on this device to do this"),
        ]
        for (code, (status, message)) in said {
            #expect(ServerErrorCopy.text(for: code) != nil)
            #expect(NuphosAPI.Failure.http(status, message: message, serverCode: code).errorDescription == message)
        }
    }

    @Test static func removalSaysWhatHappenedToTheSession() async throws {
        func removal(_ answer: Bool?, _ target: String) async throws -> VaultRemoval {
            try await approver(Routes(refuse: 0, removed: answer)).remove(target)
        }
        #expect(try await removal(nil, "laptop") == .old)
        #expect(try await removal(nil, "phone") == .old)
        #expect(VaultRemoval.old.text(name: "Laptop") == nil)
        #expect(try await removal(true, "laptop") == .sessionEnded)
        #expect(try await removal(false, "laptop") == .sessionKept)
        #expect(try await removal(false, "phone") == .thisDevice)
        #expect(VaultRemoval.sessionEnded.text(name: "Laptop")
            == "Laptop left the Vault and its session was ended. If it was signed in some other way, end those sessions in Signed-in devices.")
        #expect(VaultRemoval.sessionKept.text(name: "Laptop")
            == "Laptop left the Vault, but its session was not ended. If it was lost or stolen, end its session in Signed-in devices.")
        #expect(VaultRemoval.thisDevice.text(name: "Phone") == "This device left the Vault. You are still signed in to this account.")
    }

    /// The real removal call goes through `ConnectorsAPI`; its answer is read here (VaultStoreTests owns the `/vault/` stand-in).
    @Test static func removalReads204AsAnOldServerAnd200AsTheSessionsFate() throws {
        #expect(try VaultApprovalAPI.sessionEnded(Data()) == nil)
        #expect(try VaultApprovalAPI.sessionEnded(Data(#"{"sessionEnded":true}"#.utf8)) == true)
        #expect(try VaultApprovalAPI.sessionEnded(Data(#"{"sessionEnded":false}"#.utf8)) == false)
        #expect(throws: NuphosAPI.Failure.self) { try VaultApprovalAPI.sessionEnded(Data("<html>".utf8)) }
        let challenge = try JSONDecoder().decode(VaultApprovalAPI.Challenge.self, from: Data(
            #"{"challengeId":"c1","ephemeral":"e","nonce":"n","expiresAt":"2026-12-14T00:00:00.000Z"}"#.utf8))
        #expect(challenge == .init(challengeId: "c1", ephemeral: "e", nonce: "n", expiresAt: "2026-12-14T00:00:00.000Z"))
    }
}
