import SwiftUI
import AVFoundation

/// One recording per form. Finishing can only write a draft, never submit an answer.
@MainActor @Observable
final class InboxDictation {
    private(set) var field: Int?
    private(set) var take: VoiceDictation?
    private var scope: DictationScope?
    @ObservationIgnored private var job: Task<Void, Never>?
    var error: String?
    var note: String?
    var busy: Bool { field != nil }

    static func allows(_ question: BotQuestion) -> Bool {
        let request = question.request
        return question.typed && !question.approval && request.secretName == nil &&
            (request.category == nil || request.category == "preference") &&
            request.fields == nil && request.credentials == nil && request.providers == nil && request.desktop == nil &&
            request.mexericaConnect == nil && request.mexericaSettings == nil
    }

    func begin(_ index: Int, scope: DictationScope?) -> VoiceDictation? {
        guard !busy, let scope, scope.teamId?.isEmpty == false, scope.userID?.isEmpty == false, !scope.token.isEmpty else { return nil }
        let audio = VoiceDictation()
        self.scope = scope
        field = index
        take = audio
        return audio
    }

    func cancel() {
        job?.cancel()
        job = nil
        take?.cancel()
        take = nil
        field = nil
        scope = nil
    }

    func start(_ index: Int, scope: DictationScope?) {
        guard let audio = begin(index, scope: scope) else { return }
        job = Task {
            do {
                try await audio.start()
                if take !== audio { audio.cancel() }
            } catch {
                guard take === audio else { return }
                cancel()
                self.error = error.localizedDescription
            }
        }
    }

    func draft(_ words: String, after typed: String, audio: VoiceDictation, current: DictationScope?) -> String? {
        guard take === audio else { return nil }
        defer { cancel() }
        guard scope == current else { error = VoiceToText.discardedTake; return nil }
        let text = words.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return nil }
        return typed + (typed.isEmpty || typed.last?.isWhitespace == true ? "" : " ") + text
    }

    func finish(words: Binding<String>, auth: AuthSession, current: @escaping () -> DictationScope?) {
        guard let audio = take, audio.phase == .recording else { return }
        guard let scope = DictationScope.finish(started: self.scope, now: current()) else { cancel(); return }
        job = Task {
            guard take === audio, audio.phase == .recording else { return }
            guard auth.aiConsentAccepted, scope == current() else { cancel(); return }
            do {
                let result = try await audio.finish(token: scope.token, teamId: scope.teamId, consent: auth.aiConsentAccepted)
                guard take === audio else { return }
                if let text = draft(result, after: words.wrappedValue, audio: audio, current: current()) {
                    words.wrappedValue = text
                    note = VoiceReserveStore.shared.takeDictationNote(token: scope.token)
                }
            } catch {
                audio.discard()
                guard take === audio else { return }
                cancel()
                self.error = error.localizedDescription
            }
        }
    }
}

struct InboxVoiceField {
    let store: AgentStore
    let team: String
    let voice: InboxDictation

    @MainActor static func make(_ question: BotQuestion, store: AgentStore?, team: String, voice: InboxDictation) -> Self? {
        guard let store, InboxDictation.allows(question) else { return nil }
        return Self(store: store, team: team, voice: voice)
    }
}

extension View {
    func inboxVoice(_ voice: InboxDictation, question: BotQuestion) -> some View {
        @Bindable var state = voice
        return self
            .onChange(of: question.request) { voice.cancel() }
            .onDisappear { voice.cancel() }
            .mexericaVoiceNote($state.note)
            .alert("Voice input failed", isPresented: Binding(
                get: { voice.error != nil }, set: { if !$0 { voice.error = nil } }
            )) { Button("OK", role: .cancel) {} } message: { Text(voice.error ?? "") }
    }
}

struct InboxMicrophone: View {
    let voice: InboxDictation
    let index: Int
    let store: AgentStore
    let team: String
    @Binding var words: String
    @Environment(AuthSession.self) private var auth
    @Environment(\.scenePhase) private var scene

    private var scope: DictationScope? {
        guard auth.token == store.token, auth.aiConsentAccepted, store.selectedTeam?.id == team, !LiveCallCenter.shared.active else { return nil }
        return .current(auth, teamId: team)
    }

    var body: some View {
        HStack(spacing: 4) {
            if voice.field == index, let audio = voice.take {
                Button { voice.cancel() } label: {
                    LucideIcon("x", size: 18).frame(width: 44, height: 44)
                }.accessibilityLabel("Cancel voice input")
                if audio.phase == .recording {
                    Button { voice.finish(words: $words, auth: auth, current: { scope }) } label: {
                        LucideIcon("square", size: 17).foregroundStyle(Theme.brandAccent).frame(width: 44, height: 44)
                    }.accessibilityLabel("Finish voice input")
                } else {
                    ProgressView().frame(width: 44, height: 44).accessibilityLabel("Transcribing…")
                }
            } else if scope != nil, !VoiceOffer.shared.cannotDictate(for: auth.token) {
                Button { voice.start(index, scope: scope) } label: {
                    LucideIcon("mic", size: 17).foregroundStyle(Theme.brandText).frame(width: 44, height: 44)
                }.disabled(voice.busy).accessibilityLabel("Voice input")
            }
        }
        .buttonStyle(.plain)
        .onChange(of: scope) { if voice.field == index { voice.cancel() } }
        .onChange(of: scene) { if scene == .background { voice.cancel() } }
        .onReceive(NotificationCenter.default.publisher(for: AVAudioSession.interruptionNotification)) { _ in
            if voice.field == index { voice.cancel() }
        }
        .onDisappear { if voice.field == index { voice.cancel() } }
    }
}
