import SwiftUI

/// Settings -> Voice -> audio and video transcription: the person's own key and the managed minutes
/// used this month. Shown only where the server offers one of them.
struct TranscriptionSettingsSection: View {
    /// The whole section on the earlier screen; on the Voice screen in blocks, the block with the
    /// minutes and, apart, the Mamute account among the connected accounts.
    enum Part { case whole, block, account }

    @Environment(AuthSession.self) private var session
    let offer: TranscriptionCapabilities
    var part: Part = .whole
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
            if part == .account { VoiceUsesLine(uses: [.transcription]) }
            if part == .block {
                Text("Mamute keeps the audio and the text for 7 days and deletes them on its own; there is no way to delete them sooner.")
                    .foregroundStyle(.secondary)
            }
            if part != .account, offer.managed, let usage {
                Text(TranscriptionText.used(usage))
                if usage.quotaExceeded {
                    Text(TranscriptionText.quotaExceeded(usage, offer: offer)).foregroundStyle(Theme.attention)
                }
                if let translation = usage.translation {
                    Text(TranscriptionText.translation(translation))
                    if translation.quotaExceeded {
                        Text(TranscriptionText.translationExceeded).foregroundStyle(Theme.attention)
                    }
                }
            }
            if part != .block, offer.personalKey {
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
            switch part {
            case .whole: Text("Audio and video transcription")
            case .block: Text("Transcribe audio and video")
            case .account: Text(verbatim: "Mamute")
            }
        } footer: {
            if part == .block {
                Text("Your Bots can turn the audio and video messages they receive into text.")
            } else if part == .whole, offer.personalKey {
                Text("Mamute keeps the audio and the text for 7 days and deletes them on its own; there is no way to delete them sooner.")
            }
        }
        .listRowBackground(Theme.surface)
        .task {
            if part != .account, offer.managed { usage = await TranscriptionAPI.usage(token: session.token) }
            if part != .block, offer.personalKey { await reload() }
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

/// A transcription key saved while the server took one, shown where it no longer does: it can only be removed.
struct SavedTranscriptionKeySection: View {
    @Environment(AuthSession.self) private var session
    @State private var busy = false
    @State private var failure: String?

    var body: some View {
        if let saved = VoiceOffer.shared.transcriptionKeyToRemove(for: session.token) {
            Section {
                HStack {
                    Text(saved.working ? "Key ending in \(saved.last4)" : "Key ending in \(saved.last4) stopped working")
                    Spacer()
                    Button("Remove", role: .destructive) { remove() }
                        .buttonStyle(.borderless)
                        .disabled(busy)
                }
                if let failure { Text(failure).foregroundStyle(Theme.attention) }
            } header: {
                Text("Audio and video transcription")
            } footer: {
                Text("Transcription with your own key is off right now. You can still remove the key you saved.")
            }
            .listRowBackground(Theme.surface)
        }
    }

    private func remove() {
        guard let token = session.token, !busy else { return }
        busy = true
        failure = nil
        Task {
            defer { busy = false }
            do { try await TranscriptionAPI.removeKey(token: token) } catch { failure = TranscriptionAPI.message(for: error) }
            await VoiceOffer.shared.refreshTranscription(token: token)
        }
    }
}
