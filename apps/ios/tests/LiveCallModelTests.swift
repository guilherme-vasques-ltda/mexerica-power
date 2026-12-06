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
        let google = VoiceKey(provider: "google", last4: "GGGG", working: true)
        check(LiveCallModel.providers(offer: offer, keys: [working, google]) == ["openai", "google"], "Gemini calls like OpenAI when offered with a key")
        check(LiveCallModel.providers(offer: offer, keys: [VoiceKey(provider: "google", last4: "GGGG", working: false)]).isEmpty,
              "a Gemini key that stopped working offers no call")
        let openaiOnly = VoiceCapabilities(call: ["realtime"], keys: ["openai", "google"], realtime: ["openai", "xai"], tts: [], stt: [],
                                           maxCallSeconds: 1800, silenceSeconds: 60)
        check(LiveCallModel.providers(offer: openaiOnly, keys: [working, google, VoiceKey(provider: "xai", last4: "XXXX", working: true)]) == ["openai"],
              "a provider the server does not offer, or this app cannot call, is never shown")
        check(LiveCallModel.providers(offer: offer, keys: [VoiceKey(provider: "openai", last4: "WXYZ", working: false)]).isEmpty,
              "a key that stopped working offers no call")
        check(LiveCallModel.providers(offer: nil, keys: [working]).isEmpty, "an older server offers no call")
        let noCall = VoiceCapabilities(call: [], keys: ["openai"], realtime: ["openai"], tts: [], stt: [], maxCallSeconds: 1, silenceSeconds: 1)
        check(LiveCallModel.providers(offer: noCall, keys: [working]).isEmpty, "live calls must be announced")
        let noRealtime = VoiceCapabilities(call: ["realtime"], keys: ["openai"], realtime: [], tts: [], stt: [], maxCallSeconds: 1, silenceSeconds: 1)
        check(LiveCallModel.providers(offer: noRealtime, keys: [working]).isEmpty, "no live provider, no call")

        // Options and the saved model.
        let options = LiveCallOptions.parse(Data("""
        {"options":{"provider":"openai","models":["gpt-live-1.1","gpt-live-1"],"defaultModel":"gpt-live-1.1","voices":["marin","cedar"],"defaultVoice":"marin"}}
        """.utf8))
        check(options?.models == ["gpt-live-1.1", "gpt-live-1"] && options?.defaultVoice == "marin", "options decode")
        check(options?.model(saved: "gpt-live-1") == "gpt-live-1", "a saved model still offered is kept")
        check(options?.model(saved: "gpt-realtime") == "gpt-live-1.1", "a saved model no longer offered falls back to the default")
        check(options?.model(saved: nil) == "gpt-live-1.1", "no choice uses the default")
        check(options?.voice(saved: "cedar") == "cedar" && options?.voice(saved: "gone") == "marin", "voices fall back the same way")
        check(LiveCallModel.pick(saved: nil, offered: ["a", "b"], fallback: "z") == "a", "a default not offered takes the first")
        check(LiveCallOptions.parse(Data(#"{"options":{"provider":"openai","models":[],"defaultModel":"x","voices":["a"],"defaultVoice":"a"}}"#.utf8)) == nil,
              "no models is not an answer")
        check(LiveCallOptions.parse(Data(#"{"options":{"provider":"openai","models":["m",3],"defaultModel":"m","voices":["a"],"defaultVoice":"a"}}"#.utf8)) == nil,
              "a broken list is refused")
        check(LiveCallOptions.parse(Data("{}".utf8)) == nil, "an empty answer is refused")
        let voices = ["marin", "cedar", "alloy", "ash", "ballad", "coral", "echo", "sage", "shimmer", "verse", "pearl", "quartz", "ripple",
                      "halo", "vesper", "willow", "stone", "gleam", "meridian", "bossa", "tempo", "beacon", "delta", "cinder", "calandria",
                      "compas", "hornero", "luciernaga", "destello", "nuri", "juni", "flitz", "brise", "sillage", "nira", "harema", "shida", "noeul"]
        let all = LiveCallOptions.parse(try! JSONSerialization.data(withJSONObject: ["options": [
            "provider": "openai", "models": ["gpt-live-1.1"], "defaultModel": "gpt-live-1.1", "voices": voices, "defaultVoice": "marin",
        ]]))
        check(voices.count == 38 && all?.voices == voices && all?.voice(saved: nil) == "marin", "all 38 GPT-Live voices are listed, marin by default")
        let gemini = LiveCallOptions.parse(Data(#"{"options":{"provider":"google","models":["gemini-4-live","gemini-3.8-live"],"defaultModel":"gemini-4-live","voices":["Zephyr","Kore","Puck"],"defaultVoice":"Kore"}}"#.utf8))
        check(gemini?.model(saved: nil) == "gemini-4-live" && gemini?.voice(saved: nil) == "Kore", "Gemini takes the model and voice the server picks")
        check(LiveCallModel.note(provider: "openai") == "Actions you ask for by voice also use an OpenAI text model, billed to this same key.",
              "an OpenAI call says its actions also bill a text model")
        check(LiveCallModel.note(provider: "google")?.hasPrefix("If your key is on the free tier") == true, "a Gemini call always shows the free-tier note")
        check(LiveCallModel.note(provider: "xai") == nil && LiveCallModel.note(provider: nil) == nil, "no other provider has a note")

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
        check(LiveCallModel.previewBody(model: "gpt-live-1.1", voice: "cedar", language: "pt-BR")
              == ["model": "gpt-live-1.1", "voice": "cedar", "language": "pt-BR"], "the preview carries the model picked in Settings")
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
