import SwiftUI

/// The person's pick for dictation, saved per account so a paid provider one person picked is never used for another.
enum VoiceToText {
    /// The account `token` signs in to, `<user>@<server>`.
    static func account(_ userID: String?, token: String?) -> String? {
        guard let token else { return nil }
        return VoiceToTextChoice.account(userID: userID, server: NuphosAPI.baseURL(for: token))
    }

    /// Nil until the person picks.
    static func chosen(for account: String?) -> String? {
        VoiceToTextChoice.chosen(for: account, in: .standard)
    }

    /// Whether the person picked a provider or this iPhone, not standard dictation.
    static func pickedProvider(for account: String?) -> Bool {
        guard let chosen = chosen(for: account) else { return false }
        return chosen != VoiceToTextChoice.server
    }

    static func choose(_ provider: String, for account: String?) {
        VoiceToTextChoice.choose(provider, for: account, in: .standard)
    }

    /// The text from the chosen provider or this iPhone, or nil to keep the server's own dictation.
    /// The recording is sent once per try and kept only while a failure offers another; picked "this iPhone", it is
    /// never sent at all.
    /// `consent`: the session's AI consent now; without it no backup is marked.
    static func transcribe(_ file: URL, token: String, prompt: String, consent: Bool = false) async throws -> String? {
        guard let provider = try await VoiceOffer.shared.dictationProvider(for: token, consent: consent) else { return nil }
        if provider == VoiceToTextChoice.device { return try await OnDeviceSpeech.transcribe(file) }
        let backup = await VoiceReserveStore.shared.dictationMarks(token: token, primary: provider, consent: consent)
        let answer = try await VoiceAPI.transcribe(try Data(contentsOf: file), provider: provider, prompt: prompt, token: token,
                                                   reserve: backup?.marks ?? [:])
        if answer.reserveUsed, let backup { await VoiceReserveStore.shared.dictated(byBackup: backup.provider, token: token) }
        return answer.text
    }

    static var discardedTake: String { String(localized: "Voice input was discarded because the account or team changed.") }
    static var personalNoKey: String { String(localized: "To dictate in a personal chat, use your own voice key in Settings > Voice.") }

    /// A chat without a team: only the person's own key or this iPhone transcribes, never the server's own
    /// dictation, which is billed per team.
    static func transcribePersonal(_ file: URL, token: String, consent: Bool = false) async throws -> String {
        let prompt = (UserDefaults.standard.string(forKey: Whisper.promptKey) ?? Whisper.defaultPrompt).trimmingCharacters(in: .whitespacesAndNewlines)
        guard let words = try await transcribe(file, token: token, prompt: prompt, consent: consent) else { throw Whisper.Failure(errorDescription: personalNoKey) }
        return words
    }

    /// In a chat without a team: whether the microphone shows.
    @MainActor static func personalShown(_ auth: AuthSession) -> Bool {
        VoiceToTextChoice.personalShown(offered: VoiceOffer.shared.capabilities(for: auth.token, consent: auth.aiConsentAccepted))
            || VoiceOffer.shared.onlyDevice(for: auth.token)
    }

    /// In a chat without a team: the one sentence that says why the microphone does not open, nil to open it.
    /// Saved keys that could not be read are asked for again.
    @MainActor static func personalHold(_ auth: AuthSession) -> String? {
        switch VoiceOffer.shared.personalDictationHold(for: auth.token, consent: auth.aiConsentAccepted) {
        case nil: return nil
        case .insecure: return VoiceHoldText.insecure
        case .keysLoading: return VoiceHoldText.keysLoading
        case .keysFailed:
            VoiceHoldText.retryKeys(auth)
            return VoiceHoldText.keysFailed
        case .noKey: return personalNoKey
        }
    }

    /// The server's dictation without its own key, where the person could add one: says what to do.
    static func explain(_ error: Error, token: String) async -> Error {
        guard let failure = error as? Whisper.Failure, failure.errorDescription == "Voice input is not available on this server.",
              await VoiceOffer.shared.offersDictation(for: token) else { return error }
        return Whisper.Failure(errorDescription: String(localized: "Add a voice key in Settings > Voice to use the microphone."))
    }
}

extension DictationScope {
    /// The composer's scope now; nil when signed out.
    @MainActor static func current(_ auth: AuthSession, teamId: String?) -> DictationScope? {
        auth.token.map { DictationScope(token: $0, userID: auth.user?.id, teamId: teamId) }
    }
}

/// The sentences the microphone and the live voice button share when voice cannot start.
enum VoiceHoldText {
    static var insecure: String {
        String(localized: "Voice needs a server with HTTPS. This server uses plain HTTP, so voice is off here to keep your keys and messages private.")
    }
    static var keysLoading: String { String(localized: "Loading your saved keys…") }
    static var keysFailed: String { String(localized: "Could not load your saved keys.") }

    @MainActor static func retryKeys(_ auth: AuthSession) {
        Task { await VoiceOffer.shared.refresh(token: auth.token, consent: auth.aiConsentAccepted, force: true) }
    }
}

extension View {
    /// One sentence on why voice did not start, as a short alert.
    func mexericaVoiceNote(_ note: Binding<String?>) -> some View {
        alert(note.wrappedValue ?? "", isPresented: Binding(get: { note.wrappedValue != nil }, set: { if !$0 { note.wrappedValue = nil } })) {
            Button("OK", role: .cancel) { note.wrappedValue = nil }
        }
    }
}

struct VoiceToTextPicker: View {
    @Environment(AuthSession.self) private var session
    @State private var switching = false
    @State private var switchFailed = false
    let voice: VoiceCapabilities?
    let keys: [VoiceKey]
    let account: String?
    @State private var saved: String?

    var body: some View {
        let chosen = saved ?? VoiceToText.chosen(for: account)
        let lost = VoiceToTextChoice.lost(chosen: chosen, offered: voice, keys: keys)
        let usable = (voice?.stt ?? []).filter { provider in keys.contains { $0.provider == provider && $0.working } }
        let device = OnDeviceSpeech.available
        // A lost pick stays shown as picked, so standard dictation is only marked when it is used.
        let listed = lost ? usable + [chosen].compactMap { $0 } : usable
        let shown = (lost || chosen == VoiceToTextChoice.device ? chosen : VoiceToTextChoice.provider(chosen: chosen, offered: voice, keys: keys))
            ?? VoiceToTextChoice.server
        Section {
            Picker("Voice to text", selection: Binding(get: { shown }, set: { value in
                guard !switching, value != shown else { return }
                switching = true
                Task {
                    defer { switching = false }
                    do {
                        if voice?.reserve?.dictation != nil {
                            try await VoiceReserveStore.shared.clearBeforeSwitch(.dictation, session: session)
                        }
                        VoiceToText.choose(value, for: account)
                        saved = value
                    } catch { switchFailed = true }
                }
            })) {
                Text("Standard dictation").tag(VoiceToTextChoice.server)
                if device || chosen == VoiceToTextChoice.device {
                    Text("This iPhone (offline, free)").tag(VoiceToTextChoice.device)
                }
                ForEach(listed, id: \.self) { provider in
                    Text(VoiceKey.names[provider] ?? provider).tag(provider)
                }
            }
            .disabled(switching)
            .alert("Could not change the backup", isPresented: $switchFailed) { Button("OK", role: .cancel) {} }
        } footer: {
            if lost {
                Text("The voice key you chose is not working. Change it in Settings > Voice.").foregroundStyle(.red)
            }
            if shown == VoiceToTextChoice.device {
                if device {
                    Text("This iPhone turns your voice into text by itself. The recording never leaves it.")
                } else {
                    Text("This iPhone cannot recognize your language offline. Pick another option in Settings > Voice.").foregroundStyle(.red)
                }
            }
            Text("When you dictate with your own key, this server sends the recording to the provider, who may charge you.")
        }
        if let voice, voice.reserve?.dictation != nil {
            VoiceReserveSection(area: .dictation, voice: voice, keys: keys,
                                primary: lost || shown == VoiceToTextChoice.server || shown == VoiceToTextChoice.device ? nil : shown)
                .id(shown).disabled(switching)
        }
    }
}

/// Next to the dictation notice: where the server transcribes with the person's key, recordings go to that provider instead.
struct DictationProviderNote: View {
    @Environment(AuthSession.self) private var session

    var body: some View {
        if VoiceOffer.shared.capabilities(for: session.token, consent: session.aiConsentAccepted)?.stt.isEmpty == false {
            Text("When you dictate with your own key, this server sends the recording to the provider, who may charge you.")
        }
    }
}
