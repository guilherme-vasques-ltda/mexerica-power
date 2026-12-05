import AVFoundation
import Observation
import SwiftUI

/// What this server offers for voice and the person's working keys, fetched once per sign-in and
/// shared by every listen button instead of one request per reply.
@MainActor @Observable
final class VoiceOffer {
    static let shared = VoiceOffer()
    private(set) var capabilities: VoiceCapabilities?
    private(set) var keys: [VoiceKey] = []
    private var loadedFor: String?
    private var loadedAt = Date.distantPast

    func refresh(token: String?, force: Bool = false) async {
        guard let token else { capabilities = nil; keys = []; loadedFor = nil; return }
        if !force, loadedFor == token, Date().timeIntervalSince(loadedAt) < 300 { return }
        loadedFor = token
        loadedAt = Date()
        capabilities = try? await VoiceAPI.capabilities(token: token)
        keys = capabilities?.keys.isEmpty == false ? (try? await VoiceAPI.keys(token: token)) ?? [] : []
    }
}

/// Reads one reply at a time aloud, with the phone's voice or the provider the person chose.
/// Provider audio is played from memory and never written to disk.
@MainActor @Observable
final class ReadAloud: NSObject, AVSpeechSynthesizerDelegate, AVAudioPlayerDelegate {
    static let shared = ReadAloud()
    static let savedKey = "mexerica.voice.readAloud"

    private(set) var readingID: String?
    private let synthesizer = AVSpeechSynthesizer()
    private var player: AVAudioPlayer?
    private var finished: CheckedContinuation<Void, Never>?
    private var task: Task<Void, Never>?

    override init() {
        super.init()
        synthesizer.delegate = self
    }

    static var chosen: String {
        get { UserDefaults.standard.string(forKey: savedKey) ?? ReadAloudText.device }
        set { UserDefaults.standard.set(newValue, forKey: savedKey) }
    }

    func toggle(id: String, text: String, token: String?, onError: @escaping (String) -> Void) {
        if readingID == id { stop(); return }
        stop()
        let offer = VoiceOffer.shared
        let voice = ReadAloudText.voice(chosen: Self.chosen, offered: offer.capabilities, keys: offer.keys)
        let parts = ReadAloudText.chunks(ReadAloudText.speakable(text))
        guard !parts.isEmpty else { return }
        readingID = id
        task = Task {
            defer { if readingID == id { readingID = nil; deactivate() } }
            do {
                try AVAudioSession.sharedInstance().setCategory(.playback, mode: .spokenAudio)
                try AVAudioSession.sharedInstance().setActive(true)
                for part in parts {
                    try Task.checkCancellation()
                    if voice == ReadAloudText.device {
                        await speak(part)
                    } else {
                        guard let token else { throw CancellationError() }
                        let audio = try await VoiceAPI.speech(text: part, provider: voice, token: token)
                        try Task.checkCancellation()
                        try await play(audio)
                    }
                }
            } catch is CancellationError {
            } catch {
                onError(error.localizedDescription)
            }
        }
    }

    func stop() {
        task?.cancel()
        task = nil
        readingID = nil
        synthesizer.stopSpeaking(at: .immediate)
        player?.stop()
        player = nil
        resume()
        deactivate()
    }

    private func speak(_ text: String) async {
        await withCheckedContinuation { continuation in
            finished = continuation
            let utterance = AVSpeechUtterance(string: text)
            utterance.voice = AVSpeechSynthesisVoice(language: Locale.preferredLanguages.first)
            synthesizer.speak(utterance)
        }
    }

    private func play(_ audio: Data) async throws {
        let player = try AVAudioPlayer(data: audio)
        player.delegate = self
        self.player = player
        await withCheckedContinuation { continuation in
            finished = continuation
            if !player.play() { resume() }
        }
    }

    private func resume() {
        finished?.resume()
        finished = nil
    }

    private func deactivate() {
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        Task { @MainActor in self.resume() }
    }

    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
        Task { @MainActor in self.resume() }
    }

    nonisolated func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        Task { @MainActor in self.resume() }
    }

    nonisolated func audioPlayerDecodeErrorDidOccur(_ player: AVAudioPlayer, error: Error?) {
        Task { @MainActor in self.resume() }
    }
}

/// "Listen" under a Bot's finished reply, shown only while the server offers voice.
struct ReadAloudButton: View {
    @Environment(AuthSession.self) private var session
    let id: String
    let text: String
    @State private var failure: String?
    private var reader: ReadAloud { .shared }

    var body: some View {
        Group {
            if VoiceOffer.shared.capabilities != nil {
                let reading = reader.readingID == id
                Button {
                    reader.toggle(id: id, text: text, token: session.token) { failure = $0 }
                } label: {
                    Image(systemName: reading ? "stop.fill" : "speaker.wave.2")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .frame(width: 28, height: 28)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(reading ? Text("Stop reading") : Text("Read aloud"))
            }
        }
        .task(id: session.token) { await VoiceOffer.shared.refresh(token: session.token) }
        .alert("Could not read the reply aloud", isPresented: Binding(get: { failure != nil }, set: { if !$0 { failure = nil } })) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(failure ?? "")
        }
    }
}

/// Settings -> Voice -> Read aloud: the phone's voice, or a provider the person has a working key for.
struct ReadAloudPicker: View {
    let voice: VoiceCapabilities
    let keys: [VoiceKey]
    @State private var chosen = ReadAloud.chosen

    var body: some View {
        let usable = voice.tts.filter { provider in keys.contains { $0.provider == provider && $0.working } }
        Section {
            Picker("Read aloud", selection: $chosen) {
                Text("This phone’s voice (free)").tag(ReadAloudText.device)
                ForEach(usable, id: \.self) { provider in
                    Text(VoiceKey.names[provider] ?? provider).tag(provider)
                }
            }
            .onChange(of: chosen) { _, value in ReadAloud.chosen = value }
        } footer: {
            Text("Used by the listen button under each reply. A provider voice is billed to your key; the phone’s voice is free and stays on this phone.")
        }
        .onAppear { if !usable.contains(chosen) { chosen = ReadAloudText.device } }
    }
}
