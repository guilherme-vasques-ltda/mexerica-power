import Foundation

typealias W = MexericaWhatsapp

/// A server that answers as a test asks and records every call.
final class FakeServer: MexericaWhatsappServer {
    var offer: W.Capabilities?
    var current: W.Number
    var transcriptionOffer: W.TranscriptionOffer?
    var transcriptionAnswer: Result<W.Transcription?, Error> = .success(nil)
    var savePending = false
    var disconnectAnswer: Result<String, Error> = .success("unlinked")
    var events: [W.PairingEvent] = []
    var streamError: Error?
    var calls: [String] = []

    init(offer: W.Capabilities?, number: W.Number) { self.offer = offer; current = number }

    var offerError: Error?
    func capabilities() async throws -> W.Capabilities? {
        calls.append("capabilities")
        if let offerError { throw offerError }
        return offer
    }
    func number() async throws -> W.Number { calls.append("GET"); return current }
    func acceptRisk(version: Int) async throws -> W.Number { calls.append("risk \(version)"); current.riskAccepted = true; return current }
    var pairError: Error?
    func startPairing() async throws -> W.Number {
        calls.append("pair")
        if let pairError { throw pairError }
        current.state = "pairing"
        return current
    }
    func pairingCode(phone: String) async throws -> String { calls.append("code \(phone)"); return "ABCD-EFGH" }
    func pairingEvents() -> AsyncThrowingStream<W.PairingEvent, Error> {
        calls.append("events")
        let events = events
        let streamError = streamError
        return AsyncThrowingStream { continuation in
            for event in events { continuation.yield(event) }
            continuation.finish(throwing: streamError)
        }
    }
    func saveSettings(_ patch: [String: Any]) async throws -> W.Number {
        calls.append("settings \(patch.keys.sorted())")
        if let wake = patch["wake"] as? String { current.settings.wake = wake }
        if let minutes = patch["intervalMinutes"] as? Int { current.settings.intervalMinutes = minutes }
        return current
    }
    var transcriptionOfferError: Error?
    func transcriptionOffer() async throws -> W.TranscriptionOffer? {
        calls.append("transcription offer")
        if let transcriptionOfferError { throw transcriptionOfferError }
        return transcriptionOffer
    }
    func transcription() async throws -> W.Transcription? { calls.append("transcription"); return try transcriptionAnswer.get() }
    func saveTranscription(_ patch: [String: Any]) async throws -> W.Transcription {
        calls.append("transcribe \(patch.keys.sorted())")
        var saved = try transcriptionAnswer.get()!
        if let audio = patch["audio"] as? Bool { saved.audio = audio }
        if let video = patch["video"] as? Bool { saved.video = video }
        if let contacts = patch["contacts"] as? String { saved.contacts = contacts }
        saved.pending = savePending
        return saved
    }
    func disconnect(local: Bool) async throws -> (number: W.Number, result: String) {
        calls.append("disconnect \(local)")
        let result = try disconnectAnswer.get()
        current.state = "off"
        return (current, result)
    }
}

final class FakeContacts: MexericaWhatsappContactsServer {
    var pages: [String: W.ContactPage]?
    var calls: [String] = []

    init(pages: [String: W.ContactPage]?) { self.pages = pages }

    func contacts(cursor: String?) async throws -> W.ContactPage? {
        calls.append("GET \(cursor ?? "-")")
        guard let pages else { return nil }
        guard let page = pages[cursor ?? "-"] else { throw W.Refused(status: 500, code: nil) }
        return page
    }
    func markContact(_ id: String, marked: Bool) async throws -> W.Contact {
        calls.append("PATCH \(id) \(marked)")
        guard var found = pages?.values.flatMap(\.contacts).first(where: { $0.id == id }) else { throw W.Refused(status: 404, code: nil) }
        found.marked = marked
        return found
    }
}
