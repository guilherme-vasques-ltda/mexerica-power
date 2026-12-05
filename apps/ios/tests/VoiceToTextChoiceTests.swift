import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

@main
enum VoiceToTextChoiceTests {
    static func main() {
        let offered = VoiceCapabilities(call: [], keys: ["openai", "google", "xai"], realtime: [], tts: [], stt: ["openai", "google"],
                                        maxCallSeconds: 1800, silenceSeconds: 60)
        let openai = VoiceKey(provider: "openai", last4: "WXYZ", working: true)
        check(VoiceToTextChoice.provider(chosen: "openai", offered: offered, keys: [openai]) == "openai", "a chosen provider with a working key transcribes")
        let google = VoiceKey(provider: "google", last4: "ABCD", working: true)
        check(VoiceToTextChoice.provider(chosen: "google", offered: offered, keys: [openai, google]) == "google", "the pick wins among working keys")
        check(VoiceToTextChoice.provider(chosen: nil, offered: offered, keys: [google, openai]) == "openai", "until picked, the first working key in the offer")
        check(VoiceToTextChoice.provider(chosen: "xai", offered: offered, keys: [VoiceKey(provider: "xai", last4: "ABCD", working: true), google]) == "google",
              "a provider the server does not transcribe with gives way to a working key")
        check(VoiceToTextChoice.provider(chosen: VoiceToTextChoice.server, offered: offered, keys: [openai]) == nil, "the server's dictation stays when chosen")
        check(VoiceToTextChoice.provider(chosen: nil, offered: offered, keys: [VoiceKey(provider: "xai", last4: "ABCD", working: true)]) == nil,
              "no key the server transcribes with keeps the server's dictation")
        check(VoiceToTextChoice.provider(chosen: "google", offered: offered, keys: [VoiceKey(provider: "google", last4: "ABCD", working: false)]) == nil,
              "a key that stopped working falls back to the server")
        check(VoiceToTextChoice.provider(chosen: "openai", offered: nil, keys: [openai]) == nil, "no voice on the server, no provider")
        check(VoiceToTextChoice.provider(chosen: "openai", offered: offered.forOrigin(URL(string: "http://api.example.test")!), keys: [openai]) == nil,
              "a plain-HTTP server never gets a recording for a provider")

        check(VoiceToTextChoice.transcript(Data("{\"text\":\" Olá, tudo bem? \",\"language\":\"pt\"}".utf8)) == "Olá, tudo bem?", "the server's text, trimmed")
        check(VoiceToTextChoice.transcript(Data("{\"language\":\"pt\"}".utf8)) == nil, "an answer without text is refused")
        check(VoiceToTextChoice.transcript(Data("<html>".utf8)) == nil, "a proxy page is refused")

        let form = String(decoding: VoiceToTextChoice.form(boundary: "B", provider: "openai", prompt: "Mexerica", audio: Data([0, 1])), as: UTF8.self)
        check(form.hasPrefix("--B\r\nContent-Disposition: form-data; name=\"provider\"\r\n\r\nopenai\r\n"), "the provider leads the form: \(form)")
        check(form.contains("name=\"prompt\"\r\n\r\nMexerica\r\n"), "the prompt goes along")
        check(form.contains("filename=\"dictation.m4a\"\r\nContent-Type: audio/mp4\r\n\r\n"), "the recording is sent as audio")
        check(form.hasSuffix("\r\n--B--\r\n"), "the form is closed")
        let bare = String(decoding: VoiceToTextChoice.form(boundary: "B", provider: "openai", prompt: "", audio: Data()), as: UTF8.self)
        check(!bare.contains("name=\"prompt\""), "an empty prompt is left out")
        print("VoiceToTextChoiceTests passed")
    }
}
