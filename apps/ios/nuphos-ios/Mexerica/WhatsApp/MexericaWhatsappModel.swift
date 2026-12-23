import Foundation
import Observation

/// The calls the WhatsApp screen makes; `MexericaWhatsappAPI` is the real one, the tests use a fake.
protocol MexericaWhatsappServer {
    /// Nil when the server has no WhatsApp (404, off, an older server) or the offer can't be read;
    /// any other failure, like an expired sign-in, throws so the card can say so.
    func capabilities() async throws -> MexericaWhatsapp.Capabilities?
    func number() async throws -> MexericaWhatsapp.Number
    func acceptRisk(version: Int) async throws -> MexericaWhatsapp.Number
    func startPairing() async throws -> MexericaWhatsapp.Number
    func pairingCode(phone: String) async throws -> String
    func pairingEvents() -> AsyncThrowingStream<MexericaWhatsapp.PairingEvent, Error>
    func saveSettings(_ patch: [String: Any]) async throws -> MexericaWhatsapp.Number
    /// Nil on a server without transcription (`{}`, 404, an older server).
    func transcriptionOffer() async throws -> MexericaWhatsapp.TranscriptionOffer?
    /// Nil on a server without the bot's transcription route (404).
    func transcription() async throws -> MexericaWhatsapp.Transcription?
    func saveTranscription(_ patch: [String: Any]) async throws -> MexericaWhatsapp.Transcription
    func disconnect(local: Bool) async throws -> (number: MexericaWhatsapp.Number, result: String)
}

/// One bot's WhatsApp, as its owner sees it in the bot's details. Nothing shows until the server
/// offers WhatsApp; the QR and the linking code live only in memory while linking.
@Observable
final class MexericaWhatsappModel {
    enum Phase: Equatable { case loading, hidden, failed, ready }

    private(set) var phase = Phase.loading
    private(set) var capabilities: MexericaWhatsapp.Capabilities?
    private(set) var number: MexericaWhatsapp.Number?
    private(set) var transcriptionOffer: MexericaWhatsapp.TranscriptionOffer?
    /// Nil hides the transcription switches: an older server, or one without transcription.
    private(set) var transcription: MexericaWhatsapp.Transcription?
    /// The bot's transcription could not be read (not a 404): the screen offers to try again.
    private(set) var transcriptionFailed = false
    private(set) var busy = false
    private(set) var error: String?
    private(set) var notice: String?
    private(set) var code: String?
    private(set) var qr: String?
    var showingQR = false
    /// The server could not reach WhatsApp to disconnect; it offers turning the number off here only.
    private(set) var canForget = false
    @ObservationIgnored private let server: MexericaWhatsappServer
    @ObservationIgnored private var watching = false
    /// The linking window closed while the number still read "pairing": the next request opens a new one.
    @ObservationIgnored private var windowEnded = false
    /// Follows the linking while the screen is open; `stop()` ends it.
    @ObservationIgnored private(set) var follower: Task<Void, Never>?

    init(server: MexericaWhatsappServer) { self.server = server }

    /// The notice this app can show is the one the server asks for, so accepting it means something.
    var noticeReadable: Bool { capabilities?.riskNoticeVersion == MexericaWhatsapp.riskNoticeVersion }
    var offersQR: Bool { capabilities?.pairing.contains("qr") == true }
    var offersCode: Bool { capabilities?.pairing.contains("code") == true }

    func load() async {
        error = nil
        do {
            guard let offer = try await server.capabilities() else { phase = .hidden; return }
            capabilities = offer
            number = try await server.number()
            phase = .ready
        } catch {
            self.error = MexericaWhatsappText.failure((error as? MexericaWhatsapp.Refused)?.code)
            phase = .failed
            return
        }
        await loadTranscription()
    }

    func loadTranscription() async {
        transcriptionFailed = false
        do {
            transcriptionOffer = try await server.transcriptionOffer()
            transcription = transcriptionOffer == nil ? nil : try await server.transcription()
        } catch is CancellationError {
        } catch {
            transcriptionOffer = nil
            transcription = nil
            transcriptionFailed = true
        }
    }

    func acceptRisk() async {
        guard let version = capabilities?.riskNoticeVersion, noticeReadable else { return }
        await run { self.number = try await self.server.acceptRisk(version: version) }
    }

    /// Opens linking if needed, then asks for the code WhatsApp shows on the person's phone.
    func requestCode(phone text: String) async {
        guard let phone = MexericaWhatsapp.phoneDigits(text) else { error = MexericaWhatsappText.failure("phone"); return }
        await run {
            try await self.openPairing()
            self.code = try await self.server.pairingCode(phone: phone)
        }
        follow()
    }

    func requestQR() async {
        await run {
            try await self.openPairing()
            self.showingQR = true
        }
        follow()
    }

    func follow() {
        guard number?.state == "pairing", !watching else { return }
        follower = Task { await watch() }
    }

    /// Re-reads the number while the screen is open, so an unlink or a refusal shows up.
    func refresh() async {
        guard phase == .ready, !busy, !watching else { return }
        await reload()
    }

    /// Saves a wake interval typed by hand, inside the range the server offers.
    func saveInterval(_ text: String) async {
        guard let range = capabilities?.intervalMinutes else { return }
        guard let minutes = Int(text), range.contains(minutes) else {
            error = MexericaWhatsappText.intervalRange(range)
            return
        }
        guard minutes != number?.settings.intervalMinutes else { return }
        await save(["intervalMinutes": minutes])
    }

    func stop() {
        follower?.cancel()
        follower = nil
    }

    /// Follows the linking until it ends; the stream closes on its own when the window does.
    func watch() async {
        guard !watching else { return }
        watching = true
        defer { watching = false }
        do {
            events: for try await event in server.pairingEvents() {
                switch event {
                case .qr(let value): qr = value
                case .state(let state): if state != "pairing" { break events }
                case .closed: break events
                }
            }
        } catch {
            guard !Task.isCancelled, !(error is CancellationError) else { return }
            qr = nil
            showingQR = false
            self.error = MexericaWhatsappText.failure((error as? MexericaWhatsapp.Refused)?.code)
            return
        }
        guard !Task.isCancelled else { return }
        await reload()
        if number?.state == "pairing" {
            windowEnded = true
            endLinking()
            error = MexericaWhatsappText.failure("pairing_expired")
        }
    }

    func save(_ patch: [String: Any]) async {
        await run { self.number = try await self.server.saveSettings(patch) }
    }

    func setTranscription(_ patch: [String: Any]) async {
        await run { self.transcription = try await self.server.saveTranscription(patch) }
    }

    func disconnect(local: Bool = false) async {
        await run {
            let answer = try await self.server.disconnect(local: local)
            self.number = answer.number
            self.canForget = false
            self.endLinking()
            if answer.result == "stopped" || answer.result == "forgotten" { self.notice = MexericaWhatsappText.removeOnPhone }
            if answer.result == MexericaWhatsapp.contentLeft { self.notice = MexericaWhatsappText.contentLeft }
        }
    }

    private func openPairing() async throws {
        guard number?.state != "pairing" || windowEnded else { return }
        number = try await server.startPairing()
        windowEnded = false
    }

    private func reload() async {
        if let fresh = try? await server.number() { number = fresh }
        if number?.state != "pairing" { endLinking() }
    }

    private func endLinking() {
        code = nil
        qr = nil
        showingQR = false
    }

    private func run(_ work: @escaping () async throws -> Void) async {
        busy = true
        error = nil
        notice = nil
        defer { busy = false }
        do { try await work() } catch let refused as MexericaWhatsapp.Refused {
            canForget = refused.code == "whatsapp_unavailable" && capabilities?.localDisconnect == true && number?.state != "off"
            error = MexericaWhatsappText.failure(refused.code)
            if refused.code == "already_linked" || refused.code == "pairing_expired" { await reload() }
        } catch is CancellationError {
        } catch {
            self.error = MexericaWhatsappText.failure(nil)
        }
    }
}
