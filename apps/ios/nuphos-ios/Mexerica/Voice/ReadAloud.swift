import AVFoundation
import Observation
import SwiftUI

/// Reads one reply at a time aloud, with the phone's voice or the provider the person chose.
/// Provider audio is played from memory and never written to disk.
@MainActor @Observable
final class ReadAloud: NSObject, AVSpeechSynthesizerDelegate, AVAudioPlayerDelegate {
    static let shared = ReadAloud()
    static let savedKey = "mexerica.voice.readAloud"

    private(set) var readingID: String?
    /// The reply the backup the person picked read, and its provider (MEP-1449); only from the server's own mark.
    private(set) var reserveNote: (id: String, provider: String)?
    private let synthesizer = AVSpeechSynthesizer()
    private var player: AVAudioPlayer?
    /// The utterance or player being waited on, so a late callback from an earlier one is ignored.
    private var finished: (owner: ObjectIdentifier, held: AnyObject, continuation: CheckedContinuation<Bool, Never>)?
    private var task: Task<Void, Never>?

    override init() {
        super.init()
        synthesizer.delegate = self
        // A call or another app taking the audio ends the reading instead of leaving it waiting.
        NotificationCenter.default.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { note in
            let began = (note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt) == AVAudioSession.InterruptionType.began.rawValue
            if began { Task { @MainActor in ReadAloud.shared.stop() } }
        }
    }

    /// Saved per account, so a paid voice one person picked is never used for another.
    static func chosen(for userID: String?) -> String {
        guard let userID, !userID.isEmpty else { return ReadAloudText.device }
        return UserDefaults.standard.string(forKey: "\(savedKey).\(userID)") ?? ReadAloudText.device
    }

    static func choose(_ voice: String, for userID: String?) {
        guard let userID, !userID.isEmpty else { return }
        UserDefaults.standard.set(voice, forKey: "\(savedKey).\(userID)")
    }

    /// Reads `text` aloud, or stops it when it is the one reading. A `preview` reads with that provider,
    /// model and voice instead of the saved ones, without saving them. A `bot` route reads with the voice saved
    /// for the person's own Bot: a failure is shown, never read on by another voice.
    func toggle(id: String, text: String, session: AuthSession, preview: (provider: String, choice: SpeechChoice)? = nil,
                bot: BotReadRoute? = nil, onError: @escaping (String) -> Void) {
        if readingID == id { stop(); return }
        guard !LiveCallCenter.shared.active else { return onError(String(localized: "End the call to hear this.")) }
        reserveNote = nil
        let parts = ReadAloudText.chunks(ReadAloudText.speakable(text))
        // Nothing to hear leaves whatever is playing alone.
        guard !parts.isEmpty else { return }
        stop()
        LivePreviewPlayer.stopPlaying()
        let token = session.token
        let userID = session.user?.id
        let offer = VoiceOffer.shared
        let consent = session.aiConsentAccepted
        let voice = bot.map { $0.reader } ?? preview?.provider ?? ReadAloudText.voice(chosen: Self.chosen(for: userID), offered: offer.capabilities(for: token, consent: consent),
                                        keys: offer.keys(for: token, consent: consent))
        readingID = id
        watch(session, token: token, userID: userID, id: id)
        task = Task {
            defer { if readingID == id { readingID = nil; deactivate() } }
            do {
                try AVAudioSession.sharedInstance().setCategory(.playback, mode: .spokenAudio)
                try AVAudioSession.sharedInstance().setActive(true)
                var reader = voice
                var index = 0
                while index < parts.count {
                    let part = parts[index]
                    try Task.checkCancellation()
                    guard session.token == token else { throw CancellationError() }
                    if reader == ReadAloudText.device {
                        await speak(part, voice: bot?.deviceVoice)
                    } else if case .bot(let botId, let teamId, let revision, let backup) = bot {
                        guard let token else { throw CancellationError() }
                        // A refusal, a changed revision (409) included, ends the reading: it is never sent again.
                        let answer = try await BotVoiceAPI.speech(botId: botId, text: part, teamId: teamId, token: token, ifRevision: revision,
                                                                  reserveRevision: backup?.revision)
                        try Task.checkCancellation()
                        if answer.reserveUsed, let backup { reserveNote = (id, backup.provider) }
                        try await play(answer.audio)
                    } else {
                        guard let token else { throw CancellationError() }
                        let audio: Data
                        do {
                            // The account's backup goes only with a read of the provider it backs, never with a preview.
                            let backup = preview == nil ? await VoiceReserveStore.shared.readAloudMarks(token: token, primary: reader, consent: consent) : nil
                            let answer = try await VoiceAPI.speech(text: part, provider: reader, token: token, choice: preview?.choice,
                                                                   reserve: backup?.marks ?? [:])
                            if answer.reserveUsed, let backup { reserveNote = (id, backup.provider) }
                            audio = answer.audio
                        } catch let refused as VoiceAPI.Refused where ReadAloudText.goesOnWithDevice(code: refused.code, preview: preview != nil) {
                            // The server stopped reading with this provider: the reply goes on with the phone from this part.
                            reader = ReadAloudText.device
                            Task { await offer.refresh(token: token, consent: consent, force: true) }
                            continue
                        }
                        try Task.checkCancellation()
                        try await play(audio)
                    }
                    index += 1
                }
            } catch is CancellationError {
            } catch {
                // Stop during synthesis cancels the request, which URLSession reports as its own error.
                if !Task.isCancelled { onError(bot == nil ? error.localizedDescription : BotVoiceAPI.message(for: error)) }
            }
        }
    }

    /// Signing out or switching accounts stops the reading, so the next person never hears it.
    private func watch(_ session: AuthSession, token: String?, userID: String?, id: String) {
        withObservationTracking {
            _ = session.user?.id
            _ = session.token
        } onChange: {
            Task { @MainActor in
                guard self.readingID == id else { return }
                if session.token != token || session.user?.id != userID { self.stop() } else { self.watch(session, token: token, userID: userID, id: id) }
            }
        }
    }

    func stop() {
        task?.cancel()
        task = nil
        readingID = nil
        reserveNote = nil
        synthesizer.stopSpeaking(at: .immediate)
        player?.stop()
        player = nil
        finished?.continuation.resume(returning: false)
        finished = nil
        deactivate()
    }

    private func speak(_ text: String, voice: String? = nil) async {
        let utterance = AVSpeechUtterance(string: text)
        utterance.voice = voice.flatMap(AVSpeechSynthesisVoice.init(identifier:)) ?? AVSpeechSynthesisVoice(language: Locale.preferredLanguages.first)
        _ = await withCheckedContinuation { continuation in
            finished = (ObjectIdentifier(utterance), utterance, continuation)
            synthesizer.speak(utterance)
        }
    }

    /// Throws when the audio cannot be played, so the next part is not paid for in vain.
    private func play(_ audio: Data) async throws {
        let player = try AVAudioPlayer(data: audio)
        player.delegate = self
        self.player = player
        let played = await withCheckedContinuation { continuation in
            finished = (ObjectIdentifier(player), player, continuation)
            if !player.play() { resume(ObjectIdentifier(player), played: false) }
        }
        try Task.checkCancellation()
        if !played { throw CocoaError(.fileReadCorruptFile) }
    }

    private func resume(_ owner: ObjectIdentifier, played: Bool) {
        guard let current = finished, current.owner == owner else { return }
        finished = nil
        current.continuation.resume(returning: played)
    }

    private func deactivate() {
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        let owner = ObjectIdentifier(utterance)
        Task { @MainActor in self.resume(owner, played: true) }
    }

    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
        let owner = ObjectIdentifier(utterance)
        Task { @MainActor in self.resume(owner, played: false) }
    }

    nonisolated func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        let owner = ObjectIdentifier(player)
        Task { @MainActor in self.resume(owner, played: flag) }
    }

    nonisolated func audioPlayerDecodeErrorDidOccur(_ player: AVAudioPlayer, error: Error?) {
        let owner = ObjectIdentifier(player)
        Task { @MainActor in self.resume(owner, played: false) }
    }
}

/// How a reply of the person's own Bot is read once the server offers Bot voices: this iPhone's voice, or the
/// provider voice saved for the Bot, read by the server with the person's key.
enum BotReadRoute: Equatable {
    case device(voice: String?)
    /// `revision`: the Bot's read aloud revision read before the reading, sent with each of its parts.
    /// `backup`: the backup in force for that revision, and its provider (MEP-1449).
    case bot(id: String, teamId: String, revision: String, backup: BotReadBackup? = nil)

    var reader: String {
        if case .device = self { return ReadAloudText.device }
        return "bot"
    }

    var deviceVoice: String? {
        if case .device(let voice) = self { return voice }
        return nil
    }
}

struct BotReadBackup: Equatable {
    let revision: String
    let provider: String
}

/// "Listen" under a Bot's finished reply, shown only while the server offers voice.
struct ReadAloudButton: View {
    @Environment(AuthSession.self) private var session
    let id: String
    let text: String
    /// The reply's Bot when the person owns it; nil reads with the person's own choice, as before.
    var bot: (id: String, teamId: String)? = nil
    @State private var failure: String?
    private var reader: ReadAloud { .shared }

    var body: some View {
        Group {
            if VoiceOffer.shared.capabilities(for: session.token, consent: session.aiConsentAccepted) != nil,
               !ReadAloudText.speakable(text).isEmpty {
                let reading = reader.readingID == id
                HStack(spacing: 4) {
                    Button {
                        tap()
                    } label: {
                        Image(systemName: reading ? "stop.fill" : "speaker.wave.2")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                            .frame(width: 28, height: 28)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(reading ? Text("Stop reading") : Text("Read aloud"))
                    if let note = reader.reserveNote, note.id == id {
                        Text("Read by the backup, \(BotVoiceWords.providerName(note.provider))")
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                            .accessibilityIdentifier("readAloud.backupUsed")
                    }
                }
            }
        }
        .task(id: session.token) { await VoiceOffer.shared.refresh(token: session.token, consent: session.aiConsentAccepted) }
        .alert("Could not read the reply aloud", isPresented: Binding(get: { failure != nil }, set: { if !$0 { failure = nil } })) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(failure ?? "")
        }
    }

    /// Without Bot voices on the server, or for a Bot of someone else, the person's own choice reads as before.
    /// With them, the Bot's read aloud decides: off says so, and a voice that fails is never replaced.
    private func tap() {
        guard let bot, reader.readingID != id else {
            reader.toggle(id: id, text: text, session: session) { failure = $0 }
            return
        }
        let token = session.token
        Task {
            switch await BotVoiceAreasStore.shared.load(token: token, teamId: bot.teamId, consent: session.aiConsentAccepted) {
            case .absent:
                reader.toggle(id: id, text: text, session: session) { failure = $0 }
            case .unknown:
                failure = BotVoiceWords.refusal("unreachable")
            case .offered:
                guard let token, session.token == token else { return }
                let reserve = VoiceOffer.shared.capabilities(for: token, consent: session.aiConsentAccepted)?.reserve
                let view: BotVoiceView
                do {
                    view = try await BotVoiceAPI.view(.readAloud, botId: bot.id, teamId: bot.teamId, token: token, reserve: reserve?.readAloud != nil)
                } catch {
                    failure = BotVoiceAPI.message(for: error)
                    return
                }
                guard session.token == token, case .readAloud(let read) = view.value else { return }
                guard read.enabled else { failure = BotVoiceWords.refusal("bot_voice_off"); return }
                switch read.choice {
                case nil: reader.toggle(id: id, text: text, session: session) { failure = $0 }
                case .device(let voice)?: reader.toggle(id: id, text: text, session: session, bot: .device(voice: voice)) { failure = $0 }
                case .cloud(let provider, _, _, _)?:
                    let backup = view.reserve.flatMap { saved in
                        saved.inForce(primary: provider, offer: reserve, area: .readAloud)
                            ? BotReadBackup(revision: view.revision, provider: saved.reserve.destination) : nil
                    }
                    reader.toggle(id: id, text: text, session: session, bot: .bot(id: bot.id, teamId: bot.teamId, revision: view.revision, backup: backup)) { failure = $0 }
                }
            }
        }
    }
}

/// Settings -> Voice -> Read aloud: the phone's voice, or a provider the person has a working key for.
struct ReadAloudPicker: View {
    @Environment(AuthSession.self) private var session
    @State private var switching = false
    @State private var switchFailed = false
    let voice: VoiceCapabilities
    let keys: [VoiceKey]
    let userID: String?
    @State private var saved: String?

    var body: some View {
        let usable = voice.tts.filter { provider in keys.contains { $0.provider == provider && $0.working } }
        let current = saved ?? ReadAloud.chosen(for: userID)
        let shown = usable.contains(current) ? current : ReadAloudText.device
        Section {
            Picker("Read aloud", selection: Binding(get: { shown }, set: { value in
                guard !switching, value != current else { return }
                switching = true
                Task {
                    defer { switching = false }
                    do {
                        if voice.reserve?.readAloud != nil {
                            try await VoiceReserveStore.shared.clearBeforeSwitch(.readAloud, session: session)
                        }
                        ReadAloud.choose(value, for: userID)
                        saved = value
                    } catch { switchFailed = true }
                }
            })) {
                Text("This phone’s voice (free)").tag(ReadAloudText.device)
                ForEach(usable, id: \.self) { provider in
                    Text(VoiceKey.names[provider] ?? provider).tag(provider)
                }
            }
            .disabled(switching)
            .alert("Could not change the backup", isPresented: $switchFailed) { Button("OK", role: .cancel) {} }
            if shown != ReadAloudText.device, voice.speechVoices.contains(shown) {
                // One picker per provider, so an answer for the previous one never shows under the next.
                SpeechVoicePicker(provider: shown).id(shown)
            }
        } footer: {
            Text("Used by the listen button under each reply. A provider voice is billed to your key; the phone’s voice is free and stays on this phone.")
        }
        if voice.reserve?.readAloud != nil {
            VoiceReserveSection(area: .readAloud, voice: voice, keys: keys, primary: shown == ReadAloudText.device ? nil : shown)
                .id(shown).disabled(switching)
        }
    }
}
