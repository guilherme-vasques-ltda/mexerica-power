import Foundation

/// What a key test says: the key works, the provider refused it, or why there was no verdict.
/// Only the server's error code is read, never the provider's own answer.
struct VoiceKeyTest: Equatable {
    let ok: Bool
    let text: String

    init(_ key: VoiceKey) {
        ok = key.working
        text = key.working ? String(localized: "This key works.") : String(localized: "The provider did not accept this key.")
    }

    init(failure: Error) {
        ok = false
        let known: Set<String> = ["voice_key_invalid", "voice_key_checks_limited", "voice_provider_limited", "voice_provider_unreachable"]
        if let refused = failure as? VoiceAPI.Refused, let code = refused.code, known.contains(code) {
            text = refused.localizedDescription
        } else {
            text = String(localized: "Could not test the key. Try again.")
        }
    }
}
