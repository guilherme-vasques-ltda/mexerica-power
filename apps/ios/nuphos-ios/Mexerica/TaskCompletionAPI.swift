import Foundation

struct MexericaTaskCompletionPreference: Decodable, Equatable, Sendable {
    let automaticTaskCompletion: Bool?

    var supported: Bool { automaticTaskCompletion != nil }
}

enum MexericaTaskLifecycleFilter: String, Sendable {
    case active, settled, snoozed
}

struct MexericaTaskLifecycle: Decodable, Equatable, Sendable {
    struct AutomaticCompletion: Decodable, Equatable, Sendable {
        let completedAt: String?
        let never: Bool
    }

    let settledAt: String?
    let automaticCompletion: AutomaticCompletion?
}

enum MexericaTaskCompletionAction: Sendable {
    case undo(completedAt: String)
    case never
    case allow

    var body: JSONValue {
        switch self {
        case let .undo(completedAt):
            return .object(["automaticCompletion": .string("undo"), "completedAt": .string(completedAt)])
        case .never:
            return .object(["automaticCompletion": .string("never")])
        case .allow:
            return .object(["automaticCompletion": .string("allow")])
        }
    }
}

enum MexericaTaskCompletionAPI {
    static func preference(token: String) async throws -> MexericaTaskCompletionPreference {
        try await WorkspaceAPI.request("auth/me",
            query: [URLQueryItem(name: "taskCompletion", value: "true")], token: token)
    }

    static func setEnabled(_ enabled: Bool, token: String) async throws -> MexericaTaskCompletionPreference {
        let current = try await preference(token: token)
        guard current.supported else { return current }
        return try await WorkspaceAPI.request("auth/me", token: token, method: "PATCH",
            body: .object(["automaticTaskCompletion": .bool(enabled)]))
    }

    static func lifecycle(token: String, teamId: String, sessionId: String) async throws -> MexericaTaskLifecycle? {
        guard try await preference(token: token).supported else { return nil }
        return try await requestLifecycle(token: token, teamId: teamId, sessionId: sessionId, action: nil)
    }

    static func change(_ action: MexericaTaskCompletionAction, token: String,
                       teamId: String, sessionId: String) async throws -> MexericaTaskLifecycle? {
        guard try await preference(token: token).supported else { return nil }
        return try await requestLifecycle(token: token, teamId: teamId, sessionId: sessionId, action: action)
    }

    private static func requestLifecycle(token: String, teamId: String, sessionId: String,
                                         action: MexericaTaskCompletionAction?) async throws -> MexericaTaskLifecycle {
        struct Envelope: Decodable { let lifecycle: MexericaTaskLifecycle }
        let result: Envelope = try await WorkspaceAPI.request(
            "agent/conversations/\(sessionId)/lifecycle",
            query: [URLQueryItem(name: "teamId", value: teamId), URLQueryItem(name: "taskCompletion", value: "true")],
            token: token, method: action == nil ? "GET" : "PUT", body: action?.body)
        return result.lifecycle
    }
}
