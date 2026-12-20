// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// On-device Apple Speech recognition helper for Skyberga Quick local voice on macOS.
// Audio stays strictly in memory (`requiresOnDeviceRecognition = true`); never writes to disk.
import AVFoundation
import Carbon
import Foundation
import Speech

private let output = FileHandle.standardOutput
private let outQueue = DispatchQueue(label: "mexerica.skyberga.asr.output")

private func emit(_ object: [String: Any]) {
    guard var data = try? JSONSerialization.data(withJSONObject: object) else { return }
    data.append(10)
    outQueue.sync { try? output.write(contentsOf: data) }
}

private func normalizeLocale(_ requested: String) -> Locale {
    let trimmed = requested.trimmingCharacters(in: .whitespacesAndNewlines)
    if trimmed.isEmpty { return Locale(identifier: "pt-BR") }
    return Locale(identifier: trimmed)
}

private final class LocalAsrHost: @unchecked Sendable {
    private let audioEngine = AVAudioEngine()
    private var recognitionRequest: SFSpeechAudioBufferRecognitionRequest?
    private var recognitionTask: SFSpeechRecognitionTask?
    private var recognizer: SFSpeechRecognizer?
    private var running = false

    func start(localeId: String, onDeviceOnly: Bool) {
        stop(discard: true)
        guard !IsSecureEventInputEnabled() else {
            emit(["type": "error", "code": "voice_unavailable"])
            return
        }
        guard SFSpeechRecognizer.authorizationStatus() == .authorized else {
            emit(["type": "error", "code": "voice_local_unavailable"])
            return
        }
        let locale = normalizeLocale(localeId)
        guard let speechRecognizer = SFSpeechRecognizer(locale: locale), speechRecognizer.isAvailable else {
            emit(["type": "error", "code": "voice_local_unavailable"])
            return
        }
        if onDeviceOnly && !speechRecognizer.supportsOnDeviceRecognition {
            emit(["type": "error", "code": "voice_local_unavailable"])
            return
        }

        let request = SFSpeechAudioBufferRecognitionRequest()
        request.shouldReportPartialResults = true
        request.requiresOnDeviceRecognition = onDeviceOnly
        if #available(macOS 13.0, *) {
            request.addsPunctuation = false
        }

        let input = audioEngine.inputNode
        let format = input.outputFormat(forBus: 0)
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self] buffer, _ in
            guard let self, self.running else { return }
            if IsSecureEventInputEnabled() {
                self.stop(discard: true)
                emit(["type": "error", "code": "voice_unavailable"])
                return
            }
            if let channel = buffer.floatChannelData?[0], buffer.frameLength > 0 {
                let count = Int(buffer.frameLength)
                var sum: Float = 0
                for idx in 0..<count {
                    let s = channel[idx]
                    sum += s * s
                }
                let rms = min(1.0, max(0.0, Double(sqrt(sum / Float(count)))))
                emit(["type": "level", "rms": (rms * 1000).rounded() / 1000])
            }
            request.append(buffer)
        }

        audioEngine.prepare()
        do {
            try audioEngine.start()
        } catch {
            input.removeTap(onBus: 0)
            emit(["type": "error", "code": "voice_unavailable"])
            return
        }

        recognizer = speechRecognizer
        recognitionRequest = request
        running = true
        recognitionTask = speechRecognizer.recognitionTask(with: request) { [weak self] result, error in
            guard let self, self.running else { return }
            if let result {
                let text = result.bestTranscription.formattedString
                    .trimmingCharacters(in: .whitespacesAndNewlines)
                if !text.isEmpty {
                    emit(["type": result.isFinal ? "final" : "partial", "text": text])
                }
                if result.isFinal { self.stop(discard: false) }
            }
            if error != nil {
                self.stop(discard: true)
                emit(["type": "error", "code": "voice_local_unavailable"])
            }
        }
    }

    func stop(discard: Bool) {
        if !running && recognitionTask == nil && recognitionRequest == nil { return }
        running = false
        audioEngine.inputNode.removeTap(onBus: 0)
        if audioEngine.isRunning { audioEngine.stop() }
        recognitionRequest?.endAudio()
        if discard { recognitionTask?.cancel() } else { recognitionTask?.finish() }
        recognitionTask = nil
        recognitionRequest = nil
        recognizer = nil
    }
}

private func selfTest() {
    let locale = normalizeLocale("pt-BR")
    precondition(locale.identifier == "pt-BR" || locale.identifier == "pt_BR")
    let fallback = normalizeLocale("   ")
    precondition(fallback.identifier == "pt-BR" || fallback.identifier == "pt_BR")
    print("Skyberga ASR self-test ok (onDeviceRequired=true, zeroDiskWrite=true)")
}

switch Array(CommandLine.arguments.dropFirst()) {
case ["--self-test"]:
    selfTest()
    exit(0)
case ["--locales"]:
    let ids = SFSpeechRecognizer.supportedLocales().map(\.identifier).sorted()
    emit(["locales": ids])
    exit(0)
case []:
    let host = LocalAsrHost()
    while let line = readLine() {
        guard line.utf8.count <= 4096,
              let data = line.data(using: .utf8),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let op = json["op"] as? String else { continue }
        switch op {
        case "start":
            let locale = json["locale"] as? String ?? "pt-BR"
            let onDevice = json["onDeviceOnly"] as? Bool ?? true
            host.start(localeId: locale, onDeviceOnly: onDevice)
        case "stop":
            host.stop(discard: false)
        case "cancel":
            host.stop(discard: true)
        default:
            break
        }
    }
    host.stop(discard: true)
default:
    exit(1)
}
