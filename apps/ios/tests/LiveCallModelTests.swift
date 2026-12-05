import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private func object(_ text: String) -> [String: Any] {
    (try? JSONSerialization.jsonObject(with: Data(text.utf8))) as? [String: Any] ?? [:]
}

@main
enum LiveCallModelTests {
    static func main() {
        // Who sees the live call settings.
        let offer = VoiceCapabilities(call: ["realtime"], keys: ["openai", "google"], realtime: ["openai", "google"], tts: [], stt: [],
                                      maxCallSeconds: 1800, silenceSeconds: 60)
        let working = VoiceKey(provider: "openai", last4: "WXYZ", working: true)
        check(LiveCallModel.providers(offer: offer, keys: [working]) == ["openai"], "a provider with a working key calls")
        check(LiveCallModel.providers(offer: offer, keys: [VoiceKey(provider: "openai", last4: "WXYZ", working: false)]).isEmpty,
              "a key that stopped working offers no call")
        check(LiveCallModel.providers(offer: nil, keys: [working]).isEmpty, "an older server offers no call")
        let noCall = VoiceCapabilities(call: [], keys: ["openai"], realtime: ["openai"], tts: [], stt: [], maxCallSeconds: 1, silenceSeconds: 1)
        check(LiveCallModel.providers(offer: noCall, keys: [working]).isEmpty, "live calls must be announced")
        let noRealtime = VoiceCapabilities(call: ["realtime"], keys: ["openai"], realtime: [], tts: [], stt: [], maxCallSeconds: 1, silenceSeconds: 1)
        check(LiveCallModel.providers(offer: noRealtime, keys: [working]).isEmpty, "no live provider, no call")

        // Options and the saved model.
        let options = LiveCallOptions.parse(Data("""
        {"options":{"provider":"openai","models":["gpt-realtime-2","gpt-realtime"],"defaultModel":"gpt-realtime-2","voices":["marin","cedar"],"defaultVoice":"marin"}}
        """.utf8))
        check(options?.models == ["gpt-realtime-2", "gpt-realtime"] && options?.defaultVoice == "marin", "options decode")
        check(options?.model(saved: "gpt-realtime") == "gpt-realtime", "a saved model still offered is kept")
        check(options?.model(saved: "gpt-old") == "gpt-realtime-2", "a saved model no longer offered falls back to the default")
        check(options?.model(saved: nil) == "gpt-realtime-2", "no choice uses the default")
        check(options?.voice(saved: "cedar") == "cedar" && options?.voice(saved: "gone") == "marin", "voices fall back the same way")
        check(LiveCallModel.pick(saved: nil, offered: ["a", "b"], fallback: "z") == "a", "a default not offered takes the first")
        check(LiveCallOptions.parse(Data(#"{"options":{"provider":"openai","models":[],"defaultModel":"x","voices":["a"],"defaultVoice":"a"}}"#.utf8)) == nil,
              "no models is not an answer")
        check(LiveCallOptions.parse(Data(#"{"options":{"provider":"openai","models":["m",3],"defaultModel":"m","voices":["a"],"defaultVoice":"a"}}"#.utf8)) == nil,
              "a broken list is refused")
        check(LiveCallOptions.parse(Data("{}".utf8)) == nil, "an empty answer is refused")

        // A saved or removed key reads the options again, even for the same provider.
        let oldKey = VoiceKey(provider: "openai", last4: "AAAA", working: true)
        let newKey = VoiceKey(provider: "openai", last4: "BBBB", working: true)
        check(LiveCallModel.optionsLoad(provider: "openai", keys: [oldKey]) != LiveCallModel.optionsLoad(provider: "openai", keys: [newKey]),
              "another key for the same provider reads its own models")
        check(LiveCallModel.optionsLoad(provider: "openai", keys: [oldKey]) != LiveCallModel.optionsLoad(provider: "openai", keys: []),
              "a removed key reads the options again")
        check(LiveCallModel.optionsLoad(provider: "openai", keys: [oldKey, VoiceKey(provider: "google", last4: "CCCC", working: true)])
              == LiveCallModel.optionsLoad(provider: "openai", keys: [oldKey]), "another provider's key changes nothing")
        let saved = #"{"key":{"provider":"openai","last4":"WXYZ","status":"ok","checkedAt":"2026-12-05T12:00:00.000Z"}}"#
        let first = VoiceKey.parseOne(Data(saved.utf8))
        let again = VoiceKey.parseOne(Data(saved.replacingOccurrences(of: "12:00:00", with: "12:05:00").utf8))
        check(first != nil && again != nil
              && LiveCallModel.optionsLoad(provider: "openai", keys: [first!]) != LiveCallModel.optionsLoad(provider: "openai", keys: [again!]),
              "the same key saved again, or another with the same last four, reads the options again")

        // Request bodies.
        check(LiveCallModel.previewBody(model: "gpt-realtime-2", voice: "cedar", language: "pt-BR")
              == ["model": "gpt-realtime-2", "voice": "cedar", "language": "pt-BR"], "the preview carries the model picked in Settings")
        check(LiveCallModel.previewBody(model: nil, voice: "cedar", language: "en") == ["voice": "cedar", "language": "en"],
              "a preview without a model still works on the older contract")

        // Refusals: by code only.
        let refused = LiveCallRefusal.parse(Data(#"{"error":{"code":"voice_model_unavailable","message":"sk-secret leaked"}}"#.utf8), status: 409)
        check(refused.code == "voice_model_unavailable", "the refusal is read by its code")
        check(refused.errorDescription?.contains("sk-") == false, "the server's text is never shown")
        for code in ["voice_key_missing", "voice_key_invalid", "voice_voice_unavailable", "voice_calls_limited", "voice_provider_limited",
                     "voice_provider_unreachable", "voice_no_realtime_model", "not_found", "ai_consent_required"] {
            check(!(LiveCallRefusal(code: code).errorDescription ?? "").isEmpty, "\(code) has its own text")
        }
        check(LiveCallRefusal.parse(Data("<html>".utf8), status: 502).code == nil, "a page that is not JSON has no code")
        let deleting = LiveCallRefusal.parse(Data(#"{"error":{"code":"account_deletion_pending","message":"This account is being deleted"}}"#.utf8), status: 409)
        check(deleting.status == 409 && deleting.code == "account_deletion_pending", "a 409 for an account being deleted is read by its code")
        check(deleting.errorDescription == "Voice cannot be used while this account is being deleted.",
              "an account being deleted is told voice cannot be used, never to try again")
        print("live-call-model-tests: ok")
    }
}
