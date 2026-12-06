import Foundation

/// The transcription routes of a Mexerica server, sent the way the voice routes are.
enum TranscriptionAPI {
    private static let base = "agent/mexerica-transcription"
    private static let keyPath = "\(base)/keys/\(TranscriptionCapabilities.provider)"
    private static let providers = [TranscriptionCapabilities.provider]

    /// Nil on an older server (404 or `{}`), where it is off, or when it cannot be read: nothing is shown.
    static func capabilities(token: String?) async -> TranscriptionCapabilities? {
        guard let token, let answer = try? await VoiceAPI.send("GET", "\(base)/capabilities", token: token),
              (200..<300).contains(answer.1) else { return nil }
        return TranscriptionCapabilities.parse(answer.0)
    }

    static func usage(token: String?) async -> TranscriptionUsage? {
        guard let token, let answer = try? await VoiceAPI.send("GET", "\(base)/usage", token: token),
              (200..<300).contains(answer.1) else { return nil }
        return TranscriptionUsage.parse(answer.0)
    }

    /// The saved key, or nil for none. A broken answer throws, so it is never taken for no key.
    static func key(token: String) async throws -> VoiceKey? {
        guard let keys = VoiceKey.parseList(try await VoiceAPI.checked("GET", "\(base)/keys", token: token), providers: providers) else {
            throw NuphosAPI.Failure.invalidResponse
        }
        return keys.first
    }

    /// The key goes to the server once, to be checked and sealed there; it never comes back.
    static func saveKey(_ key: String, token: String) async throws -> VoiceKey {
        let body = try JSONSerialization.data(withJSONObject: ["key": key])
        guard let saved = VoiceKey.parseOne(try await VoiceAPI.checked("PUT", keyPath, token: token, body: body), providers: providers) else {
            throw NuphosAPI.Failure.invalidResponse
        }
        return saved
    }

    static func testKey(token: String) async throws -> VoiceKey {
        guard let tested = VoiceKey.parseOne(try await VoiceAPI.checked("POST", "\(keyPath)/test", token: token), providers: providers) else {
            throw NuphosAPI.Failure.invalidResponse
        }
        return tested
    }

    static func removeKey(token: String) async throws {
        _ = try await VoiceAPI.checked("DELETE", keyPath, token: token, expect: 204)
    }

    /// A failure in the app's language, never a route or a code.
    static func message(for error: Error) -> String {
        guard let refused = error as? VoiceAPI.Refused else { return error.localizedDescription }
        if refused.code == "voice_insecure_server" { return refused.localizedDescription }
        return TranscriptionText.refusal(refused.code) ?? TranscriptionText.refusal("transcription_provider_unreachable")!
    }
}

extension VoiceKeyTest {
    init(transcriptionFailure error: Error) {
        ok = false
        text = TranscriptionAPI.message(for: error)
    }
}
