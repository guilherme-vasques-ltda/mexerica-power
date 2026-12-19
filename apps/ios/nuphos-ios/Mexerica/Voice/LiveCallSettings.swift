import SwiftUI

/// Settings -> Voice -> Live calls: the provider, model and voice of a call with a Bot, saved on this phone
/// per account. Only providers with live calls on the server and a working key are listed.
struct LiveCallSettingsSection: View {
    @Environment(AuthSession.self) private var session
    let voice: VoiceCapabilities
    let keys: [VoiceKey]
    /// False on the Voice screen in blocks, where the block above already names the call.
    var titled = true

    @State private var provider: String?
    @State private var options: LiveCallOptions?
    @State private var model: String?
    @State private var chosenVoice: String?
    @State private var failure: String?
    @State private var loading = false
    /// The read whose answer may still be shown: a read the key or provider replaced writes nothing.
    @State private var loadGeneration = 0
    @State private var previewing = false
    @State private var player = LivePreviewPlayer()
    @State private var previewTask: Task<Void, Never>?
    /// The sample whose end may bring the button back: an older one ending leaves a newer one alone.
    @State private var previewGeneration = 0
    @State private var silence: Int?
    /// Whether Google's terms for Gemini calls are accepted; nil until read.
    @State private var geminiAccepted: Bool?
    @State private var showingTerms = false
    /// Whether Gemini calls may reach the Bot; nil until read, and where the server has no such choice.
    @State private var geminiBot: GeminiBotChoice?

    private var userID: String? { session.user?.id }

    var body: some View {
        let providers = LiveCallModel.providers(offer: voice, keys: keys)
        if !providers.isEmpty {
            let current = provider.flatMap { providers.contains($0) ? $0 : nil } ?? LiveCallChoice.provider(for: userID, offered: providers)
            Section {
                if providers.count > 1 {
                    Picker("Provider", selection: Binding(get: { current ?? "" }, set: { value in
                        LiveCallChoice.setProvider(value, for: userID)
                        provider = value
                    })) {
                        ForEach(providers, id: \.self) { Text(VoiceKey.names[$0] ?? $0).tag($0) }
                    }
                } else if let current {
                    LabeledContent("Provider", value: VoiceKey.names[current] ?? current)
                }
                if let note = LiveCallModel.note(provider: current) {
                    Text(note).font(.footnote).foregroundStyle(.secondary)
                }
                if current == "google", geminiAccepted == false {
                    Button("Accept Google's terms") { showingTerms = true }
                }
                if current == "google" {
                    GeminiBotRows(choice: $geminiBot)
                }
                if let choices = voice.relay?.silenceChoices, !choices.isEmpty {
                    Picker("End the call after silence", selection: Binding(
                        get: { silence ?? LiveCallModel.silence(saved: LiveCallChoice.silence(for: userID), offer: voice.relay)
                            ?? (choices.contains(voice.silenceSeconds) ? voice.silenceSeconds : choices[0]) },
                        set: { value in
                            LiveCallChoice.setSilence(value, for: userID)
                            silence = value
                        })) {
                        ForEach(choices, id: \.self) { Text(Self.silenceName($0)).tag($0) }
                    }
                }
                if let options, options.provider == current, let current {
                    Picker("Model", selection: Binding(get: { model ?? options.model(saved: nil) ?? "" }, set: { value in
                        LiveCallChoice(userID: userID, provider: current).setModel(value)
                        model = value
                    })) {
                        ForEach(options.models, id: \.self) { Text($0).tag($0) }
                    }
                    HStack {
                        Picker("Voice", selection: Binding(get: { chosenVoice ?? options.voice(saved: nil) ?? "" }, set: { value in
                            LiveCallChoice(userID: userID, provider: current).setVoice(value)
                            chosenVoice = value
                        })) {
                            ForEach(options.voices, id: \.self) { Text($0.capitalized).tag($0) }
                        }
                        Button(previewing ? "Playing…" : "Hear a sample") { preview(current) }
                            .buttonStyle(.borderless)
                            .disabled(previewing)
                    }
                } else if loading {
                    Text("Loading the models of your account…").foregroundStyle(.secondary)
                }
                if let failure {
                    Text(failure).foregroundStyle(Theme.attention)
                    Button("Try again") { Task { await load(current) } }
                }
            } header: {
                if titled { Text("Live calls") }
            } footer: {
                Text("Call the Bot of a chat with the phone button beside the microphone. Calls and voice samples are billed by the provider to your own key.")
            }
            .listRowBackground(Theme.surface)
            .task(id: LiveCallModel.optionsLoad(provider: current, keys: keys)) { await load(current) }
            .task(id: current) { await loadTerms(current) }
            .sheet(isPresented: $showingTerms) {
                GeminiTermsSheet(accept: acceptTerms, decline: { showingTerms = false })
            }
            .onDisappear { stopPreview() }
            if voice.relay?.bergaActs == BergaDriveModel.version {
                BergaDriveSection()
            }
        }
    }

    static func silenceName(_ seconds: Int) -> String {
        seconds < 60 ? String(localized: "\(seconds) seconds") : String(localized: "\(seconds / 60) min")
    }

    private func loadTerms(_ provider: String?) async {
        geminiAccepted = nil
        geminiBot = nil
        guard provider == "google", voice.relay?.geminiTerms != nil, let token = session.token else { return }
        geminiAccepted = (try? await LiveCallAPI.geminiTerms(token: token))?.accepted
        if voice.relay?.geminiBot == LiveCallModel.geminiBotVersion {
            geminiBot = try? await LiveCallAPI.geminiBot(token: token)
        }
    }

    private func acceptTerms() {
        showingTerms = false
        guard let token = session.token else { return }
        Task {
            do {
                try await LiveCallAPI.acceptKnownGeminiTerms(token: token)
                geminiAccepted = true
            } catch {
                failure = (error as? LiveCallRefusal)?.errorDescription ?? String(localized: "Could not reach the voice provider. Try again.")
            }
        }
    }

    private func load(_ provider: String?) async {
        guard let provider, let token = session.token else { return }
        loadGeneration += 1
        let generation = loadGeneration
        let current = { generation == loadGeneration && !Task.isCancelled }
        loading = true
        failure = nil
        options = nil
        defer { if generation == loadGeneration { loading = false } }
        do {
            let fresh = try await LiveCallAPI.options(provider: provider, token: token)
            guard current(),
                  provider == (self.provider ?? LiveCallChoice.provider(for: userID, offered: LiveCallModel.providers(offer: voice, keys: keys))) else { return }
            let saved = LiveCallChoice(userID: userID, provider: provider)
            options = fresh
            model = fresh.model(saved: saved.model)
            chosenVoice = fresh.voice(saved: saved.voice)
        } catch {
            guard current() else { return }
            options = nil
            failure = (error as? LiveCallRefusal)?.errorDescription ?? String(localized: "Could not load the models of your account.")
        }
    }

    private func preview(_ provider: String) {
        guard let token = session.token, let voice = chosenVoice ?? options?.defaultVoice else { return }
        previewing = true
        failure = nil
        previewTask?.cancel()
        previewGeneration += 1
        let generation = previewGeneration
        let task = Task {
            // Read aloud may cancel the sample from outside; the button comes back unless a newer sample took it.
            defer { if generation == previewGeneration { previewing = false } }
            do {
                let audio = try await LiveCallAPI.preview(provider: provider, model: model ?? options?.defaultModel, voice: voice, language: LiveCallAPI.language, token: token)
                guard !Task.isCancelled else { return }
                if try await !player.play(audio), !Task.isCancelled {
                    failure = String(localized: "Could not play the voice preview.")
                }
            } catch {
                guard !Task.isCancelled else { return }
                failure = (error as? LiveCallRefusal)?.errorDescription ?? String(localized: "Could not play the voice preview.")
            }
        }
        // Held before the sample is fetched, so read aloud starting cancels it while it still downloads.
        previewTask = task
        player.hold(task)
    }

    /// Leaving the screen cancels a sample still loading and stops one playing, so nothing plays after.
    private func stopPreview() {
        previewTask?.cancel()
        previewTask = nil
        previewGeneration += 1
        player.stop()
        previewing = false
    }
}
