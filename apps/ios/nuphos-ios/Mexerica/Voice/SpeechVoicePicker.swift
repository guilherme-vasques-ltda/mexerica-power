import SwiftUI

/// The model and voice a provider reads with, saved for the person on the server, and a short
/// preview read with what is shown, billed to the person's key like any reading.
struct SpeechVoicePicker: View {
    @Environment(AuthSession.self) private var session
    let provider: String
    @State private var offer: SpeechVoiceOffer?
    @State private var loading = true
    @State private var loadFailed = false
    @State private var saving = false
    @State private var failure: String?
    private static let previewID = "mexerica-voice-preview"

    var body: some View {
        Group {
            if loadFailed {
                Text("Could not load the voices").foregroundStyle(Theme.attention)
                Button("Try again") { Task { await load() } }
            } else if let offer {
                if offer.models.count > 1 {
                    Picker("Model", selection: Binding(get: { offer.chosen.model ?? "" },
                                                       set: { pick(SpeechChoice(model: $0, voice: offer.chosen.voice)) })) {
                        ForEach(offer.models, id: \.self) { Text($0).tag($0) }
                    }
                    .disabled(saving)
                }
                Picker("Voice", selection: Binding(get: { offer.chosen.voice },
                                                   set: { pick(SpeechChoice(model: offer.chosen.model, voice: $0)) })) {
                    ForEach(offer.voices, id: \.self) { Text(SpeechVoices.label($0)).tag($0) }
                }
                .disabled(saving)
                Button(ReadAloud.shared.readingID == Self.previewID ? String(localized: "Stop preview") : String(localized: "Listen to a preview")) {
                    failure = nil
                    ReadAloud.shared.toggle(id: Self.previewID, text: String(localized: "Hi, I'm Mexerica! I'm here to help you organize your day and bring your ideas to life."),
                                            session: session, preview: (provider, offer.chosen)) { _ in
                        failure = String(localized: "Could not play the preview")
                    }
                }
                .disabled(saving)
                if let failure { Text(failure).foregroundStyle(Theme.attention) }
            } else if loading {
                // An empty view runs no task, so the row that loads the voices has to exist.
                ProgressView()
            }
        }
        .task(id: provider) { await load() }
    }

    private func load() async {
        guard let token = session.token else { loading = false; return }
        loading = true
        loadFailed = false
        do { offer = try await VoiceAPI.speechVoices(token: token)[provider] } catch is CancellationError { return } catch { loadFailed = true }
        loading = false
    }

    private func pick(_ choice: SpeechChoice) {
        guard let token = session.token, choice != offer?.chosen else { return }
        ReadAloud.shared.stop()
        failure = nil
        saving = true
        Task {
            defer { saving = false }
            do {
                offer?.chosen = try await VoiceAPI.saveSpeechVoice(choice, provider: provider, token: token)
            } catch {
                failure = String(localized: "Could not save the voice")
            }
        }
    }
}
