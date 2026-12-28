import SwiftUI

/// What a person picks on an open call and keeps for the next ones: the voice, and the pace the voice took.
/// Where the Bot has a live voice of its own, only that Bot changes; otherwise the voice is the person's usual
/// one, kept on this phone. The call in progress never changes its voice.
@MainActor @Observable
final class LiveCallVoices {
    private(set) var options: LiveCallOptions?
    private(set) var failed = false
    /// The voice on its way to being kept.
    private(set) var saving: String?
    private(set) var voiceNotSaved = false
    private(set) var paceNotKept = false
    let provider: String

    /// The person's own Bot, where the server keeps its live area; nil calls with the person's own picks.
    private let botId: String?
    private let teamId: String
    private let token: String
    private let userID: String?
    private var live: BotLive?
    private var usual: String?
    private let turns = SaveTurns()
    private struct ChangedElsewhere: Error {}

    init(botId: String?, teamId: String, token: String, provider: String, userID: String?) {
        self.botId = botId
        self.teamId = teamId
        self.token = token
        self.provider = provider
        self.userID = userID
        usual = LiveCallChoice(userID: userID, provider: provider).voice
    }

    /// Whether the Bot has a live voice of its own, which is then the one that changes.
    var own: Bool { live?.choice != nil }
    var keepsPace: Bool { live?.choice?.provider == "openai" }
    /// The voice the next call has; nil while the voices are not read.
    var voice: String? {
        guard let options else { return nil }
        return saving ?? live?.choice?.voice ?? options.voice(saved: usual)
    }

    func load() async {
        guard options == nil else { return }
        failed = false
        do {
            if let botId { live = try await read(botId).live }
            options = try await LiveCallAPI.options(provider: provider, token: token)
        } catch {
            if !Task.isCancelled { failed = true }
        }
    }

    func pickVoice(_ voice: String) async {
        guard saving == nil, voice != self.voice else { return }
        voiceNotSaved = false
        guard own, let botId else {
            LiveCallChoice(userID: userID, provider: provider).setVoice(voice)
            usual = voice
            return
        }
        saving = voice
        defer { saving = nil }
        do { try await change(botId) { $0.voice = voice } } catch { voiceNotSaved = true }
    }

    /// Keeps a pace the call already took, when the Bot has a choice it can go into.
    func keepPace(_ value: String) async {
        paceNotKept = false
        guard let botId, let pace = BotVoicePace(rawValue: value), options == nil || keepsPace else { return }
        do {
            guard try await read(botId).live.choice?.provider == "openai" else { return }
            try await change(botId) { $0.pace = pace }
        } catch { paceNotKept = true }
    }

    private func read(_ botId: String) async throws -> (live: BotLive, revision: String) {
        let view = try await BotVoiceAPI.view(.live, botId: botId, teamId: teamId, token: token)
        guard case .live(let live) = view.value else { throw NuphosAPI.Failure.invalidResponse }
        return (live, view.revision)
    }

    /// Over the choice as it is saved now; a save made in between is refused by its revision, never overwritten.
    private func change(_ botId: String, _ edit: @escaping (inout BotLiveChoice) -> Void) async throws {
        try await turns.run { [self] in
            let now = try await read(botId)
            guard let next = now.live.picking(on: provider, edit) else { throw ChangedElsewhere() }
            if next != now.live {
                _ = try await BotVoiceAPI.change(.live, botId: botId, value: .live(next), ifRevision: now.revision, teamId: teamId, token: token)
            }
            live = next
        }
    }
}

#if os(iOS) && !NUPHOS_SHARE_EXTENSION
/// The voice and the pace of the call in progress. The pace changes now: a Gemini call says it cannot, and a call
/// whose server does not offer it leaves it out. The voice waits for the next call.
struct LiveCallVoiceSheet: View {
    let call: LiveCall
    @Environment(\.dismiss) private var dismiss

    private var voices: LiveCallVoices { call.voices }

    var body: some View {
        NavigationStack {
            Form {
                if let pace = call.state.pace {
                    Section {
                        Picker("Speaking pace", selection: Binding(get: { pace.current }, set: { call.setPace($0) })) {
                            ForEach(LiveCallPace.values, id: \.self) { Text(BotVoiceEditor.valueName($0)).tag($0) }
                        }
                        .pickerStyle(.segmented)
                        .disabled(pace.asked != nil)
                    } header: {
                        Text("Speaking pace")
                    } footer: {
                        // Always two lines tall, so the voice below does not move under the finger.
                        Text(status(pace)).lineLimit(2, reservesSpace: true).accessibilityAddTraits(.updatesFrequently)
                            .foregroundStyle(pace.asked == nil && (pace.refused || voices.paceNotKept) ? Theme.attention : Color.secondary)
                    }
                    .listRowBackground(Theme.surface)
                } else if voices.provider == "google" {
                    Section("Speaking pace") {
                        Text("Gemini does not let the speaking pace change.").foregroundStyle(Theme.muted)
                    }
                    .listRowBackground(Theme.surface)
                }
                voice.listRowBackground(Theme.surface)
            }
            .scrollContentBackground(.hidden)
            .background(Theme.canvas)
            .navigationTitle("Voice and pace")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
        .presentationDetents([.medium, .large])
        .task { await voices.load() }
    }

    private var voice: some View {
        Section {
            if let options = voices.options, let current = voices.voice {
                Picker("Voice", selection: Binding(get: { current }, set: { picked in Task { await voices.pickVoice(picked) } })) {
                    ForEach(options.voices + (options.voices.contains(current) ? [] : [current]), id: \.self) { Text(SpeechVoices.label($0)).tag($0) }
                }
                // The section's title already says it; the label stays for VoiceOver.
                .labelsHidden()
                .frame(maxWidth: .infinity, alignment: .leading)
                .disabled(voices.saving != nil)
            } else if voices.failed {
                Text("Could not load the voices").foregroundStyle(Theme.attention)
                Button("Try again") { Task { await voices.load() } }
            } else {
                Text("Loading…").foregroundStyle(Theme.muted)
            }
        } header: {
            Text("Voice")
        } footer: {
            if voices.voiceNotSaved {
                Text("Could not save the voice").foregroundStyle(Theme.attention)
            } else if voices.options != nil {
                if voices.own {
                    Text("From the next call with this Bot.")
                } else {
                    Text("From the next call. This is your usual voice, so it also changes for Bots with no voice of their own.")
                }
            }
        }
    }

    private func status(_ pace: LiveCallPace) -> LocalizedStringKey {
        if pace.asked != nil { return "Changing the pace…" }
        if pace.refused { return "The pace did not change. The call goes on." }
        if voices.paceNotKept { return "The pace changed on this call, but it was not saved for the next ones." }
        return voices.keepsPace ? "Also kept for this Bot's next calls." : "Only for this call."
    }
}
#endif
