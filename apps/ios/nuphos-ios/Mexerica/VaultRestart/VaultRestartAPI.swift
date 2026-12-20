import Foundation

/// The shapes of starting the Vault again (`apps/backend/src/mexerica/vault-restart/client-contract.json`, MEP-539).
enum VaultRestart {
    struct Challenge: Decodable, Equatable {
        let challengeId: String
        let expiresAt: String
        let steps: [String]
        var browserUrl: String?
    }

    struct Answer: Decodable, Equatable {
        let steps: [String]
        var receipt: String?
        var expiresAt: String?
    }

    struct Device: Decodable, Equatable {
        let id: String
        let name: String
        let publicKey: String
        let state: String
    }

    struct Restarted: Decodable, Equatable {
        let generation: Int
        let device: Device
        let sessionsEnded: Int
    }

    struct Notice: Decodable, Equatable {
        let generation: Int
        var restartedAt: String?
        var retiredHere = false

        enum CodingKeys: String, CodingKey { case generation, restartedAt, retiredHere }

        init(generation: Int, restartedAt: String? = nil, retiredHere: Bool = false) {
            self.generation = generation
            self.restartedAt = restartedAt
            self.retiredHere = retiredHere
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            generation = try c.decode(Int.self, forKey: .generation)
            restartedAt = try c.decodeIfPresent(String.self, forKey: .restartedAt)
            retiredHere = try c.decodeIfPresent(Bool.self, forKey: .retiredHere) ?? false
        }
    }

    /// The value of `vaultRestart` in `GET /mexerica-vault/capabilities` this app understands.
    static let announced = 1
}

/// The routes starting the Vault again uses (`apps/backend/src/mexerica/vault-restart/routes.ts`);
/// `VaultRestartAPI` wires the real ones, tests fake them.
protocol VaultRestartRoutes {
    /// Whether the server announces starting again; any failure counts as no.
    func announced() async -> Bool
    func challenge(method: String) async throws -> VaultRestart.Challenge
    func answer(challengeId: String, password: String?, mfaCode: String?, emailCode: String?) async throws -> VaultRestart.Answer
    func sendEmailCode(challengeId: String) async throws
    func restart(receipt: String, name: String, publicKey: String, endOtherSessions: Bool) async throws -> VaultRestart.Restarted
    func notice() async throws -> VaultRestart.Notice
    /// `GET /vault/devices`: where a start whose answer was lost is found again.
    func devices() async throws -> [VaultRestart.Device]
}

struct VaultRestartAPI: VaultRestartRoutes {
    let token: String

    struct ChallengeBody: Encodable { let method: String }
    /// Unset fields are left out: back from the browser, an answer without fields says which steps are left.
    struct AnswerBody: Encodable {
        let challengeId: String
        var password: String?
        var mfaCode: String?
        var emailCode: String?
    }
    struct EmailCodeBody: Encodable { let challengeId: String }
    struct RestartBody: Encodable {
        struct Device: Encodable { let name: String; let publicKey: String }
        let receipt: String
        let device: Device
        let endOtherSessions: Bool
    }

    func announced() async -> Bool {
        struct Reply: Decodable { let vaultRestart: Int? }
        let reply: Reply? = try? await ConnectorsAPI.send("GET", "mexerica-vault/capabilities", token: token, body: ConnectorsAPI.Empty?.none)
        return reply?.vaultRestart == VaultRestart.announced
    }

    func challenge(method: String) async throws -> VaultRestart.Challenge {
        try await ConnectorsAPI.send("POST", "vault/restart/challenge", token: token, body: ChallengeBody(method: method))
    }

    func answer(challengeId: String, password: String?, mfaCode: String?, emailCode: String?) async throws -> VaultRestart.Answer {
        try await ConnectorsAPI.send("POST", "vault/restart/challenge/answer", token: token, body: AnswerBody(
            challengeId: challengeId, password: password, mfaCode: mfaCode, emailCode: emailCode
        ))
    }

    func sendEmailCode(challengeId: String) async throws {
        try await ConnectorsAPI.sendIgnoringResponse("POST", "vault/restart/challenge/email-code", token: token, body: EmailCodeBody(challengeId: challengeId))
    }

    func restart(receipt: String, name: String, publicKey: String, endOtherSessions: Bool) async throws -> VaultRestart.Restarted {
        try await ConnectorsAPI.send("POST", "vault/restart", token: token, body: RestartBody(
            receipt: receipt, device: .init(name: name, publicKey: publicKey), endOtherSessions: endOtherSessions
        ))
    }

    func notice() async throws -> VaultRestart.Notice {
        try await ConnectorsAPI.send("GET", "vault/restart/notice", token: token, body: ConnectorsAPI.Empty?.none)
    }

    func devices() async throws -> [VaultRestart.Device] {
        struct Reply: Decodable { let devices: [VaultRestart.Device] }
        let reply: Reply = try await ConnectorsAPI.send("GET", "vault/devices", token: token, body: ConnectorsAPI.Empty?.none)
        return reply.devices
    }
}
