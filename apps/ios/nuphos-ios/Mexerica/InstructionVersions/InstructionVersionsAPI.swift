import Foundation

/// The routes beside `PATCH …/instructions`, for the Bot's owner only (MEP-1792).
struct InstructionVersionsAPI: InstructionVersionsServer {
    let token: String
    let teamId: String
    let botId: String

    private var root: String { "agent/conversations/\(botId)/instructions/versions" }
    private var team: [URLQueryItem] { [URLQueryItem(name: "teamId", value: teamId)] }

    func offered() async -> Bool {
        InstructionVersionsContract.offered(try? await NuphosAPI.botCapabilities(token: token))
    }

    func deletes() async -> Bool {
        InstructionVersionsContract.deletes(try? await NuphosAPI.botCapabilities(token: token))
    }

    func list() async throws -> [InstructionVersion] {
        try InstructionVersionsContract.list(try await AgentChatAPI.send("GET", root, query: team, token: token, body: JSONValue?.none, timeout: 20))
    }

    func text(_ revision: Int) async throws -> String {
        try InstructionVersionsContract.text(
            try await AgentChatAPI.send("GET", "\(root)/\(revision)", query: team, token: token, body: JSONValue?.none, timeout: 20))
    }

    func restore(_ revision: Int, newest: Int) async throws -> String {
        struct Body: Encodable { let expectedRevision: Int }
        do {
            return try InstructionVersionsContract.restored(try await AgentChatAPI.send(
                "POST", "\(root)/\(revision)/restore", query: team, token: token, body: Body(expectedRevision: newest), timeout: 20))
        } catch AgentChatAPI.Conflict.other(let code, _, _) where code == "conflict" {
            throw InstructionVersionsContract.Behind()
        }
    }

    func delete(_ revision: Int) async throws {
        _ = try await AgentChatAPI.send("DELETE", "\(root)/\(revision)", query: team, token: token, body: JSONValue?.none, timeout: 20)
    }
}
