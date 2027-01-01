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
        check(VoiceToTextChoice.provider(chosen: "xai", offered: offered, keys: [VoiceKey(provider: "xai", last4: "ABCD", working: true), google]) == nil,
              "a picked provider the server does not transcribe with is never swapped for another key")
        check(VoiceToTextChoice.lost(chosen: "xai", offered: offered, keys: [VoiceKey(provider: "xai", last4: "ABCD", working: true), google]),
              "a picked provider the server dropped refuses dictation")
        check(VoiceToTextChoice.lost(chosen: "openai", offered: offered, keys: [VoiceKey(provider: "openai", last4: "WXYZ", working: false), google]),
              "a picked provider whose key broke refuses dictation")
        check(VoiceToTextChoice.provider(chosen: "openai", offered: offered, keys: [VoiceKey(provider: "openai", last4: "WXYZ", working: false), google]) == nil,
              "a picked provider whose key broke is never swapped for another key")
        check(!VoiceToTextChoice.lost(chosen: "openai", offered: offered, keys: [openai]), "a working pick is not lost")
        check(!VoiceToTextChoice.lost(chosen: nil, offered: offered, keys: []), "no pick is never lost")
        check(!VoiceToTextChoice.lost(chosen: VoiceToTextChoice.server, offered: offered, keys: []), "the server's dictation is never lost")
        // {}, 403 and 404 read as no offer (VoiceCapabilitiesTests); an offer without stt has none to send to.
        check(VoiceToTextChoice.lost(chosen: "openai", offered: nil, keys: [openai]), "no offer: a picked provider refuses, never the server's dictation")
        let noStt = VoiceCapabilities(call: [], keys: ["openai", "google", "xai"], realtime: [], tts: [], stt: [],
                                     maxCallSeconds: 1800, silenceSeconds: 60)
        check(VoiceToTextChoice.lost(chosen: "openai", offered: noStt, keys: [openai]), "an offer without stt: a picked provider refuses")
        check(VoiceToTextChoice.lost(chosen: "openai", offered: offered.forOrigin(URL(string: "http://api.example.test")!), keys: [openai]),
              "a plain-HTTP server: a picked provider refuses")
        check(!VoiceToTextChoice.lost(chosen: nil, offered: nil, keys: []), "no pick keeps the standard dictation")
        check(VoiceToTextChoice.provider(chosen: VoiceToTextChoice.server, offered: offered, keys: [openai]) == nil, "the server's dictation stays when chosen")
        check(VoiceToTextChoice.provider(chosen: nil, offered: offered, keys: [VoiceKey(provider: "xai", last4: "ABCD", working: true)]) == nil,
              "no key the server transcribes with keeps the server's dictation")
        check(VoiceToTextChoice.provider(chosen: "google", offered: offered, keys: [VoiceKey(provider: "google", last4: "ABCD", working: false)]) == nil,
              "a picked key that stopped working is not used")
        check(VoiceToTextChoice.provider(chosen: "openai", offered: nil, keys: [openai]) == nil, "no voice on the server, no provider")
        check(VoiceToTextChoice.provider(chosen: "openai", offered: offered.forOrigin(URL(string: "http://api.example.test")!), keys: [openai]) == nil,
              "a plain-HTTP server never gets a recording for a provider")

        check(VoiceToTextChoice.transcript(Data("{\"text\":\" Olá, tudo bem? \",\"language\":\"pt\"}".utf8)) == "Olá, tudo bem?", "the server's text, trimmed")
        check(VoiceToTextChoice.transcript(Data("{\"language\":\"pt\"}".utf8)) == nil, "an answer without text is refused")
        check(VoiceToTextChoice.transcript(Data("<html>".utf8)) == nil, "a proxy page is refused")
        let chinese = VoiceToTextChoice.transcript(Data("{\"text\":\"这里\",\"language\":\"chinese\"}".utf8))
        check(chinese != nil && chinese != "这里" && chinese!.hasPrefix("這"), "Chinese is turned into Traditional characters: \(chinese ?? "nil")")
        check(VoiceToTextChoice.transcript(Data("{\"text\":\"这里\",\"language\":\"ja\"}".utf8)) == "这里", "other languages are left as they are")

        let form = String(decoding: VoiceToTextChoice.form(boundary: "B", provider: "openai", prompt: "Mexerica", audio: Data([0, 1])), as: UTF8.self)
        check(form.hasPrefix("--B\r\nContent-Disposition: form-data; name=\"provider\"\r\n\r\nopenai\r\n"), "the provider leads the form: \(form)")
        check(form.contains("name=\"prompt\"\r\n\r\nMexerica\r\n"), "the prompt goes along")
        check(form.contains("filename=\"dictation.m4a\"\r\nContent-Type: audio/mp4\r\n\r\n"), "the recording is sent as audio")
        check(form.hasSuffix("\r\n--B--\r\n"), "the form is closed")
        let bare = String(decoding: VoiceToTextChoice.form(boundary: "B", provider: "openai", prompt: "", audio: Data()), as: UTF8.self)
        check(!bare.contains("name=\"prompt\""), "an empty prompt is left out")

        let a = VoiceToTextChoice.account(userID: "u1", server: URL(string: "https://a.example/")!)
        let b = VoiceToTextChoice.account(userID: "u1", server: URL(string: "https://b.example:8443")!)
        check(a == "u1@https://a.example" && b == "u1@https://b.example:8443", "a pick belongs to <user>@<server>")
        check(VoiceToTextChoice.account(userID: nil, server: URL(string: "https://a.example")!) == nil, "no user: no account")
        let defaults = UserDefaults(suiteName: "voice-to-text-choice-tests")!
        defaults.removePersistentDomain(forName: "voice-to-text-choice-tests")
        VoiceToTextChoice.choose("google", for: a, in: defaults)
        VoiceToTextChoice.choose(VoiceToTextChoice.server, for: b, in: defaults)
        check(VoiceToTextChoice.chosen(for: b, in: defaults) == VoiceToTextChoice.server, "B keeps its own pick")
        check(VoiceToTextChoice.chosen(for: a, in: defaults) == "google", "A, then B with the same user id, then A: A keeps its pick")
        defaults.removePersistentDomain(forName: "voice-to-text-choice-tests")

        check(VoiceToTextChoice.route(confirmed: false, read: true, chosen: nil, offered: offered, keys: [openai]) == .unconfirmed,
              "a sign-in whose account is not confirmed sends nothing, not even to the server's dictation")
        check(VoiceToTextChoice.route(confirmed: true, read: false, chosen: "openai", offered: nil, keys: []) == .unconfirmed,
              "a pick with an offer not read sends nothing")
        check(VoiceToTextChoice.route(confirmed: true, read: false, chosen: nil, offered: nil, keys: []) == .server, "no pick and no offer: the server's dictation")
        check(VoiceToTextChoice.route(confirmed: true, read: true, chosen: "xai", offered: offered, keys: [openai]) == .lost, "a lost pick refuses")
        check(VoiceToTextChoice.route(confirmed: true, read: true, chosen: "openai", offered: offered, keys: [openai]) == .provider("openai"), "a working pick sends to it")
        let device = VoiceToTextChoice.device
        check(VoiceToTextChoice.provider(chosen: device, offered: offered, keys: [openai]) == nil, "this iPhone is not a provider")
        check(!VoiceToTextChoice.lost(chosen: device, offered: nil, keys: []), "this iPhone is never a lost pick")
        check(VoiceToTextChoice.route(confirmed: true, read: false, chosen: device, offered: nil, keys: []) == .device,
              "this iPhone needs no offer and sends nothing")
        check(VoiceToTextChoice.route(confirmed: true, read: true, chosen: device, offered: offered, keys: [openai]) == .device,
              "this iPhone is never swapped for a provider with a working key")
        check(VoiceToTextChoice.route(confirmed: false, read: true, chosen: device, offered: offered, keys: [openai]) == .unconfirmed,
              "whose pick applies must be known first")
        func same(_ heard: String, _ asked: String) -> Bool {
            VoiceToTextChoice.sameLanguage(Locale(identifier: heard), Locale(identifier: asked))
        }
        check(same("en-US", "en_BR"), "the same language from another region is heard")
        check(same("pt-BR", "pt_BR"), "the language asked for is heard")
        check(same("zh-TW", "zh-Hant_TW"), "a script written out or implied is the same script")
        check(!same("zh-CN", "zh-Hant_TW"), "another script of the same language is not heard")
        check(!same("es-ES", "ca_ES"), "the keyboard's language in place of the iPhone's is not heard")
        check(!same("en-US", "pt_BR"), "another language is not heard")
        // A chat without a team (MEP-198): the server's own dictation is billed per team, so only the person's own key
        // or this iPhone takes the recording; anything else holds the microphone with one sentence.
        check(VoiceToTextChoice.personalHold(offered: offered, confirmed: true, chosen: nil, keys: .read([openai])) == nil, "a working key dictates in a personal chat")
        check(VoiceToTextChoice.personalHold(offered: offered, confirmed: true, chosen: "google", keys: .read([openai, google])) == nil, "the picked key dictates")
        check(VoiceToTextChoice.personalHold(offered: offered, confirmed: true, chosen: nil, keys: .read([])) == .noKey, "no key holds the microphone")
        check(VoiceToTextChoice.personalHold(offered: offered, confirmed: true, chosen: VoiceToTextChoice.server, keys: .read([openai])) == .noKey,
              "standard dictation picked holds the microphone, never the server's own dictation")
        check(VoiceToTextChoice.personalHold(offered: offered, confirmed: true, chosen: "openai", keys: .read([VoiceKey(provider: "openai", last4: "WXYZ", working: false), google])) == .noKey,
              "a picked key that stopped working holds the microphone, never swapped")
        check(VoiceToTextChoice.personalHold(offered: offered, confirmed: true, chosen: nil, keys: .read([VoiceKey(provider: "xai", last4: "ABCD", working: true)])) == .noKey,
              "a key the server does not transcribe with holds the microphone")
        check(VoiceToTextChoice.personalHold(offered: offered, confirmed: true, chosen: VoiceToTextChoice.device, keys: .read([])) == nil, "this iPhone dictates without a key")
        check(VoiceToTextChoice.personalHold(offered: offered, confirmed: true, chosen: nil, keys: .loading) == .keysLoading, "keys still loading never read as no key")
        check(VoiceToTextChoice.personalHold(offered: offered, confirmed: true, chosen: nil, keys: .failed) == .keysFailed, "keys that could not be read never read as no key")
        check(VoiceToTextChoice.personalHold(offered: offered, confirmed: false, chosen: nil, keys: .read([openai])) == .keysLoading,
              "an account not confirmed yet holds the microphone before recording, as no take would be sent")
        check(VoiceToTextChoice.personalHold(offered: offered, confirmed: false, chosen: VoiceToTextChoice.device, keys: .read([])) == .keysLoading,
              "an account not confirmed yet holds even this iPhone, whose pick is not known yet")
        // A failed take is offered again only while another try may work.
        for (status, code) in [(408, nil), (429, "voice_transcription_limited"), (500, nil), (502, "voice_provider_unreachable"),
                               (504, "voice_provider_timeout")] as [(Int, String?)] {
            check(VoiceToTextChoice.mayPass(status: status, code: code), "\(status) may pass")
        }
        for (status, code) in [(402, "subscription_required"), (403, nil), (409, "voice_key_invalid"), (413, "recording_too_large"),
                               (415, "voice_audio_invalid"), (503, "voice_unavailable")] as [(Int, String?)] {
            check(!VoiceToTextChoice.mayPass(status: status, code: code), "\(status) \(code ?? "") would only be refused again")
        }

        // A take goes only where it started (MEP-198): a team picked while recording never gets a personal take.
        let personalStart = DictationScope(token: "t1", userID: "u1", teamId: nil)
        check(DictationScope.finish(started: personalStart, now: personalStart)?.teamId == nil,
              "a personal take that stays personal finishes without a team, so the team's dictation is never called")
        check(DictationScope.finish(started: personalStart, now: DictationScope(token: "t1", userID: "u1", teamId: "team-1")) == nil,
              "a team picked while a personal take records discards it unsent, never routes it to the team's dictation")
        let teamStart = DictationScope(token: "t1", userID: "u1", teamId: "team-1")
        check(DictationScope.finish(started: teamStart, now: teamStart) == teamStart, "a team take finishes with its team")
        check(DictationScope.finish(started: teamStart, now: DictationScope(token: "t1", userID: "u1", teamId: "team-2")) == nil,
              "another team picked while recording discards the take")
        check(DictationScope.finish(started: teamStart, now: DictationScope(token: "t1", userID: "u1", teamId: nil)) == nil,
              "a team dropped while recording discards the take")
        check(DictationScope.finish(started: personalStart, now: DictationScope(token: "t2", userID: "u1", teamId: nil)) == nil,
              "another sign-in discards the take")
        check(DictationScope.finish(started: personalStart, now: DictationScope(token: "t1", userID: "u2", teamId: nil)) == nil,
              "another account discards the take")
        check(DictationScope.finish(started: personalStart, now: nil) == nil, "signed out while recording discards the take")
        check(DictationScope.finish(started: nil, now: personalStart) == nil, "a take with no recorded start is never sent")
        let plain = offered.forOrigin(URL(string: "http://api.example.test")!)
        check(VoiceToTextChoice.personalHold(offered: plain, confirmed: true, chosen: nil, keys: .read([openai])) == .insecure, "a plain-HTTP server says why voice is off")
        check(VoiceToTextChoice.personalShown(offered: offered), "the microphone shows where the server transcribes with the person's keys")
        check(VoiceToTextChoice.personalShown(offered: plain), "on a plain-HTTP server the microphone shows to say why")
        check(!VoiceToTextChoice.personalShown(offered: noStt), "without stt there is no microphone in a personal chat")
        check(!VoiceToTextChoice.personalShown(offered: nil), "without voice there is no microphone in a personal chat")
        check(VoiceToTextChoice.standard(header: "0") == false && VoiceToTextChoice.standard(header: "1") == true, "the server says whether it dictates")
        check(VoiceToTextChoice.standard(header: nil) == nil && VoiceToTextChoice.standard(header: "no") == nil, "an older server says nothing")
        check(VoiceToTextChoice.onlyDevice(read: true, offered: nil, standard: false), "no voice and no dictation: only this iPhone")
        check(!VoiceToTextChoice.onlyDevice(read: true, offered: nil, standard: nil), "an older server keeps the standard dictation")
        check(!VoiceToTextChoice.onlyDevice(read: true, offered: nil, standard: true), "a server that dictates keeps doing it")
        check(!VoiceToTextChoice.onlyDevice(read: true, offered: offered, standard: false), "a server that takes the person's key keeps its offer")
        check(!VoiceToTextChoice.onlyDevice(read: false, offered: nil, standard: false), "an offer not read decides nothing")
        check(VoiceToTextChoice.route(confirmed: true, read: true, chosen: nil, offered: nil, keys: [], onlyDevice: true) == .device,
              "with nobody else to take it, the recording stays on this iPhone")
        check(VoiceToTextChoice.route(confirmed: true, read: true, chosen: VoiceToTextChoice.server, offered: nil, keys: [], onlyDevice: true) == .device,
              "standard dictation picked earlier does not send to a server without it")
        check(VoiceToTextChoice.route(confirmed: false, read: true, chosen: nil, offered: nil, keys: [], onlyDevice: true) == .unconfirmed,
              "whose take it is must still be known")
        print("VoiceToTextChoiceTests passed")
    }
}
