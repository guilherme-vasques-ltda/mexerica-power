import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private func json(_ text: String) -> JSONValue? { JSONValue.parse(text) }

private let offer = #"{"version":1,"official":false,"riskNoticeVersion":1,"pairing":["qr","code"],"wake":["on-demand","each-message","interval"],"power":["view","reply-direct","reply-groups"],"sendModes":["ask","auto"],"intervalMinutes":{"min":15,"max":1440},"defaults":{},"disconnect":{"result":true,"local":true},"inbox":{"retentionDays":[7,30,90],"defaultRetentionDays":30}}"#

private func numberJSON(state: String = "off", risk: Bool = true, refusal: String? = nil) -> String {
    let tail = refusal.map { #","turnRefusal":\#($0)"# } ?? ""
    return #"{"state":"\#(state)","maskedNumber":"+55 •• ••••-••50","pairedAt":"2026-12-01T10:00:00.000Z","settings":{"wake":"on-demand","intervalMinutes":60,"power":"view","sendMode":"ask","retentionDays":30,"replyLimits":{}},"riskAccepted":\#(risk)\#(tail)}"#
}

@main
struct MexericaWhatsappTests {
    static func main() async {
        // Capabilities: a server with WhatsApp offers it; an older server, the flag off (404 reads as
        // nothing) or any other shape is no WhatsApp, and nothing is drawn.
        let caps = W.capabilities(json(offer))
        check(caps?.riskNoticeVersion == 1 && caps?.pairing == ["qr", "code"], "the offer")
        check(caps?.intervalMinutes == 15...1440 && caps?.retentionDays == [7, 30, 90] && caps?.localDisconnect == true, "the offer's limits")
        for body in [nil, json("null"), json("{}"), json(#"{"error":{"code":"not_found"}}"#),
                     json(offer.replacingOccurrences(of: #""version":1"#, with: #""version":2"#)),
                     json(offer.replacingOccurrences(of: #""official":false"#, with: #""official":true"#)),
                     json(offer.replacingOccurrences(of: #""pairing":["qr","code"]"#, with: #""pairing":[]"#))] {
            check(W.capabilities(body) == nil, "no WhatsApp from \(String(describing: body))")
        }
        // Lists only grow within version 1: a value the app doesn't know is not offered.
        check(W.offered(["view", "reply-all", "reply-direct"], known: ["view", "reply-direct", "reply-groups"]) == ["view", "reply-direct"], "only known values")

        // The number: an older server has no turnRefusal, a newer one gives it or null.
        let plain = W.number(json(numberJSON(state: "connected")))
        check(plain?.state == "connected" && plain?.linked == true && plain?.turnRefusal == nil, "a server without turnRefusal")
        check(plain?.settings.retentionDays == 30 && plain?.pairedAt != nil, "settings and date")
        check(plain?.settings.retentionChosen == true, "a server that says nothing applies the retention it sends")
        let unset = numberJSON(state: "connected").replacingOccurrences(of: #""retentionDays":30"#, with: #""retentionDays":30,"retentionChosen":false"#)
        check(W.number(json(unset))?.settings.retentionChosen == false, "no retention picked yet")
        check(caps?.host == false && W.capabilities(json(String(offer.dropLast()) + #","host":true}"#))?.host == true, "the bot's computer")
        check(W.number(json(numberJSON(refusal: "null")))?.turnRefusal == nil, "turnRefusal null")
        let refused = W.number(json(numberJSON(refusal: #"{"reason":"runtime_outdated","at":"2026-12-05T10:00:00.000Z"}"#)))
        check(refused?.turnRefusal?.reason == "runtime_outdated" && refused?.turnRefusal?.at != nil, "turnRefusal read")
        check(W.number(json(#"{"state":"off"}"#)) == nil && W.number(nil) == nil, "an unreadable number")

        // Each reason says what to do; an unknown one gets the general text.
        let reasons = ["bot_gone", "runtime_unpinned", "runtime_unavailable", "runtime_device", "runtime_not_claude",
                       "runtime_transport", "runtime_signed_out", "runtime_outdated"]
        let general = MexericaWhatsappText.refusal("something_new")
        check(Set(reasons.map(MexericaWhatsappText.refusal)).count == reasons.count - 1, "one text per reason, unavailable and transport share")
        check(MexericaWhatsappText.refusal("runtime_transport") == MexericaWhatsappText.refusal("runtime_unavailable"), "unreachable computer reads the same")
        check(!reasons.map(MexericaWhatsappText.refusal).contains { $0.localizedCaseInsensitiveContains("runtime") }, "no raw runtime in refusals")
        check(!reasons.map(MexericaWhatsappText.refusal).contains(general), "known reasons are not the general text")
        check(MexericaWhatsappText.refusal("runtime_outdated") == "Update the computer where this bot runs", "runtime_outdated")

        // Transcription's offer: `{}` from a server without it, version 1 with it.
        let transcriptionOffer = W.transcriptionOffer(json(#"{"transcription":{"version":1,"media":["audio","video"],"contacts":["marked","all"],"defaults":{"audio":false,"video":false,"contacts":"marked"},"personalKey":true}}"#))
        check(transcriptionOffer == W.TranscriptionOffer(media: ["audio", "video"], contacts: ["marked", "all"]), "transcription offer")
        for body in [json("{}"), nil, json(#"{"transcription":{"version":2,"media":["audio"]}}"#), json(#"{"transcription":{"version":1,"media":[]}}"#)] {
            check(W.transcriptionOffer(body) == nil, "no transcription offer from \(String(describing: body))")
        }
        // Transcription: 200, 202 pending, and an unreadable answer.
        check(W.transcription(json(#"{"transcription":{"audio":true,"video":false,"contacts":"all"},"ready":false}"#))
              == W.Transcription(audio: true, video: false, contacts: "all", ready: false, pending: false), "transcription")
        check(W.transcription(json(#"{"transcription":{"audio":true,"video":true},"ready":true,"pending":true}"#))?.pending == true, "pending")
        check(W.transcription(json(#"{"transcription":{"audio":true,"video":true},"ready":true}"#), pending: true)?.pending == true, "202")
        check(W.transcription(json("{}")) == nil, "no transcription")

        // Pairing events and the phone.
        check(W.pairingEvent(name: "qr", data: #"{"type":"qr","generation":1,"qr":"2@abc"}"#) == .qr("2@abc"), "qr")
        check(W.pairingEvent(name: "state", data: #"{"type":"state","state":"connected"}"#) == .state("connected"), "state")
        check(W.pairingEvent(name: "closed", data: #"{"reason":"access"}"#) == .closed, "closed")
        check(W.pairingEvent(name: "ping", data: "{}") == nil, "ping")
        check(W.phoneDigits("+55 (11) 91234-5678") == "5511912345678", "digits")
        check(W.phoneDigits("1234567") == nil && W.phoneDigits(String(repeating: "1", count: 16)) == nil, "8 to 15 digits")
        check(W.phoneDigits("٥٥١١٩١٢٣٤٥٦٧٨") == nil, "ASCII digits only")

        let number = W.number(json(numberJSON(risk: false)))!

        // Server without WhatsApp: nothing drawn, nothing else asked.
        let old = FakeServer(offer: nil, number: number)
        let hidden = MexericaWhatsappModel(server: old)
        await hidden.load()
        check(hidden.phase == .hidden && old.calls == ["capabilities"], "an older server: no screen, no other call")

        // With WhatsApp and without the transcription route: switches hidden.
        let server = FakeServer(offer: caps, number: number)
        let model = MexericaWhatsappModel(server: server)
        await model.load()
        check(model.phase == .ready && model.transcription == nil, "no transcription offer: no switches")
        check(!server.calls.contains("transcription"), "no offer: the bot's route is not asked")
        check(model.offersCode && model.offersQR && model.noticeReadable, "the offer reaches the screen")

        // The notice is accepted with the server's version, then a code is asked with the digits only.
        await model.acceptRisk()
        check(server.calls.last == "risk 1" && model.number?.riskAccepted == true, "risk accepted")
        server.events = [.state("connected")]
        await model.requestCode(phone: "+55 11 91234-5678")
        check(server.calls.contains("pair") && server.calls.contains("code 5511912345678"), "pairing by code")
        check(model.code == "ABCD-EFGH", "the code shown")
        server.current.state = "connected"
        await model.follower?.value
        check(model.code == nil && model.number?.state == "connected", "linked: the code goes away")
        await model.requestCode(phone: "123")
        check(model.error != nil && !server.calls.contains("code 123"), "a short number never leaves")

        // An expired sign-in shows the card with its reason, never hides it.
        let expired = FakeServer(offer: caps, number: number)
        expired.offerError = W.Refused(status: 401, code: "session_required")
        let expiredModel = MexericaWhatsappModel(server: expired)
        await expiredModel.load()
        check(expiredModel.phase == .failed && expiredModel.error == MexericaWhatsappText.failure("session_required"), "401: card says sign in")

        // A QR that could not start leaves the QR button; a window that closed while still "pairing" opens a new one.
        let qrServer = FakeServer(offer: caps, number: W.number(json(numberJSON()))!)
        let qrModel = MexericaWhatsappModel(server: qrServer)
        await qrModel.load()
        qrServer.pairError = W.Refused(status: 503, code: "whatsapp_unavailable")
        await qrModel.requestQR()
        check(!qrModel.showingQR && qrModel.error != nil, "failed QR start: retry offered")
        qrServer.pairError = nil
        qrServer.events = [.closed]
        await qrModel.requestQR()
        await qrModel.follower?.value
        check(qrModel.showingQR == false && qrModel.error == MexericaWhatsappText.failure("pairing_expired"), "window closed: linking ends")
        let pairs = qrServer.calls.filter { $0 == "pair" }.count
        qrServer.events = [.qr("Q")]
        qrServer.streamError = W.Refused(status: 503, code: "whatsapp_unavailable")
        await qrModel.requestQR()
        check(qrServer.calls.filter { $0 == "pair" }.count == pairs + 1 && qrModel.showingQR, "a new window is opened")
        await qrModel.follower?.value
        check(qrModel.error == MexericaWhatsappText.failure("whatsapp_unavailable") && !qrModel.showingQR && qrModel.qr == nil, "stream error: kept, not expired")
        await qrModel.requestQR()
        check(qrServer.calls.filter { $0 == "pair" }.count == pairs + 1 && qrModel.showingQR, "retry reuses the open window")
        qrModel.stop()

        // A newer notice than this app can show is never accepted.
        var newer = caps!
        newer.riskNoticeVersion = 2
        let ahead = FakeServer(offer: newer, number: number)
        let aheadModel = MexericaWhatsappModel(server: ahead)
        await aheadModel.load()
        await aheadModel.acceptRisk()
        check(!aheadModel.noticeReadable && !ahead.calls.contains { $0.hasPrefix("risk") }, "a newer notice is not accepted")

        // Settings and transcription, with the route: 202 says pending.
        await model.save(["wake": "each-message"])
        check(model.number?.settings.wake == "each-message", "settings saved")
        let range = caps!.intervalMinutes
        let saves = server.calls.count
        await model.saveInterval(String(range.upperBound + 1))
        check(model.error == MexericaWhatsappText.intervalRange(range) && server.calls.count == saves, "interval out of range: not sent")
        await model.saveInterval(String(range.lowerBound))
        check(model.number?.settings.intervalMinutes == range.lowerBound, "any interval in range")
        server.current.state = "unlinked"
        await model.refresh()
        check(model.number?.state == "unlinked", "refresh shows the server's state")
        server.current.state = "connected"
        let withRoute = FakeServer(offer: caps, number: W.number(json(numberJSON(state: "connected")))!)
        // Offer but the bot's route answers 404: no switches.
        let noRoute = FakeServer(offer: caps, number: W.number(json(numberJSON(state: "connected")))!)
        noRoute.transcriptionOffer = transcriptionOffer
        noRoute.transcriptionAnswer = .success(nil)
        let noRouteModel = MexericaWhatsappModel(server: noRoute)
        await noRouteModel.load()
        check(noRoute.calls.contains("transcription") && noRouteModel.transcription == nil && noRouteModel.phase == .ready, "GET 404: no switches")
        noRoute.transcriptionAnswer = .failure(W.Refused(status: 500, code: nil))
        await noRouteModel.loadTranscription()
        check(noRouteModel.transcriptionFailed && noRouteModel.transcription == nil, "other errors: try again offered")
        noRoute.transcriptionOfferError = W.Refused(status: 500, code: nil)
        noRoute.transcriptionAnswer = .success(W.Transcription(audio: false, video: false, contacts: "marked", ready: true, pending: false))
        await noRouteModel.loadTranscription()
        check(noRouteModel.transcriptionFailed && noRouteModel.transcriptionOffer == nil, "failed discovery: try again offered")
        noRoute.transcriptionOfferError = nil
        await noRouteModel.loadTranscription()
        check(!noRouteModel.transcriptionFailed && noRouteModel.transcription != nil, "try again repeats discovery")
        noRoute.transcriptionOffer = nil
        await noRouteModel.loadTranscription()
        check(noRouteModel.transcription == nil && !noRouteModel.transcriptionFailed, "no offer: switches hidden")
        withRoute.transcriptionOffer = transcriptionOffer
        withRoute.transcriptionAnswer = .success(W.Transcription(audio: false, video: false, contacts: "marked", ready: true, pending: false))
        withRoute.savePending = true
        let transcribing = MexericaWhatsappModel(server: withRoute)
        await transcribing.load()
        check(transcribing.transcription != nil && transcribing.transcriptionOffer != nil, "transcription route: switches shown")
        await transcribing.setTranscription(["audio": true])
        check(withRoute.calls.last == "transcribe [\"audio\"]", "only the switch that changed is sent")
        check(transcribing.transcription?.audio == true && transcribing.transcription?.pending == true, "202 pending")
        await transcribing.setTranscription(["contacts": "all"])
        check(transcribing.transcription?.contacts == "all", "contacts saved")

        // turnRefusal reaches the screen, and goes away when the server stops sending it.
        let refusing = FakeServer(offer: caps, number: refused!)
        let refusingModel = MexericaWhatsappModel(server: refusing)
        await refusingModel.load()
        check(refusingModel.number?.turnRefusal?.reason == "runtime_outdated", "turnRefusal shown")

        // Disconnect: WhatsApp unreachable offers turning it off here only, which says to remove the device.
        withRoute.disconnectAnswer = .failure(W.Refused(status: 503, code: "whatsapp_unavailable"))
        await transcribing.disconnect()
        check(transcribing.canForget && transcribing.error == MexericaWhatsappText.failure("whatsapp_unavailable"), "offer to turn off here")
        withRoute.disconnectAnswer = .success("forgotten")
        await transcribing.disconnect(local: true)
        check(withRoute.calls.last == "disconnect true" && !transcribing.canForget && transcribing.number?.state == "off", "turned off here")
        check(transcribing.notice == MexericaWhatsappText.removeOnPhone, "asks to remove the device on the phone")
        // Content left on the bot's computer is told apart; an older server never says it.
        check(W.disconnectResult(json(#"{"result":"stopped","contentLeft":true}"#)) == W.contentLeft, "content left read")
        check(W.disconnectResult(json(#"{"result":"stopped"}"#)) == "stopped", "an older answer stays as it was")
        withRoute.disconnectAnswer = .success(W.contentLeft)
        await transcribing.disconnect()
        check(transcribing.notice == MexericaWhatsappText.contentLeft, "says what stayed on the bot's computer")
        // Contacts: listed only where the offer has `inbox`; a 404 also hides them. Never messages or deleting.
        check(caps?.inbox == true, "inbox offered")
        let noInbox = W.capabilities(json(offer.replacingOccurrences(of: #","inbox":{"retentionDays":[7,30,90],"defaultRetentionDays":30}"#, with: "")))
        check(noInbox != nil && noInbox?.inbox == false, "an older offer has no contacts")
        let ana = W.contact(json(#"{"id":"c1","name":" Ana ","maskedNumber":"+55 •• ••••-••21","marked":false,"lastAt":"2026-12-05T12:00:00.000Z"}"#))
        check(ana == W.Contact(id: "c1", name: "Ana", maskedNumber: "+55 •• ••••-••21", marked: false), "contact read")
        check(W.contact(json(#"{"name":"x"}"#)) == nil && W.contactPage(json("{}")) == nil, "a contact needs an id, a page its list")
        let unnamed = W.contact(json(#"{"id":"c2","name":"","maskedNumber":null,"marked":true}"#))!
        let fake = FakeContacts(pages: ["-": W.ContactPage(contacts: [ana!], next: "1.abc"),
                                        "1.abc": W.ContactPage(contacts: [ana!, unnamed], next: nil)])
        let list = MexericaWhatsappContacts(server: fake)
        await list.load()
        check(list.list == [ana!] && list.next == "1.abc", "first page")
        await list.more()
        check(list.list == [ana!, unnamed] && list.next == nil && !list.failed, "next page, no repeats")
        await list.mark("c1", true)
        check(list.list?.first?.marked == true && fake.calls.last == "PATCH c1 true", "a switch marks the contact")
        check(!fake.calls.contains { $0.hasPrefix("DELETE") || $0.contains("messages") }, "no messages, no deleting")
        let gone = MexericaWhatsappContacts(server: FakeContacts(pages: nil))
        await gone.load()
        check(gone.list == nil && !gone.failed, "404: no list")
        let empty = MexericaWhatsappContacts(server: FakeContacts(pages: ["-": W.ContactPage(contacts: [], next: nil)]))
        await empty.load()
        check(empty.list == [] && MexericaWhatsappText.contactsEmpty.hasPrefix("No contacts yet"), "empty list says how a contact shows up")
        let failing = MexericaWhatsappContacts(server: FakeContacts(pages: [:]))
        await failing.load()
        check(failing.failed && failing.list == [], "a failed read shows the error")

        print("mexerica whatsapp tests passed")
    }
}
