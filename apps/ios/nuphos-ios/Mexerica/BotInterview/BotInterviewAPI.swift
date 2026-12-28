import Foundation

/// The routes under `/interviews` of a Bot, for its owner only (MEP-1793).
struct BotInterviewAPI: BotInterviewServer {
    let token: String
    let teamId: String
    let botId: String
    let keep: (String) async throws -> Void

    /// The server gives the Bot's AI two minutes to write.
    private static let writing: TimeInterval = 130
    private var root: String { "agent/conversations/\(botId)/interviews" }

    private struct Body: Encodable {
        var teamId: String
        var id: String?
        var title: String?
        var prompt: String?
        var watch: String?
        var locale: String?
        var verdict: String?
        var note: String?
    }

    private func post(_ path: String, _ body: Body, timeout: TimeInterval = 20) async throws -> Data {
        do {
            return try await AgentChatAPI.send("POST", root + path, token: token, body: body, timeout: timeout)
        } catch AgentChatAPI.Conflict.other(let code, let message, let status) {
            throw InterviewRefusal(code: code) ?? AgentChatAPI.Conflict.other(code: code, message: message, status: status)
        }
    }

    func offered() async -> Bool {
        BotInterviewContract.offered(try? await NuphosAPI.botCapabilities(token: token))
    }

    func list() async throws -> InterviewList {
        try BotInterviewContract.list(try await AgentChatAPI.send(
            "GET", root, query: [URLQueryItem(name: "teamId", value: teamId)], token: token, body: JSONValue?.none, timeout: 20))
    }

    func suggest(locale: String) async throws -> [InterviewCase] {
        try BotInterviewContract.suggestions(try await post("/suggest", Body(teamId: teamId, locale: locale), timeout: Self.writing))
    }

    func start(id: String, _ sample: InterviewCase) async throws -> Interview {
        try BotInterviewContract.item(try await post(
            "", Body(teamId: teamId, id: id, title: sample.title, prompt: sample.prompt, watch: sample.watch)))
    }

    func cancel(_ id: String) async throws -> Interview {
        try BotInterviewContract.item(try await post("/\(id)/cancel", Body(teamId: teamId)))
    }

    func pass(_ id: String) async throws -> Interview {
        try BotInterviewContract.item(try await post("/\(id)/review", Body(teamId: teamId, verdict: InterviewVerdict.passed.rawValue)))
    }

    func adjust(_ id: String, note: String) async throws -> InterviewAdjustment {
        try BotInterviewContract.adjustment(try await post("/\(id)/adjust", Body(teamId: teamId, note: note), timeout: Self.writing))
    }

    func save(_ instructions: String) async throws { try await keep(instructions) }
}
