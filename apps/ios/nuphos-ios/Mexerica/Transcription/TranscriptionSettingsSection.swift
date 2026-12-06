import SwiftUI

/// Settings -> Voice -> audio and video transcription: the person's own key and the managed minutes
/// used this month. Shown only where the server offers one of them.
struct TranscriptionSettingsSection: View {
    @Environment(AuthSession.self) private var session
    let offer: TranscriptionCapabilities
    @State private var usage: TranscriptionUsage?
    /// Nil until read, so a failed read never looks like "no key".
    @State private var key: VoiceKey??
    @State private var keyFailed = false
    @State private var draft = ""
    @State private var busy = false
    @State private var testing = false
    @State private var tested: VoiceKeyTest?
    @State private var failure: String?

    var body: some View {
        Section {
            if offer.managed, let usage {
                Text(TranscriptionText.used(usage))
                if usage.quotaExceeded {
                    Text(TranscriptionText.quotaExceeded(usage, overage: offer.overage)).foregroundStyle(Theme.attention)
                }
            }
            if offer.personalKey {
                if let key {
                    VoiceKeyRows(saved: key, tested: tested, testing: testing, busy: busy, draft: $draft,
                                 onTest: test, onRemove: { run { try await TranscriptionAPI.removeKey(token: $0); return nil } },
                                 onSave: { text in run { try await TranscriptionAPI.saveKey(text, token: $0) } })
                } else if keyFailed {
                    Text("Could not load your saved keys.").foregroundStyle(Theme.attention)
                    Button("Try again") { Task { await reload() } }
                } else {
                    Text("Loading your saved keys…").foregroundStyle(.secondary)
                }
                if let failure { Text(failure).foregroundStyle(Theme.attention) }
            }
        } header: {
            Text("Audio and video transcription")
        } footer: {
            if offer.personalKey {
                Text("Mamute keeps the audio and the text for 7 days and deletes them on its own; there is no way to delete them sooner.")
            }
        }
        .listRowBackground(Theme.surface)
        .task {
            if offer.managed { usage = await TranscriptionAPI.usage(token: session.token) }
            if offer.personalKey { await reload() }
        }
    }

    private func test() {
        guard let token = session.token, !busy else { return }
        busy = true
        testing = true
        tested = nil
        failure = nil
        Task {
            defer { busy = false; testing = false }
            do {
                let fresh = try await TranscriptionAPI.testKey(token: token)
                key = fresh
                tested = VoiceKeyTest(fresh)
            } catch {
                tested = VoiceKeyTest(transcriptionFailure: error)
            }
        }
    }

    /// The confirmed answer shows at once, even if reading the key again fails.
    private func run(_ action: @escaping (String) async throws -> VoiceKey?) {
        guard let token = session.token, !busy else { return }
        busy = true
        tested = nil
        failure = nil
        Task {
            defer { busy = false }
            do { key = .some(try await action(token)) } catch { failure = TranscriptionAPI.message(for: error) }
            await reload()
        }
    }

    private func reload() async {
        guard let token = session.token else { return }
        do {
            key = .some(try await TranscriptionAPI.key(token: token))
            keyFailed = false
        } catch {
            keyFailed = key == nil
        }
    }
}
