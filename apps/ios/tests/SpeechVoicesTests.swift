import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private func data(_ text: String) -> Data { Data(text.utf8) }

@main
enum SpeechVoicesTests {
    static func main() {
        let openai = #"{"models":["gpt-4o-mini-tts"],"voices":["marin","cedar"],"chosen":{"model":"gpt-4o-mini-tts","voice":"cedar"}}"#
        let xai = #"{"models":[],"voices":["eve","ara"],"chosen":{"model":null,"voice":"eve"}}"#
        let offers = SpeechVoices.parse(data(#"{"voices":{"openai":\#(openai),"xai":\#(xai),"elevenlabs":{"voices":1}}}"#))
        check(offers?["openai"] == SpeechVoiceOffer(models: ["gpt-4o-mini-tts"], voices: ["marin", "cedar"],
                                                    chosen: SpeechChoice(model: "gpt-4o-mini-tts", voice: "cedar")), "OpenAI is read with its choice")
        check(offers?["xai"]?.chosen == SpeechChoice(model: nil, voice: "eve"), "a provider without models has none")
        check(offers?.count == 2, "a provider this app does not know is left out")
        check(SpeechVoices.parse(data(#"{"voices":{}}"#))?.isEmpty == true, "no provider offered is an empty answer")

        for broken in [
            "<html>",
            #"{"voices":[]}"#,
            #"{"voices":{"xai":{"models":[],"voices":[],"chosen":{"model":null,"voice":"eve"}}}}"#,
            #"{"voices":{"xai":{"models":"none","voices":["eve"],"chosen":{"model":null,"voice":"eve"}}}}"#,
            #"{"voices":{"xai":{"models":[],"voices":["eve"],"chosen":{"voice":""}}}}"#,
            #"{"voices":{"openai":{"models":["m"],"voices":["v"],"chosen":{"model":4,"voice":"v"}}}}"#,
        ] {
            check(SpeechVoices.parse(data(broken)) == nil, "a broken answer is refused: \(broken)")
        }
        check(SpeechVoices.parseChoice(data(#"{"chosen":{"model":null,"voice":"ara"}}"#)) == SpeechChoice(model: nil, voice: "ara"),
              "a saved choice is read as the server confirms it")
        check(SpeechVoices.parseChoice(data(#"{"chosen":{"model":null}}"#)) == nil, "a choice without a voice is not an answer")
        check(SpeechVoices.label("marin") == "Marin", "voice names read with a capital")

        let older = #"{"voice":{"version":1,"call":[],"keys":["xai"],"realtime":[],"tts":["xai"],"stt":[],"limits":{"maxCallSeconds":1800,"silenceSeconds":60}}}"#
        check((try? VoiceCapabilities.read(data(older)))??.speechVoices == [], "an older server offers no choice")
        let newer = older.replacingOccurrences(of: #""stt":[]"#, with: #""stt":[],"speechVoices":["xai","elevenlabs"]"#)
        check((try? VoiceCapabilities.read(data(newer)))??.speechVoices == ["xai"], "the choice is offered where the server says")
        check((try? VoiceCapabilities.read(data(newer)))??.forOrigin(URL(string: "http://example.test")!).speechVoices == [],
              "a plain HTTP server offers no choice")
        let json = SpeechChoice(model: nil, voice: "leo").json
        check(json["model"] is NSNull && json["voice"] as? String == "leo", "a choice without a model is sent as null")
        print("SpeechVoicesTests: ok")
    }
}
