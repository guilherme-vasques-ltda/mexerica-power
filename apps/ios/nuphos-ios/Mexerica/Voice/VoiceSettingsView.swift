import SwiftUI
#if os(iOS) && canImport(CarPlay) && !NUPHOS_SHARE_EXTENSION
import AVFAudio
import UIKit
#endif

/// Settings -> Voice, including local options without a server offer.
/// The offer is loaded by `mexericaVoiceOffer()` on the section that holds this link.
struct VoiceSettingsLink: View {
    @Environment(AuthSession.self) private var session

    var body: some View {
        let offer = VoiceOffer.shared.capabilities(for: session.token, consent: session.aiConsentAccepted)
        let transcription = VoiceOffer.shared.transcription(for: session.token)
        if let voice = offer {
            NavigationLink {
                VoiceSettingsView(voice: voice)
            } label: {
                Label { Text("Voice") } icon: { Image(systemName: "waveform") }
            }
        } else if CarPlayVoiceSettings.report(for: session.token) != nil || TranscriptionCapabilities.opensVoiceEntry(
                    savedVoice: !VoiceKey.onlyToRemove(offer: nil, saved: VoiceOffer.shared.savedKeys(for: session.token)).isEmpty
                        || VoiceOffer.shared.savedKeysOffline(for: session.token) || VoiceToText.pickedProvider(for: VoiceToText.account(session.user?.id, token: session.token)),
                    transcription: transcription, keyToRemove: VoiceOffer.shared.transcriptionKeyToRemove(for: session.token)) {
            NavigationLink {
                VoiceSettingsList {
                    if let transcription { TranscriptionSettingsSection(offer: transcription) }
                    // A provider picked earlier keeps the choice reachable, so the person can go back to
                    // standard dictation even where the server no longer offers voice to text.
                    if VoiceToText.pickedProvider(for: VoiceToText.account(session.user?.id, token: session.token)) {
                        VoiceToTextPicker(voice: nil, keys: [], account: VoiceToText.account(session.user?.id, token: session.token)).listRowBackground(Theme.surface)
                    }
                    SavedVoiceKeysSection()
                    SavedTranscriptionKeySection()
                }
            } label: {
                Label { Text("Voice") } icon: { Image(systemName: "waveform") }
            }
        }
    }
}

struct VoiceSettingsView: View {
    @Environment(AuthSession.self) private var session
    @Environment(AgentStore.self) private var store: AgentStore?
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
    /// "Add a connection" where the team offers Bot voices: every account the server takes a key for.
    @State private var connecting = false

    var body: some View {
        screen
        .task { if !voice.keys.isEmpty { await reload() } }
        .modifier(BotVoicesOfferLoader())
        .sheet(isPresented: $connecting) { connections }
        .modifier(KeyFailureAlert(failure: $failure, shown: !connecting))
    }

    /// Bot voices where the selected team's server offers them (MEP-1450); otherwise the screen as before. While the
    /// offer is read, nothing is shown that would change once it is known.
    @ViewBuilder
    private var screen: some View {
        let teamId = store?.selectedTeam?.id
        let reads = store != nil && teamId?.isEmpty == false && session.token != nil && session.aiConsentAccepted
        switch reads ? BotVoiceAreasStore.shared.state(token: session.token, teamId: teamId) : BotVoiceAreasStore.State.absent {
        case .offered(let offer)?:
            if let store, let teamId, let token = session.token {
                BotVoiceScreen(token: token, teamId: teamId, offer: offer, voice: voice, keys: keys ?? [],
                               addConnection: { connecting = true }, intro: { intro }, account: { accountSettings($0) })
                    .environment(store)
            }
        case nil:
            VoiceSettingsList { ProgressView().frame(maxWidth: .infinity).listRowBackground(Theme.surface) }
        default:
            VoiceSettingsList {
                if voice.settingsV2 { blocks } else { earlierScreen }
            }
        }
    }

    /// What voice sends where, above the Bot voices areas.
    @ViewBuilder
    private var intro: some View {
        Section {} footer: {
            Text("Talk with your Bots and hear their replies. In a call, audio goes straight from this device to the voice provider; dictation and read aloud with your key pass through this server, which keeps nothing. Mexerica never stores the audio; only the text joins the conversation.")
        }
        if voice.insecureServer {
            Text("Voice needs a server with HTTPS. This server uses plain HTTP, so voice is off here to keep your keys and messages private.")
                .foregroundStyle(.secondary)
                .listRowBackground(Theme.surface)
        }
    }

    /// The person's own settings of an area, under its Bots: they serve the Bots of others, replies without a Bot,
    /// and the Bots left on the account's choice.
    @ViewBuilder
    private func accountSettings(_ area: BotVoiceArea) -> some View {
        let account = VoiceToText.account(session.user?.id, token: session.token)
        let transcription = VoiceOffer.shared.transcription(for: session.token)
        let live = voice.relay?.providers ?? []
        Section {} header: {
            Text("Your account")
        } footer: {
            Text("Used for Bots made by others, for replies without a Bot and for your Bots left on your account's choice.")
        }
        switch area {
        case .readAloud:
            if !voice.stt.isEmpty || OnDeviceSpeech.available || VoiceToText.pickedProvider(for: account) {
                VoiceToTextPicker(voice: voice, keys: keys ?? [], account: account)
                    .listRowBackground(Theme.surface)
            }
            if !voice.tts.isEmpty {
                ReadAloudPicker(voice: voice, keys: keys ?? [], userID: session.user?.id)
                    .listRowBackground(Theme.surface)
            }
        case .live:
            if live.isEmpty {
                Text("Live conversation is not available on this server right now.")
                    .foregroundStyle(.secondary)
                    .listRowBackground(Theme.surface)
            } else {
                Section {
                    Text("Calls end after \(max(1, voice.maxCallSeconds / 60)) min, or after \(voice.silenceSeconds) s of silence.")
                        .foregroundStyle(.secondary)
                } footer: {
                    Text("In a call, the Bot's spoken answers go to the voice provider of your key. They may quote the conversation, files and tool results.")
                }
                .listRowBackground(Theme.surface)
                if let keys { LiveCallSettingsSection(voice: voice, keys: keys, titled: false) }
            }
        case .tools:
            if let transcription {
                TranscriptionSettingsSection(offer: transcription, part: .block)
            } else {
                Text("Transcribing audio and video is not available on this server.")
                    .foregroundStyle(.secondary)
                    .listRowBackground(Theme.surface)
            }
        }
        if voice.keys.isEmpty { SavedVoiceKeysSection() }
        SavedTranscriptionKeySection()
    }

    /// "Add a connection": each account the server takes a key for, with its key, its test, the functions it serves
    /// and the page to get one, in one list.
    private var connections: some View {
        let transcription = VoiceOffer.shared.transcription(for: session.token)
        return NavigationStack {
            List {
                Section {} footer: {
                    Text("One key per provider serves everything that provider does. It is stored encrypted and never shown again.")
                }
                if keysFailed {
                    Section {
                        Text("Could not load your saved keys.").foregroundStyle(Theme.attention)
                        Button("Try again") { Task { await reload() } }
                    }
                    .listRowBackground(Theme.surface)
                }
                if let keys {
                    ForEach(voice.keys, id: \.self) { provider in
                        keySection(provider, saved: keys.first { $0.provider == provider }, uses: VoiceKey.uses(of: provider, in: voice))
                    }
                } else if !keysFailed, !voice.keys.isEmpty {
                    Text("Loading your saved keys…")
                        .foregroundStyle(.secondary)
                        .listRowBackground(Theme.surface)
                }
                if let transcription, transcription.personalKey {
                    TranscriptionSettingsSection(offer: transcription, part: .account)
                }
            }
            .scrollContentBackground(.hidden)
            .background(Theme.canvas)
            .navigationTitle("Add a connection")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Done") { connecting = false } }
            }
            .modifier(KeyFailureAlert(failure: $failure, shown: true))
        }
        .environment(session)
    }

    /// The screen before the blocks, kept for servers that do not announce them.
    @ViewBuilder
    private var earlierScreen: some View {
            Section {
                Text("Calls end after \(max(1, voice.maxCallSeconds / 60)) min, or after \(voice.silenceSeconds) s of silence.")
                    .foregroundStyle(.secondary)
            } footer: {
                VStack(alignment: .leading, spacing: 6) {
                    Text("Talk with your Bots and hear their replies. In a call, audio goes straight from this device to the voice provider; dictation and read aloud with your key pass through this server, which keeps nothing. Mexerica never stores the audio; only the text joins the conversation.")
                    Text("In a call, the Bot's spoken answers go to the voice provider of your key. They may quote the conversation, files and tool results.")
                }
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

            if let transcription = VoiceOffer.shared.transcription(for: session.token) {
                TranscriptionSettingsSection(offer: transcription)
            }
            SavedTranscriptionKeySection()
    }

    /// Five blocks, each tied to a button the person knows and each working with nothing to set up,
    /// then the accounts whose keys serve them.
    @ViewBuilder
    private var blocks: some View {
        let account = VoiceToText.account(session.user?.id, token: session.token)
        let transcription = VoiceOffer.shared.transcription(for: session.token)
        let live = voice.relay?.providers ?? []
        Section {} footer: {
            Text("Talk with your Bots and hear their replies. In a call, audio goes straight from this device to the voice provider; dictation and read aloud with your key pass through this server, which keeps nothing. Mexerica never stores the audio; only the text joins the conversation.")
        }
        if voice.insecureServer {
            Text("Voice needs a server with HTTPS. This server uses plain HTTP, so voice is off here to keep your keys and messages private.")
                .foregroundStyle(.secondary)
                .listRowBackground(Theme.surface)
        }

        VoiceBlockSection(title: "Dictation (microphone)", description: "You speak on the microphone button and the text appears in the message box.") {
            VoiceOptionLines(standard: ("Standard dictation", "Included"), providers: voice.stt, keys: keys)
        }
        VoiceToTextPicker(voice: voice, keys: keys ?? [], account: account)
            .listRowBackground(Theme.surface)

        VoiceBlockSection(title: "Bot voice (read aloud)", description: "The listen button under each reply: the Bot reads what it wrote.") {
            VoiceOptionLines(standard: ("This phone’s voice", "Free"), providers: voice.tts, keys: keys)
        }
        ReadAloudPicker(voice: voice, keys: keys ?? [], userID: session.user?.id)
            .listRowBackground(Theme.surface)

        VoiceBlockSection(title: "Live conversation", tag: VoiceTag(text: "costs more", tone: Theme.attention),
                          description: "A call with the Bot: you talk and it answers out loud right away.") {
            if live.isEmpty {
                Text("Live conversation is not available on this server right now.").foregroundStyle(.secondary)
            } else {
                VoiceOptionLines(standard: nil, providers: live, keys: keys)
                Text("Calls end after \(max(1, voice.maxCallSeconds / 60)) min, or after \(voice.silenceSeconds) s of silence.")
                    .foregroundStyle(.secondary)
                Text("In a call, the Bot's spoken answers go to the voice provider of your key. They may quote the conversation, files and tool results.")
                    .foregroundStyle(.secondary)
            }
        }
        if let keys, !live.isEmpty {
            LiveCallSettingsSection(voice: voice, keys: keys, titled: false)
        }

        if let transcription {
            TranscriptionSettingsSection(offer: transcription, part: .block)
        } else {
            VoiceBlockSection(title: "Transcribe audio and video", description: "Your Bots can turn the audio and video messages they receive into text.") {
                Text("Transcribing audio and video is not available on this server.").foregroundStyle(.secondary)
            }
        }

        VoiceBlockSection(title: "Audio tools for Bots", tag: VoiceTag(text: "Coming soon", tone: Theme.muted),
                          description: "Soon your Bots will be able to create audio, like narration and voices, with a service you connect.") {
            Text("Nothing to set up yet. Nothing here is used or billed.").foregroundStyle(.secondary)
        }

        if !voice.keys.isEmpty || transcription?.personalKey == true {
            Section {} header: {
                Text("Connected accounts")
            } footer: {
                Text("One key per provider serves everything that provider does. It is stored encrypted and never shown again.")
            }
        }
        if voice.keys.isEmpty {
            SavedVoiceKeysSection()
        } else {
            if keysFailed {
                Section {
                    Text("Could not load your saved keys.").foregroundStyle(Theme.attention)
                    Button("Try again") { Task { await reload() } }
                }
                .listRowBackground(Theme.surface)
            }
            if let keys {
                ForEach(voice.keys, id: \.self) { provider in
                    keySection(provider, saved: keys.first { $0.provider == provider }, uses: VoiceKey.uses(of: provider, in: voice))
                }
            } else if !keysFailed {
                Text("Loading your saved keys…")
                    .foregroundStyle(.secondary)
                    .listRowBackground(Theme.surface)
            }
        }
        if let transcription, transcription.personalKey {
            TranscriptionSettingsSection(offer: transcription, part: .account)
        }
        SavedTranscriptionKeySection()
    }

    /// One account's section; on the blocks screen it also says which blocks its key serves.
    @ViewBuilder
    private func keySection(_ provider: String, saved: VoiceKey?, uses: [VoiceUse]? = nil) -> some View {
        let name = VoiceKey.names[provider] ?? provider
        Section {
            if let uses { VoiceUsesLine(uses: uses) }
            VoiceKeyRows(
                saved: saved, tested: tested[provider], testing: testing == provider, busy: busy,
                draft: Binding(get: { drafts[provider] ?? "" }, set: { drafts[provider] = $0.isEmpty ? nil : $0 }),
                onTest: { test(provider) },
                onRemove: { run(provider) { try await VoiceAPI.removeKey(provider: provider, token: $0); return nil } },
                onSave: { key in run(provider) { try await VoiceAPI.saveKey(key, provider: provider, token: $0) } })
            if let page = VoiceKey.keyPages[provider] {
                Link(keyPageLabel(provider), destination: page)
            }
        } header: {
            Text(name)
        } footer: {
            if uses == nil, provider == voice.keys.last {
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

/// Why a key could not be saved or removed, on the screen in front: the Voice screen or "Add a connection" over it.
private struct KeyFailureAlert: ViewModifier {
    @Binding var failure: String?
    let shown: Bool

    func body(content: Content) -> some View {
        content.alert("Could not update the voice key", isPresented: Binding(get: { shown && failure != nil }, set: { if !$0 { failure = nil } })) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(failure ?? "")
        }
    }
}

private enum CarPlayVoiceSettings {
    @MainActor
    static var isAvailable: Bool {
        #if os(iOS) && canImport(CarPlay) && !NUPHOS_SHARE_EXTENSION
        if #available(iOS 26.4, *) {
            return UIDevice.current.userInterfaceIdiom == .phone
        }
        #endif
        return false
    }

    @MainActor
    static func report(for token: String?) -> String? {
        #if os(iOS) && canImport(CarPlay) && !NUPHOS_SHARE_EXTENSION
        if #available(iOS 26.4, *), isAvailable, let token {
            return CarPlayDiagnostics.report(for: token)
        }
        #endif
        return nil
    }
}

struct VoiceSettingsList<Content: View>: View {
    @Environment(AuthSession.self) private var session
    @ViewBuilder let content: () -> Content
    #if os(iOS) && canImport(CarPlay) && !NUPHOS_SHARE_EXTENSION
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.openURL) private var openURL
    @State private var microphonePermission = AVAudioApplication.shared.recordPermission
    @State private var requestingMicrophone = false
    #endif

    var body: some View {
        List {
            #if os(iOS) && canImport(CarPlay) && !NUPHOS_SHARE_EXTENSION
            if CarPlayVoiceSettings.isAvailable {
                microphoneSection
            }
            #endif
            if let report = CarPlayVoiceSettings.report(for: session.token) {
                Section {
                    ShareLink(item: report, preview: SharePreview(Text("CarPlay report"))) {
                        Label { Text("Share CarPlay report") } icon: {
                            Image(systemName: "square.and.arrow.up").accessibilityHidden(true)
                        }
                    }
                } footer: {
                    Text("This summary of your last CarPlay call attempt has no audio or messages and is only shared if you choose.")
                }
                .listRowBackground(Theme.surface)
            }
            content()
        }
        .scrollContentBackground(.hidden)
        .background(Theme.canvas)
        .navigationTitle("Voice")
        #if os(iOS) && canImport(CarPlay) && !NUPHOS_SHARE_EXTENSION
        .onChange(of: scenePhase, initial: true) { _, phase in
            if phase == .active, CarPlayVoiceSettings.isAvailable {
                microphonePermission = AVAudioApplication.shared.recordPermission
            }
        }
        #endif
    }

    #if os(iOS) && canImport(CarPlay) && !NUPHOS_SHARE_EXTENSION
    @ViewBuilder
    private var microphoneSection: some View {
        if microphonePermission == .undetermined || microphonePermission == .denied {
            Section {
                if microphonePermission == .undetermined {
                    Button("Allow microphone access") { Task { await requestMicrophone() } }
                        .disabled(requestingMicrophone)
                } else {
                    Button("Open Settings") {
                        if let settings = URL(string: UIApplication.openSettingsURLString) { openURL(settings) }
                    }
                }
            } header: {
                Text("CarPlay microphone")
            } footer: {
                if microphonePermission == .denied {
                    Text("Allow the microphone for Mexerica in the Settings app to call.")
                } else {
                    Text("Allow the microphone before driving to talk on CarPlay.")
                }
            }
            .listRowBackground(Theme.surface)
        }
    }

    private func requestMicrophone() async {
        guard scenePhase == .active, !requestingMicrophone else { return }
        microphonePermission = AVAudioApplication.shared.recordPermission
        guard microphonePermission == .undetermined else { return }
        requestingMicrophone = true
        defer { requestingMicrophone = false }
        _ = await AVAudioApplication.requestRecordPermission()
        microphonePermission = AVAudioApplication.shared.recordPermission
    }
    #endif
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

/// A block of the Voice screen: its title, an optional tag, what it does, then what it offers.
struct VoiceBlockSection<Content: View>: View {
    let title: LocalizedStringKey
    var tag: VoiceTag? = nil
    let description: LocalizedStringKey
    @ViewBuilder let content: Content

    var body: some View {
        Section {
            content
        } header: {
            HStack(spacing: 6) {
                Text(title)
                if let tag { tag }
            }
        } footer: {
            Text(description)
        }
        .listRowBackground(Theme.surface)
    }
}

/// A short word on what an option costs or needs, never a number.
struct VoiceTag: View {
    let text: LocalizedStringKey
    let tone: Color

    var body: some View {
        Text(text)
            .font(.caption2.weight(.medium))
            .textCase(nil)
            .foregroundStyle(tone)
            .padding(.horizontal, 6)
            .padding(.vertical, 2)
            .background(tone.opacity(0.12), in: RoundedRectangle(cornerRadius: 4))
    }
}

/// What a block can use, one line each: the default that needs nothing, then each provider with
/// whether the person's key pays for it or the account still needs connecting.
struct VoiceOptionLines: View {
    let standard: (name: LocalizedStringKey, tag: LocalizedStringKey)?
    let providers: [String]
    let keys: [VoiceKey]?

    var body: some View {
        if let standard {
            LabeledContent { VoiceTag(text: standard.tag, tone: Theme.success) } label: { Text(standard.name) }
        }
        ForEach(providers, id: \.self) { provider in
            LabeledContent {
                if VoiceKey.works(provider, in: keys ?? []) {
                    VoiceTag(text: "Paid to the provider, with your key", tone: Theme.muted)
                } else {
                    VoiceTag(text: "Needs connecting", tone: Theme.attention)
                }
            } label: {
                Text(VoiceKey.names[provider] ?? provider)
            }
        }
    }
}

/// "Used for: Dictation, Bot voice", or that nothing on this server uses the key yet.
struct VoiceUsesLine: View {
    let uses: [VoiceUse]

    var body: some View {
        if uses.isEmpty {
            Text("Nothing on this server uses it yet.").foregroundStyle(.secondary)
        } else {
            Text("Used for: \(uses.map { String(localized: $0.title) }.joined(separator: ", "))").foregroundStyle(.secondary)
        }
    }
}

extension VoiceUse {
    var title: LocalizedStringResource {
        switch self {
        case .dictation: "Dictation"
        case .botVoice: "Bot voice"
        case .liveConversation: "Live conversation"
        case .transcription: "Transcribe audio and video"
        }
    }
}
