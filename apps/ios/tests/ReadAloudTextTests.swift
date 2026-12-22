import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

@main
enum ReadAloudTextTests {
    static func main() {
        let offered = VoiceCapabilities(call: [], keys: ["openai", "google", "xai"], realtime: [], tts: ["openai", "google"], stt: [],
                                        maxCallSeconds: 1800, silenceSeconds: 60)
        let openai = VoiceKey(provider: "openai", last4: "WXYZ", working: true)
        check(ReadAloudText.voice(chosen: "openai", offered: offered, keys: [openai]) == "openai", "a chosen provider with a working key reads")
        check(ReadAloudText.voice(chosen: "device", offered: offered, keys: [openai]) == "device", "the phone's voice stays when chosen")
        check(ReadAloudText.voice(chosen: "xai", offered: offered, keys: [VoiceKey(provider: "xai", last4: "ABCD", working: true)]) == "device",
              "a provider the server does not read with falls back to the phone")
        check(ReadAloudText.voice(chosen: "google", offered: offered, keys: [VoiceKey(provider: "google", last4: "ABCD", working: false)]) == "device",
              "a key that stopped working falls back to the phone")
        check(ReadAloudText.voice(chosen: "openai", offered: nil, keys: [openai]) == "device", "no voice on the server, no provider")
        let ended = VoiceCapabilities(call: [], keys: ["openai", "google", "xai"], realtime: [], tts: ["google"], stt: [],
                                      maxCallSeconds: 1800, silenceSeconds: 60)
        check(ReadAloudText.voice(chosen: "openai", offered: ended, keys: [openai]) == "device",
              "a saved provider the server stops offering, as OpenAI from 6 January 2027, reads with the phone")
        let phoneOnly = VoiceCapabilities(call: [], keys: ["openai", "google", "xai"], realtime: [], tts: [], stt: [],
                                          maxCallSeconds: 1800, silenceSeconds: 60)
        for provider in ["openai", "google", "xai"] {
            check(ReadAloudText.voice(chosen: provider, offered: phoneOnly, keys: [VoiceKey(provider: provider, last4: "ABCD", working: true)]) == "device",
                  "a server that reads with no provider leaves only the phone: \(provider)")
        }
        check(ReadAloudText.goesOnWithDevice(code: "not_found", preview: false), "a refused reply goes on with the phone")
        check(!ReadAloudText.goesOnWithDevice(code: "not_found", preview: true), "a refused preview keeps its voice")
        check(!ReadAloudText.goesOnWithDevice(code: "voice_key_invalid", preview: false), "other refusals still fail")
        check(!ReadAloudText.goesOnWithDevice(code: nil, preview: false), "an unknown failure still fails")

        let heard = ReadAloudText.speakable("## Pronto\n\nVeja [o PR](https://example.test/1) e rode `bun test`:\n\n```sh\nbun test\n```\n\n- **feito**")
        check(heard == "Pronto\nVeja o PR e rode bun test:\nfeito", "code and link targets are left out: \(heard)")

        check(ReadAloudText.speakable("Copiei ~/a e~/b, de ~3 GB a~5 GB.") == "Copiei ~/a e~/b, de ~3 GB a~5 GB.", "a lone tilde is kept")
        check(ReadAloudText.speakable("**~3 GB** e ~~antigo~~, **~~fim~~**") == "~3 GB e antigo, fim", "only the marks of a pair are dropped")
        check(ReadAloudText.speakable("~~~sh\necho oi\n~~~").isEmpty, "code fenced with tildes is never heard")
        check(ReadAloudText.speakable("Antes\n````md\n```\ndentro\n```\n````\nDepois") == "Antes\nDepois", "a longer fence holds shorter ones")
        check(ReadAloudText.speakable("Veja:\n```ts\nconst a = 1") == "Veja:", "a fence left open runs to the end")
        check(ReadAloudText.speakable("    const x = 1;").isEmpty, "indented code is never heard")
        check(ReadAloudText.speakable("Texto\n\n    código\n\nDepois") == "Texto\nDepois", "indented code between prose is left out")
        check(ReadAloudText.speakable("> ~~~sh\n> echo oi\n> ~~~").isEmpty, "code inside a quote is never heard")

        let text = String(repeating: "Uma frase curta. ", count: 400)
        let parts = ReadAloudText.chunks(text, size: 1000)
        check(parts.allSatisfy { $0.count <= 1000 && $0.hasSuffix(".") }, "parts fit and end at a sentence")
        check(parts.joined(separator: " ") == text.trimmingCharacters(in: .whitespaces), "nothing is lost between parts")
        let emoji = ReadAloudText.chunks(String(repeating: "😀", count: 2001), size: 2000)
        check(emoji.allSatisfy { $0.utf16.count <= 2000 } && emoji.joined() == String(repeating: "😀", count: 2001),
              "parts fit the server's UTF-16 limit without splitting a character")
        let marks = "e" + String(repeating: "\u{301}", count: 30)
        let cut = ReadAloudText.chunks(marks, size: 10)
        check(cut.allSatisfy { $0.utf16.count <= 10 } && cut.joined().unicodeScalars.count == marks.unicodeScalars.count,
              "a character longer than a part is cut by its scalars, losing nothing")
        print("read-aloud text tests passed")
    }
}
