import Foundation

/// The routes of the check, over the same client as the voice keys. Every change answers with the whole state.
enum OutsideCheckAPI {
    private static let root = "mexerica-outside-check"

    /// Nil on an older server, or where the check is off.
    static func readsPerDay(token: String) async throws -> Int? {
        let (data, status) = try await VoiceAPI.send("GET", "\(root)/capabilities", token: token)
        return (200..<300).contains(status) ? OutsideCheckState.readsPerDay(data) : nil
    }

    static func state(token: String) async throws -> OutsideCheckState {
        try await read("GET", root, token)
    }

    static func turn(_ on: Bool, token: String) async throws -> OutsideCheckState {
        try await read("PUT", root, token, body: ["enabled": on])
    }

    static func saveKey(_ key: String, provider: String, token: String) async throws -> OutsideCheckState {
        try await read("PUT", "\(root)/keys/\(provider)", token, body: ["key": key])
    }

    static func testKey(provider: String, token: String) async throws -> OutsideCheckState {
        try await read("POST", "\(root)/keys/\(provider)/test", token)
    }

    static func removeKey(provider: String, token: String) async throws -> OutsideCheckState {
        try await read("DELETE", "\(root)/keys/\(provider)", token)
    }

    private static func read(_ method: String, _ path: String, _ token: String, body: [String: Any]? = nil) async throws -> OutsideCheckState {
        let data = try await VoiceAPI.checked(method, path, token: token, body: body.map { try JSONSerialization.data(withJSONObject: $0) })
        guard let state = OutsideCheckState.parse(data) else { throw NuphosAPI.Failure.invalidResponse }
        return state
    }
}
