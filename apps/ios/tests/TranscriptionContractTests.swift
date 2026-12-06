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

        check(!TranscriptionCapabilities.opensVoiceEntry(savedVoice: false, transcription: offer("{}")),
              "an older server without voice keeps the Voice entry hidden")
        check(TranscriptionCapabilities.opensVoiceEntry(savedVoice: false, transcription: offer(full)),
              "a server with transcription and no voice still opens the Voice entry")
        check(TranscriptionCapabilities.opensVoiceEntry(savedVoice: true, transcription: nil), "saved voice keys still open it")
        let a = offer(full), b = offer(#"{"transcription":{"version":1,"personalKey":true}}"#)
        var slot = TranscriptionOfferSlot()
        slot.answer(a, token: "A", generation: slot.ask("A"))
        check(slot.offer(for: "A") == a && slot.offer(for: "B") == nil, "an offer belongs to its sign-in")
        let askedB = slot.ask("B")
        check(slot.offer(for: "A") == nil && slot.offer(for: "B") == nil, "a change of account clears the offer at once")
        let askedA = slot.ask("A")
        slot.answer(b, token: "B", generation: askedB)
        check(slot.offer(for: "B") == nil, "an answer for an earlier read is dropped")
        slot.answer(a, token: "A", generation: askedA)
        check(slot.offer(for: "A") == a, "the latest read is kept")
        _ = slot.ask(nil)
        check(slot.offer(for: "A") == nil, "signing out clears the offer")
        check(usage("{}") == nil, "no managed service shows no usage")
        check(usage(#"{"usage":{"month":"2026-12"}}"#) == nil, "usage without its numbers is no answer")
        let month = usage(#"{"usage":{"month":"2026-12","usedMinutes":90,"reservedMinutes":3,"limitMinutes":120}}"#)
        check(month == TranscriptionUsage(usedMinutes: 90, limitMinutes: 120, quotaExceeded: false), "the month's usage decodes")
        let full2 = usage(#"{"usage":{"month":"2026-12","usedMinutes":120,"reservedMinutes":0,"limitMinutes":120,"code":"transcription_quota_exceeded"}}"#)
        check(full2?.quotaExceeded == true, "the quota code decodes")

        check(TranscriptionText.duration(minutes: 0) == "0 min", "minutes alone")
        check(TranscriptionText.duration(minutes: 120) == "2 h", "whole hours")
        check(TranscriptionText.used(month!) == "1 h 30 min of 2 h used this month", "usage line")
        check(TranscriptionText.quotaExceeded(full2!, overage: true)
              == "You used your 2 h of free transcription this month. Use your own key or get more.", "get more with overage")
        check(TranscriptionText.quotaExceeded(full2!, overage: false)
              == "You used your 2 h of free transcription this month. Use your own key.", "no get more without overage")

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
