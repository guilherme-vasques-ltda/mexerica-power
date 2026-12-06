import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private func offer(_ json: String) -> TranscriptionCapabilities? { TranscriptionCapabilities.parse(Data(json.utf8)) }
private func usage(_ json: String) -> TranscriptionUsage? { TranscriptionUsage.parse(Data(json.utf8)) }

@main
enum TranscriptionContractTests {
    static func main() {
        // An older server, or one with transcription off, hides the section.
        for older in ["{}", "", "<html>", #"{"voice":{"version":1}}"#, #"{"error":{"code":"not_found"}}"#] {
            check(offer(older) == nil, "\(older) shows nothing")
        }
        check(offer(#"{"transcription":{"version":2,"personalKey":true}}"#) == nil, "another version shows nothing")
        check(offer(#"{"transcription":{"version":1,"media":["audio"],"contacts":"all","defaults":{}}}"#) == nil,
              "without a key or a managed service there is nothing to show")

        // The whole answer of a newer server decodes.
        let full = #"""
        {"transcription":{"version":1,"media":["audio","video"],"contacts":["owner","contacts","everyone"],
         "defaults":{"audio":true,"video":false,"contacts":"owner"},"personalKey":true,"managed":true,"overage":true,"future":1}}
        """#
        check(offer(full) == TranscriptionCapabilities(personalKey: true, managed: true, overage: true), "the full offer decodes")
        check(offer(#"{"transcription":{"version":1,"personalKey":true}}"#) == TranscriptionCapabilities(personalKey: true, managed: false, overage: false),
              "a self-hosted server offers only the person's own key")
        check(offer(#"{"transcription":{"version":1,"personalKey":true,"overage":true}}"#)?.overage == false,
              "more minutes are only sold with the managed service")

        check(!TranscriptionCapabilities.opensVoiceEntry(savedVoice: false, transcription: offer("{}"), keyToRemove: nil),
              "an older server without voice keeps the Voice entry hidden")
        check(TranscriptionCapabilities.opensVoiceEntry(savedVoice: false, transcription: offer(full), keyToRemove: nil),
              "a server with transcription and no voice still opens the Voice entry")
        check(TranscriptionCapabilities.opensVoiceEntry(savedVoice: true, transcription: nil, keyToRemove: nil), "saved voice keys still open it")
        let a = offer(full), b = offer(#"{"transcription":{"version":1,"personalKey":true}}"#)
        var slot = TranscriptionOfferSlot()
        slot.answer(a, saved: nil, token: "A", generation: slot.ask("A"))
        check(slot.offer(for: "A") == a && slot.offer(for: "B") == nil, "an offer belongs to its sign-in")
        let askedB = slot.ask("B")
        check(slot.offer(for: "A") == nil && slot.offer(for: "B") == nil, "a change of account clears the offer at once")
        let askedA = slot.ask("A")
        slot.answer(b, saved: nil, token: "B", generation: askedB)
        check(slot.offer(for: "B") == nil, "an answer for an earlier read is dropped")
        slot.answer(a, saved: nil, token: "A", generation: askedA)
        check(slot.offer(for: "A") == a, "the latest read is kept")
        _ = slot.ask(nil)
        check(slot.offer(for: "A") == nil, "signing out clears the offer")
        let kept = VoiceKey(provider: "mamute", last4: "ABCD", working: true)
        var off = TranscriptionOfferSlot()
        off.answer(nil, saved: kept, token: "A", generation: off.ask("A"))
        check(off.keyToRemove(for: "A") == kept && off.keyToRemove(for: "B") == nil, "with transcription off, the saved key can still be removed")
        check(TranscriptionCapabilities.opensVoiceEntry(savedVoice: false, transcription: nil, keyToRemove: off.keyToRemove(for: "A")),
              "a key left to remove opens the Voice entry")
        off.answer(offer(#"{"transcription":{"version":1,"managed":true}}"#), saved: kept, token: "A", generation: off.ask("A"))
        check(off.keyToRemove(for: "A") == kept, "with only the managed service, the saved key can still be removed")
        off.answer(b, saved: kept, token: "A", generation: off.ask("A"))
        check(off.keyToRemove(for: "A") == nil, "where the server takes a key, it is managed in the section, not listed twice")
        _ = off.ask("B")
        check(off.keyToRemove(for: "A") == nil, "a change of account clears the key to remove")
        check(usage("{}") == nil, "no managed service shows no usage")
        check(usage(#"{"usage":{"month":"2026-12"}}"#) == nil, "usage without its numbers is no answer")
        let month = usage(#"{"usage":{"month":"2026-12","usedMinutes":90,"reservedMinutes":3,"limitMinutes":120}}"#)
        check(month == TranscriptionUsage(usedMinutes: 90, limitMinutes: 120, quotaExceeded: false), "the month's usage decodes")
        let full2 = usage(#"{"usage":{"month":"2026-12","usedMinutes":120,"reservedMinutes":0,"limitMinutes":120,"code":"transcription_quota_exceeded"}}"#)
        check(full2?.quotaExceeded == true, "the quota code decodes")

        check(month?.translation == nil, "an older server, or translation off, shows no translation line")
        let minutes = #""usage":{"month":"2026-12","usedMinutes":90,"reservedMinutes":0,"limitMinutes":120}"#
        let chars = #""month":"2026-12","usedChars":1200,"reservedChars":300,"limitChars":50000"#
        let read = usage("{\(minutes),\"translation\":{\(chars)}}")?.translation
        check(read == TranslationUsage(usedChars: 1200, reservedChars: 300, limitChars: 50000, quotaExceeded: false),
              "the month's translation decodes")
        check(TranscriptionText.translation(read!, locale: Locale(identifier: "en_US")) == "Translation: 1,500 of 50,000 characters",
              "translation line counts what is held, grouped for the locale")
        check(TranscriptionText.translation(read!, locale: Locale(identifier: "pt_BR")).contains("1.500"), "Brazilian grouping")
        check(usage("{\(minutes),\"translation\":{\(chars),\"code\":\"translation_quota_exceeded\"}}")?.translation?.quotaExceeded == true,
              "the translation quota code decodes")
        check(TranscriptionText.translationExceeded == "You used this month's translation characters.", "translation notice, nothing to buy")
        let broken = usage("{\(minutes),\"translation\":{\"month\":\"2026-12\",\"usedChars\":-1}}")
        check(broken?.usedMinutes == 90 && broken?.translation == nil, "a malformed translation is left out, the minutes stay")
        check(TranscriptionText.duration(minutes: 0) == "0 min", "minutes alone")
        check(TranscriptionText.duration(minutes: 120) == "2 h", "whole hours")
        check(TranscriptionText.used(month!) == "1 h 30 min of 2 h used this month", "usage line")
        let quota = { (key: Bool, more: Bool) in
            TranscriptionText.quotaExceeded(full2!, offer: TranscriptionCapabilities(personalKey: key, managed: true, overage: more))
        }
        check(quota(true, true) == "You used your 2 h of free transcription this month. Use your own key or get more.", "own key and get more")
        check(quota(true, false) == "You used your 2 h of free transcription this month. Use your own key.", "no get more without overage")
        check(quota(false, true) == "You used your 2 h of free transcription this month. Get more.", "no own key without personalKey")
        check(quota(false, false) == "You used your 2 h of free transcription this month.", "neither own key nor get more")

        for code in ["transcription_key_invalid", "transcription_key_malformed", "transcription_key_checks_limited",
                     "transcription_provider_limited", "transcription_provider_unreachable", "transcription_key_changed",
                     "transcription_key_missing"] {
            let text = TranscriptionText.refusal(code)
            check(text != nil && !text!.contains("_") && !text!.contains("/"), "\(code) reads as words")
        }
        check(TranscriptionText.refusal("voice_key_invalid") == nil, "a code these routes never send is not read")
        print("Transcription contract tests passed")
    }
}
