import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private func json(_ text: String) -> JSONValue {
    (try? JSONDecoder().decode(JSONValue.self, from: Data(text.utf8))) ?? .null
}

/// What the server says of a live call's part in a chat, read by a new app from a new server and
/// from an older one, and by this app from a server that says more than it knows.
@main
enum VoiceMarkTests {
    static func main() throws {
        // The mark on a message: two labels, and never the provider's name or what was proven.
        let spoken = MexericaVoiceMark(metadata: json(#"{"version":1,"voice":{"provider":"openai","proven":true}}"#))
        check(spoken == .spoken && spoken?.label == "Sent by voice", "a request said in a call reads Sent by voice")
        check(MexericaVoiceMark(metadata: json(#"{"voice":{"provider":"google","proven":false}}"#)) == .spoken,
              "an unproven request reads the same: proven is never shown")
        check(MexericaVoiceMark(metadata: json(#"{"voice":{"provider":"a-provider-of-tomorrow","proven":true,"more":[1]}}"#)) == .spoken,
              "a provider and a field this app does not know still read Sent by voice")
        let delegated = MexericaVoiceMark(metadata: json(#"{"voice":{"provider":"delegated","proven":false}}"#))
        check(delegated == .delegated && delegated?.label == "Source: call", "handed-over work reads Source: call")
        check(MexericaVoiceMark(metadata: json(#"{"voice":{"provider":"delegated","proven":true}}"#)) == .delegated,
              "handed-over work is never the person's own words, whatever proven says")
        for label in [MexericaVoiceMark.spoken.label, MexericaVoiceMark.delegated.label] {
            for hidden in ["openai", "google", "delegated", "proven", "true", "false"] {
                check(!label.lowercased().contains(hidden), "the label never names \(hidden)")
            }
        }
        // An older server sends no mark; an incomplete or misshapen one is the same as none.
        for none in [#"{"version":1,"sender":{"displayName":"Ana"}}"#, #"{"voice":null}"#, #"{"voice":"openai"}"#, #"{"voice":[]}"#, #"{"voice":{}}"#,
                     #"{"voice":{"provider":"openai"}}"#, #"{"voice":{"proven":true}}"#, #"{"voice":{"provider":7,"proven":true}}"#,
                     #"{"voice":{"provider":"openai","proven":"true"}}"#, #"{"voice":{"provider":"delegated","proven":1}}"#,
                     #"{"voice":{"provider":null,"proven":false}}"#, #"[]"#, #""voice""#] {
            check(MexericaVoiceMark(metadata: json(none)) == nil, "no mark in \(none)")
        }
        check(MexericaVoiceMark(metadata: nil) == nil, "a message without metadata has no mark")

        // The Full Access switch: an older server's answer reads as it always did.
        func read(_ text: String) -> MexericaVoiceSwitch? { try? MexericaVoiceSwitch.parse(Data(text.utf8)) }
        check(read(#"{"enabled":true,"bypass":true}"#) == MexericaVoiceSwitch(bypass: true, suspension: nil), "on, as before")
        check(read(#"{"enabled":true,"bypass":false}"#) == MexericaVoiceSwitch(bypass: false, suspension: nil), "off, as before")
        check(read(#"{"enabled":true}"#) == MexericaVoiceSwitch(bypass: false, suspension: nil), "no bypass is off, as before")
        check(read("not json") == nil, "an answer that is not JSON is no answer, as before")
        // A new server: the switch is on and held. Only resume says that typing lifts it.
        func held(_ suspended: String) -> MexericaVoiceSwitch? { read("{\"enabled\":true,\"bypass\":false,\"suspended\":\(suspended)}") }
        let type = "Full Access is suspended by a voice request. Type a new request to resume."
        let afterTask = "Full Access is suspended by a voice request. When the task finishes, type a new request to resume."
        let neutral = "Full Access is suspended by a voice request."
        let suspended = held(#"{"by":"voice","waiting":false,"resume":"type"}"#)
        check(suspended == MexericaVoiceSwitch(bypass: false, suspension: MexericaVoiceSuspension(resume: .type)), "suspended: held, and not in effect")
        check(suspended?.shown == true && suspended?.bypass == false, "a held switch is drawn on, and what a first message or a copy reads stays Auto Mode")
        check(held(#"{"by":"voice","waiting":false,"resume":"type"}"#)?.suspension?.notice == type, "typing resumes: the line says so")
        check(held(#"{"by":"voice","waiting":true,"resume":"type","since":"2026-12-14"}"#)?.suspension?.notice == afterTask,
              "typing resumes after the work: the line says so, and an unknown field is ignored")
        check(held(#"{"by":"voice","resume":"type"}"#)?.suspension?.notice == type, "no waiting is false")
        // Without resume, or with one this app does not know, the line neither tells to type nor promises resuming.
        for unknown in [#"{"by":"voice","waiting":false}"#, #"{"by":"voice","waiting":true}"#, #"{"by":"voice"}"#,
                        #"{"by":"voice","waiting":false,"resume":"wait"}"#, #"{"by":"voice","waiting":true,"resume":"TYPE"}"#,
                        #"{"by":"voice","waiting":false,"resume":true}"#, #"{"by":"voice","waiting":false,"resume":null}"#,
                        #"{"by":"voice","waiting":false,"resume":["type"]}"#, #"{"by":"voice","waiting":"no","resume":"type"}"#,
                        #"{"by":"voice","waiting":0,"resume":"type"}"#, #"{"by":"voice","waiting":null,"resume":"type"}"#] {
            let read = held(unknown)
            check(read == MexericaVoiceSwitch(bypass: false, suspension: MexericaVoiceSuspension(resume: .unknown)) && read?.shown == true, "held, nothing promised: \(unknown)")
            check(read?.suspension?.notice == neutral, "the neutral line: \(unknown)")
        }
        check(!neutral.lowercased().contains("type") && !neutral.lowercased().contains("resume"), "the neutral line tells nothing to do")
        // Anything else says nothing new and leaves the switch as bypass says.
        for ignored in [#""suspended":{"by":"schedule","waiting":false,"resume":"type"}"#, #""suspended":{"waiting":false,"resume":"type"}"#,
                        #""suspended":{"by":7,"resume":"type"}"#, #""suspended":true"#, #""suspended":null"#, #""suspended":"voice""#,
                        #""suspended":[{"by":"voice","waiting":false,"resume":"type"}]"#, #""paused":{"by":"voice","waiting":false,"resume":"type"}"#] {
            check(read("{\"enabled\":true,\"bypass\":false,\(ignored)}") == MexericaVoiceSwitch(bypass: false, suspension: nil), "ignored: \(ignored)")
            check(read("{\"enabled\":true,\"bypass\":true,\(ignored)}") == MexericaVoiceSwitch(bypass: true, suspension: nil), "ignored with the switch in effect: \(ignored)")
        }
        check(read(#"{"enabled":true,"bypass":true,"suspended":{"by":"voice","waiting":false,"resume":"type"}}"#) == MexericaVoiceSwitch(bypass: true, suspension: nil),
              "Full Access in effect is not called suspended")

        // Drawn is not in effect: without a suspension the two are the same, as before.
        check(read(#"{"enabled":true,"bypass":true}"#)?.shown == true && read(#"{"enabled":true,"bypass":false}"#)?.shown == false, "not held: drawn as in effect")
        check(read(#"{"enabled":true,"bypass":false,"suspended":{"by":"schedule"}}"#)?.shown == false, "an unknown hold draws nothing on")
        // The selector: a held switch can be turned off and never turned "on"; not held, only a change is sent, as before.
        func sent(_ on: Bool, bypass: Bool, suspended: Bool, empty: Bool = false) -> Bool? {
            MexericaVoiceSwitch.sent(picking: on, bypass: bypass, suspended: suspended, empty: empty)
        }
        check(sent(false, bypass: false, suspended: true) == false, "held: picking Auto Mode sends the switch off")
        check(sent(true, bypass: false, suspended: true) == nil, "held: picking Full Access sends nothing")
        check(sent(true, bypass: false, suspended: false) == true && sent(false, bypass: true, suspended: false) == false, "not held: a change is sent, as before")
        check(sent(true, bypass: true, suspended: false) == nil && sent(false, bypass: false, suspended: false) == nil, "not held: the same mode sends nothing, as before")
        // A chat the server keeps, held and with no message yet: turning it off is sent all the same.
        check(sent(false, bypass: false, suspended: true, empty: true) == false, "held and empty: picking Auto Mode still sends the switch off")
        check(sent(true, bypass: false, suspended: true, empty: true) == nil, "held and empty: picking Full Access sends nothing")
        // A chat only this device has (no message, no suspension): nothing is sent, as before; its mode goes with its first message.
        for on in [true, false] {
            for bypass in [true, false] {
                check(sent(on, bypass: bypass, suspended: false, empty: true) == nil, "new here: nothing sent picking \(on) over \(bypass)")
            }
        }

        // A voice request that did not run: only the code this app knows changes the line.
        check(MexericaVoiceRefusal.text(code: "voice_engine_closed") == "This voice request was not run. Type the request in the app.", "the known code has its line")
        for code in [nil, "", "voice_engine_open", "VOICE_ENGINE_CLOSED", "timeout"] as [String?] {
            check(MexericaVoiceRefusal.text(code: code) == nil, "no code, or one this app does not know, keeps today's line: \(code ?? "nil")")
        }

        // Every line is in the catalog in each of its languages, and in Portuguese as it was written.
        let portuguese = [
            "Sent by voice": "Enviado por voz",
            "Source: call": "Origem: ligação",
            "Full Access is suspended by a voice request.": "Acesso total suspenso por um pedido de voz.",
            "Full Access is suspended by a voice request. Type a new request to resume.":
                "Acesso total suspenso por um pedido de voz. Digite um novo pedido para retomar.",
            "Full Access is suspended by a voice request. When the task finishes, type a new request to resume.":
                "Acesso total suspenso por um pedido de voz. Quando o trabalho terminar, digite um novo pedido para retomar.",
            "This voice request was not run. Type the request in the app.": "Este pedido de voz não foi executado. Digite o pedido no app.",
        ]
        let catalog = try JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1]))) as? [String: Any]
        let strings = catalog?["strings"] as? [String: [String: Any]] ?? [:]
        var languages = Set<String>()
        for entry in strings.values { languages.formUnion((entry["localizations"] as? [String: Any] ?? [:]).keys) }
        languages.remove("en")
        check(languages.count >= 9, "the catalog's languages are read")
        func value(_ key: String, _ language: String) -> String? {
            let locale = (strings[key]?["localizations"] as? [String: Any])?[language] as? [String: Any]
            return (locale?["stringUnit"] as? [String: Any])?["value"] as? String
        }
        for (key, text) in portuguese {
            check(value(key, "pt-BR") == text, "\(key) in Portuguese")
            for language in languages {
                check(value(key, language)?.isEmpty == false, "\(key) in \(language)")
            }
        }
        print("Voice mark tests passed")
    }
}
