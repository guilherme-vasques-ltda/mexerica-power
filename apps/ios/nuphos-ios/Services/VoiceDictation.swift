// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import AVFoundation
import Foundation
import Observation
#if os(iOS)
import UIKit
#endif

/// One voice-input take in the composer: record from the microphone while
/// sampling its level for the waveform, then hand the audio to Whisper.
@Observable
final class VoiceDictation {
    enum Phase { case starting, recording, transcribing }

    enum Failure: LocalizedError {
        case microphoneDenied

        var errorDescription: String? {
            String(localized: "Allow microphone access for Mexerica in Settings to use voice input.")
        }
    }

    private(set) var phase = Phase.starting
    /// Microphone level per sample, 0...1, oldest first.
    private(set) var levels: [CGFloat] = []
    private(set) var startedAt = Date()

    @ObservationIgnored private var recorder: AVAudioRecorder?
    @ObservationIgnored private var meter: Task<Void, Never>?
    /// The audio session is this take's. Once given back, ending or cancelling another try must not cut a live call
    /// or a reply read aloud.
    @ObservationIgnored private var holdsAudio = false
    /// The words did not arrive, and the recording is kept for another try.
    @ObservationIgnored private(set) var canRetry = false
    @ObservationIgnored let file = FileManager.default.temporaryDirectory
        .appendingPathComponent("dictation-\(UUID().uuidString).m4a")

    /// A take nothing holds any more leaves no recording behind, however its chat went away.
    deinit { try? FileManager.default.removeItem(at: file) }

    func start() async throws {
        guard await AVAudioApplication.requestRecordPermission() else { throw Failure.microphoneDenied }
        try Task.checkCancellation()
        holdsAudio = true
        #if os(iOS)
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.record, mode: .default)
        try session.setActive(true)
        // The recording ends when the screen locks, so it stays on meanwhile.
        #if !NUPHOS_SHARE_EXTENSION
        UIApplication.shared.isIdleTimerDisabled = true
        #endif
        #endif
        let recorder = try AVAudioRecorder(url: file, settings: [
            AVFormatIDKey: kAudioFormatMPEG4AAC,
            AVSampleRateKey: 16_000,
            AVNumberOfChannelsKey: 1,
            AVEncoderAudioQualityKey: AVAudioQuality.medium.rawValue,
        ])
        recorder.isMeteringEnabled = true
        recorder.record()
        self.recorder = recorder
        phase = .recording
        startedAt = Date()
        meter = Task { [weak self] in
            while !Task.isCancelled, let self, let recorder = self.recorder {
                recorder.updateMeters()
                // -50 dB and below reads as silence.
                let level = max(0, min(1, (CGFloat(recorder.averagePower(forChannel: 0)) + 50) / 50))
                self.levels.append(level)
                if self.levels.count > 200 { self.levels.removeFirst(self.levels.count - 200) }
                try? await Task.sleep(for: .milliseconds(60))
            }
        }
    }

    /// Stops recording and returns what was said. When another try may work, `canRetry` is true and the recording
    /// stays on this iPhone, to `finish` again or to `discard`; otherwise it is deleted here.
    func finish(token: String, teamId: String?, consent: Bool = false) async throws -> String {
        stopRecording()
        phase = .transcribing
        canRetry = false
        defer { if !canRetry { discard() } }
        do {
            // Mexerica: without a team, only the person's own voice key or this iPhone (MEP-198).
            guard let teamId else { return try await VoiceToText.transcribePersonal(file, token: token, consent: consent) }
            do { return try await Whisper.transcribe(file, token: token, teamId: teamId, consent: consent) } catch { throw await VoiceToText.explain(error, token: token) }
        } catch {
            canRetry = !Task.isCancelled && Self.mayPass(error)
            throw error
        }
    }

    func cancel() {
        stopRecording()
        discard()
    }

    /// Deletes the recording.
    func discard() { try? FileManager.default.removeItem(at: file) }

    /// Deletes the recordings left by an app that was closed during a take. Called once, at launch, before any take
    /// can start, so none being recorded is ever among them.
    static func deleteLeftovers(in directory: URL = FileManager.default.temporaryDirectory) {
        for name in (try? FileManager.default.contentsOfDirectory(atPath: directory.path)) ?? [] where name.hasPrefix("dictation-") {
            try? FileManager.default.removeItem(at: directory.appendingPathComponent(name))
        }
    }

    /// Whether sending the same recording again may work. A missing key, a plan or a recording that is too long
    /// would only be refused again.
    private static func mayPass(_ error: Error) -> Bool {
        switch error {
        case let failure as Whisper.Failure: failure.canRetry
        case let refused as VoiceAPI.Refused: VoiceToTextChoice.mayPass(status: refused.status, code: refused.code)
        case NuphosAPI.Failure.invalidResponse, is URLError: true
        default: false
        }
    }

    private func stopRecording() {
        guard holdsAudio else { return }
        holdsAudio = false
        meter?.cancel()
        recorder?.stop()
        recorder = nil
        #if os(iOS)
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        #if !NUPHOS_SHARE_EXTENSION
        UIApplication.shared.isIdleTimerDisabled = false
        #endif
        #endif
    }
}

/// Transcription by OpenAI Whisper through Nuphos, which holds the key and
/// keeps voice input to teams with a subscription.
enum Whisper {
    /// The transcription prompt, editable in Account. Whisper copies its
    /// spelling and style, so it lists names Whisper would otherwise guess at.
    /// Whisper reads only its last 224 tokens.
    static let promptKey = "whisper-prompt"
    static let defaultPrompt = "Mexerica, Claude Code, Codex, GitHub, Linear, Slack, Discord."

    struct Failure: LocalizedError {
        let errorDescription: String?
        /// The same recording may work on another try.
        var canRetry = false
    }

    static func transcribe(_ file: URL, token: String, teamId: String, consent: Bool = false) async throws -> String {
        let boundary = UUID().uuidString
        var request = URLRequest(url: NuphosAPI.baseURL(for: token).appending(path: "teams/\(teamId)/voice-transcriptions"))
        request.httpMethod = "POST"
        request.timeoutInterval = 90
        request.setValue("Bearer \(token)", forHTTPHeaderField: "authorization")
        request.setValue("nuphos-ios/\(Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "0")", forHTTPHeaderField: "x-atlas-client")
        request.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "content-type")

        var body = Data()
        let prompt = (UserDefaults.standard.string(forKey: promptKey) ?? defaultPrompt).trimmingCharacters(in: .whitespacesAndNewlines)
        if let words = try await VoiceToText.transcribe(file, token: token, prompt: prompt, consent: consent) { return words }
        if !prompt.isEmpty {
            body.append(Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"prompt\"\r\n\r\n\(prompt)\r\n".utf8))
        }
        body.append(Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"file\"; filename=\"dictation.m4a\"\r\nContent-Type: audio/m4a\r\n\r\n".utf8))
        body.append(try Data(contentsOf: file))
        body.append(Data("\r\n--\(boundary)--\r\n".utf8))

        let (data, response) = try await URLSession.shared.upload(for: request, from: body)
        let json = try? JSONDecoder().decode(JSONValue.self, from: data)
        let status = (response as? HTTPURLResponse)?.statusCode
        switch status {
        case 200: break
        case 401: throw NuphosAPI.Failure.unauthorized
        default:
            throw Failure(errorDescription: json?["error"]?["message"]?.stringValue ?? String(localized: "Mexerica couldn't be reached. Try again."),
                          canRetry: VoiceToTextChoice.mayPass(status: status ?? 0, code: json?["error"]?["code"]?.stringValue))
        }
        guard var text = json?["text"]?.stringValue else {
            throw Failure(errorDescription: String(localized: "The recording couldn't be transcribed."), canRetry: true)
        }
        // Whisper writes Mandarin in Simplified Chinese by default; convert it to Traditional.
        if json?["language"]?.stringValue == "chinese" {
            text = text.applyingTransform(StringTransform("Hans-Hant"), reverse: false) ?? text
        }
        return text.trimmingCharacters(in: .whitespacesAndNewlines)
    }
}
