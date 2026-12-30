import Foundation
import Speech

/// Dictation turned into text by this iPhone alone: Apple's on-device recognizer reads the recording,
/// so the audio never reaches the network, the server or a provider.
enum OnDeviceSpeech {
    /// Whether this iPhone recognizes its language offline.
    static var available: Bool {
        if let preview { return !preview.isEmpty }
        return recognizer() != nil
    }

    /// The same answer without holding the screen: the system may take a while to say what it has.
    static func checkAvailable() async -> Bool {
        if let preview { return !preview.isEmpty }
        return await Task.detached { recognizer() != nil }.value
    }

    /// `-preview-device-speech <words>` stands in for the recognizer in UI tests; empty is a language it does not know.
    private static var preview: String? {
        #if DEBUG
        UserDefaults.standard.string(forKey: "preview-device-speech")
        #else
        nil
        #endif
    }

    private nonisolated static func recognizer() -> SFSpeechRecognizer? {
        guard let recognizer = SFSpeechRecognizer(locale: Locale.current) ?? SFSpeechRecognizer(),
              VoiceToTextChoice.sameLanguage(recognizer.locale, Locale.current),
              recognizer.supportsOnDeviceRecognition else { return nil }
        return recognizer
    }

    static func transcribe(_ file: URL) async throws -> String {
        if let preview { return preview }
        guard await authorized() else {
            throw Whisper.Failure(errorDescription: String(localized: "Allow speech recognition for Mexerica in Settings to dictate with this iPhone."))
        }
        guard let recognizer = recognizer(), recognizer.isAvailable else {
            throw Whisper.Failure(errorDescription: String(localized: "This iPhone cannot recognize your language offline. Pick another option in Settings > Voice."))
        }
        let request = SFSpeechURLRecognitionRequest(url: file)
        request.requiresOnDeviceRecognition = true
        request.shouldReportPartialResults = false
        request.addsPunctuation = true
        let reading = Reading()
        return try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<String, Error>) in
                guard reading.wait(continuation) else { return }
                reading.attach(recognizer.recognitionTask(with: request) { result, error in
                    if let result, result.isFinal {
                        reading.finish(.success(result.bestTranscription.formattedString))
                    } else if let error {
                        // Nothing heard is an empty take, as with the server's dictation.
                        reading.finish(OnDeviceSpeechResult.silent(error) ? .success("") : .failure(Whisper.Failure(
                            errorDescription: String(localized: "This iPhone could not turn the recording into text. Try again."), canRetry: true)))
                    }
                })
            }
        } onCancel: {
            reading.cancel()
        }
    }

    private static func authorized() async -> Bool {
        switch SFSpeechRecognizer.authorizationStatus() {
        case .authorized: return true
        case .notDetermined:
            return await withCheckedContinuation { continuation in
                SFSpeechRecognizer.requestAuthorization { continuation.resume(returning: $0 == .authorized) }
            }
        default: return false
        }
    }

    /// One answer per take, whichever comes first: the result, an error or a cancel.
    private nonisolated final class Reading: @unchecked Sendable {
        private let lock = NSLock()
        private var continuation: CheckedContinuation<String, Error>?
        private var task: SFSpeechRecognitionTask?
        private var cancelled = false

        /// False when the take was already cancelled, which answers it at once.
        func wait(_ continuation: CheckedContinuation<String, Error>) -> Bool {
            lock.lock()
            if cancelled {
                lock.unlock()
                continuation.resume(throwing: CancellationError())
                return false
            }
            self.continuation = continuation
            lock.unlock()
            return true
        }

        func attach(_ task: SFSpeechRecognitionTask) {
            lock.lock()
            self.task = task
            let stop = cancelled
            lock.unlock()
            if stop { task.cancel() }
        }

        func finish(_ result: Result<String, Error>) {
            lock.lock()
            let waiting = continuation
            continuation = nil
            lock.unlock()
            waiting?.resume(with: result)
        }

        func cancel() {
            lock.lock()
            cancelled = true
            let running = task
            lock.unlock()
            running?.cancel()
            finish(.failure(CancellationError()))
        }
    }
}

/// How the recognizer's errors are read, kept free of the recognizer so it is tested alone.
enum OnDeviceSpeechResult {
    /// "No speech detected" from Apple's recognizer.
    static func silent(_ error: Error) -> Bool {
        let error = error as NSError
        return error.domain == "kAFAssistantErrorDomain" && error.code == 1110
    }
}
