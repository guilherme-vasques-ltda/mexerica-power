import SwiftUI

/// Settings -> Voice, listed only when the server offers voice.
/// The offer is loaded by `mexericaVoiceOffer()` on the section that holds this link.
struct VoiceSettingsLink: View {
    @Environment(AuthSession.self) private var session

    var body: some View {
        let offer = VoiceOffer.shared.capabilities(for: session.token, consent: session.aiConsentAccepted)
        if let voice = offer {
            NavigationLink {
                VoiceSettingsView(voice: voice)
            } label: {
                Label { Text("Voice") } icon: { Image(systemName: "waveform") }
            }
        } else if !VoiceKey.onlyToRemove(offer: nil, saved: VoiceOffer.shared.savedKeys(for: session.token)).isEmpty
                    || VoiceOffer.shared.savedKeysOffline(for: session.token) || VoiceToText.pickedProvider(for: VoiceToText.account(session.user?.id, token: session.token)) {
            NavigationLink {
                List {
                    // A provider picked earlier keeps the choice reachable, so the person can go back to
                    // standard dictation even where the server no longer offers voice to text.
                    if VoiceToText.pickedProvider(for: VoiceToText.account(session.user?.id, token: session.token)) {
                        VoiceToTextPicker(voice: nil, keys: [], account: VoiceToText.account(session.user?.id, token: session.token)).listRowBackground(Theme.surface)
                    }
                    SavedVoiceKeysSection()
                }
                    .scrollContentBackground(.hidden)
                    .background(Theme.canvas)
                    .navigationTitle("Voice")
            } label: {
                Label { Text("Voice") } icon: { Image(systemName: "waveform") }
            }
        }
    }
}

struct VoiceSettingsView: View {
    @Environment(AuthSession.self) private var session
    let voice: VoiceCapabilities
    /// Nil until the saved keys are read, so a failed read never looks like "no key".
    @State private var keys: [VoiceKey]?
    @State private var keysFailed = false
    @State private var drafts: [String: String] = [:]
    @State private var busy = false
    @State private var failure: String?
    /// The outcome of the last test of each key, shown under it.
    @State private var tested: [String: VoiceKeyTest] = [:]
    @State private var testing: String?

    var body: some View {
        List {
            Section {
                Text("Calls end after \(max(1, voice.maxCallSeconds / 60)) min, or after \(voice.silenceSeconds) s of silence.")
                    .foregroundStyle(.secondary)
            } footer: {
                Text("Talk with your Bots and hear their replies. In a call, audio goes straight from this device to the voice provider; dictation and read aloud with your key pass through this server, which keeps nothing. Mexerica never stores the audio; only the text joins the conversation.")
            }
            .listRowBackground(Theme.surface)

            if voice.insecureServer {
                Text("Voice needs a server with HTTPS. This server uses plain HTTP, so voice is off here to keep your keys and messages private.")
                    .foregroundStyle(.secondary)
                    .listRowBackground(Theme.surface)
            }

            if !voice.tts.isEmpty {
                ReadAloudPicker(voice: voice, keys: keys ?? [], userID: session.user?.id)
                    .listRowBackground(Theme.surface)
            }

            if let keys {
                LiveCallSettingsSection(voice: voice, keys: keys)
            }

            if !voice.stt.isEmpty || OnDeviceSpeech.available || VoiceToText.pickedProvider(for: VoiceToText.account(session.user?.id, token: session.token)) {
                VoiceToTextPicker(voice: voice, keys: keys ?? [], account: VoiceToText.account(session.user?.id, token: session.token))
                    .listRowBackground(Theme.surface)
            }

            if voice.keys.isEmpty {
                SavedVoiceKeysSection()
            }

            if !voice.keys.isEmpty {
                if keysFailed {
                    Section {
                        Text("Could not load your saved keys.").foregroundStyle(Theme.attention)
                        Button("Try again") { Task { await reload() } }
                    }
                    .listRowBackground(Theme.surface)
                }
                if let keys {
                    ForEach(voice.keys, id: \.self) { provider in
                        keySection(provider, saved: keys.first { $0.provider == provider })
                    }
                } else if !keysFailed {
                    Text("Loading your saved keys…")
                        .foregroundStyle(.secondary)
                        .listRowBackground(Theme.surface)
                }
            }
        }
        .scrollContentBackground(.hidden)
        .background(Theme.canvas)
        .navigationTitle("Voice")
        .task { if !voice.keys.isEmpty { await reload() } }
        .alert("Could not update the voice key", isPresented: Binding(get: { failure != nil }, set: { if !$0 { failure = nil } })) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(failure ?? "")
        }
    }

    @ViewBuilder
    private func keySection(_ provider: String, saved: VoiceKey?) -> some View {
        let name = VoiceKey.names[provider] ?? provider
        Section {
            if let saved {
                Text(saved.working ? "Key ending in \(saved.last4)" : "Key ending in \(saved.last4) stopped working")
                    .foregroundStyle(saved.working ? Theme.body : Theme.attention)
                if let result = tested[provider] {
                    Text(result.text).foregroundStyle(result.ok ? Theme.success : Theme.attention)
                }
                HStack {
                    Button(testing == provider ? "Testing…" : "Test") { test(provider) }
                        .disabled(busy)
                    Spacer()
                    Button("Remove", role: .destructive) { run(provider) { try await VoiceAPI.removeKey(provider: provider, token: $0); return nil } }
                        .disabled(busy)
                }
                .buttonStyle(.borderless)
            } else {
                Text("No key").foregroundStyle(.secondary)
            }
            SecureField(saved == nil ? "Paste a key" : "Replace the key", text: Binding(
                get: { drafts[provider] ?? "" }, set: { drafts[provider] = $0 }))
                #if os(iOS)
                .textInputAutocapitalization(.never)
                #endif
                .autocorrectionDisabled()
                .privacySensitive()
            Button("Save") {
                let key = (drafts[provider] ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                drafts[provider] = nil
                run(provider) { try await VoiceAPI.saveKey(key, provider: provider, token: $0) }
            }
            .disabled(busy || (drafts[provider] ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            if let page = VoiceKey.keyPages[provider] {
                Link(keyPageLabel(provider), destination: page)
            }
        } header: {
            Text(name)
        } footer: {
            if provider == voice.keys.last {
                Text("Live calls and provider voices use your own key, billed by the provider to you. The key is checked, then stored encrypted on the server; it is never shown again, and never reaches your Bots or the chat.")
            }
        }
        .listRowBackground(Theme.surface)
    }

    /// Each name read the way its language says it: "do Google", "da OpenAI".
    private func keyPageLabel(_ provider: String) -> LocalizedStringKey {
        switch provider {
        case "openai": "Get an OpenAI key"
        case "google": "Get a Google key"
        default: "Get a Grok (xAI) key"
        }
    }

    /// "Testing…" while the provider is asked, then whether the key works or why it could not be told.
    private func test(_ provider: String) {
        guard let token = session.token, !busy else { return }
        busy = true
        testing = provider
        tested[provider] = nil
        Task {
            defer { busy = false; testing = nil }
            do {
                let key = try await VoiceAPI.testKey(provider: provider, token: token)
                keys = keys.map { $0.filter { $0.provider != provider } + [key] }
                tested[provider] = VoiceKeyTest(key)
            } catch {
                tested[provider] = VoiceKeyTest(failure: error)
            }
            await reload()
        }
    }

    /// The confirmed answer shows at once, even if reading the list again fails.
    private func run(_ provider: String, _ action: @escaping (String) async throws -> VoiceKey?) {
        guard let token = session.token, !busy else { return }
        busy = true
        tested[provider] = nil
        Task {
            defer { busy = false }
            do {
                let confirmed = try await action(token)
                keys = keys.map { $0.filter { $0.provider != provider } + (confirmed.map { [$0] } ?? []) }
            } catch { failure = error.localizedDescription }
            await reload()
        }
    }

    private func reload() async {
        guard let token = session.token else { return }
        if let fresh = try? await VoiceAPI.keys(token: token) {
            keys = fresh
            keysFailed = false
        } else {
            keysFailed = true
        }
        await VoiceOffer.shared.refresh(token: token, consent: session.aiConsentAccepted, force: true)
    }
}

/// Keys saved while voice was on, shown where the offer has none to manage: they can only be removed.
struct SavedVoiceKeysSection: View {
    @Environment(AuthSession.self) private var session
    @State private var busy = false
    @State private var failure: String?

    var body: some View {
        let keys = VoiceKey.onlyToRemove(offer: VoiceOffer.shared.capabilities(for: session.token, consent: session.aiConsentAccepted),
                                         saved: VoiceOffer.shared.savedKeys(for: session.token))
        let offline = VoiceOffer.shared.savedKeysOffline(for: session.token)
        if !keys.isEmpty || offline {
            Section {
                if offline {
                    Text("Could not load your saved keys.").foregroundStyle(Theme.attention)
                    Button("Try again") { Task { await VoiceOffer.shared.refreshSaved(token: session.token) } }
                        .disabled(busy)
                }
                ForEach(keys) { saved in
                    HStack {
                        VStack(alignment: .leading) {
                            Text(VoiceKey.names[saved.provider] ?? saved.provider)
                            Text(saved.working ? "Key ending in \(saved.last4)" : "Key ending in \(saved.last4) stopped working")
                                .foregroundStyle(.secondary)
                        }
                        Spacer()
                        Button("Remove", role: .destructive) { remove(saved.provider) }
                            .buttonStyle(.borderless)
                            .disabled(busy)
                    }
                }
                if let failure { Text(failure).foregroundStyle(Theme.attention) }
            } header: {
                Text("Your voice keys")
            } footer: {
                Text("Voice is off for you right now. You can still remove the keys you saved.")
            }
            .listRowBackground(Theme.surface)
        }
    }

    private func remove(_ provider: String) {
        guard let token = session.token, !busy else { return }
        busy = true
        failure = nil
        Task {
            defer { busy = false }
            do { try await VoiceAPI.removeKey(provider: provider, token: token) } catch { failure = error.localizedDescription }
            await VoiceOffer.shared.refreshSaved(token: token)
        }
    }
}
