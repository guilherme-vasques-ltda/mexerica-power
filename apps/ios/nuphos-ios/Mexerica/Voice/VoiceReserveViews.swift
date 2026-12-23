import SwiftUI

/// The account's backups of read aloud and dictation (MEP-1449), read once per sign-in and kept a few minutes so a
/// read or a dictation carries the current revision. Only a definite answer is kept; without one nothing is marked.
@MainActor @Observable
final class VoiceReserveStore {
    static let shared = VoiceReserveStore()
    private var reads: [String: (value: AccountReserve<ReadReserve>, at: Date)] = [:]
    private var dictations: [String: (value: AccountReserve<DictationReserve>, at: Date)] = [:]
    /// The backup provider that turned the last take into text, said once in the message box.
    private var dictationNote: (token: String, provider: String)?

    func readAloud(token: String, force: Bool = false) async throws -> AccountReserve<ReadReserve> {
        if !force, let kept = reads[token], Date().timeIntervalSince(kept.at) < 300 { return kept.value }
        let read = try await VoiceAPI.reserve(.readAloud, as: ReadReserve.self, token: token)
        keep(read, token: token)
        return read
    }

    func dictation(token: String, force: Bool = false) async throws -> AccountReserve<DictationReserve> {
        if !force, let kept = dictations[token], Date().timeIntervalSince(kept.at) < 300 { return kept.value }
        let read = try await VoiceAPI.reserve(.dictation, as: DictationReserve.self, token: token)
        keep(read, token: token)
        return read
    }

    func keep(_ value: AccountReserve<ReadReserve>, token: String) {
        reads = reads.filter { $0.key == token }
        reads[token] = (value, Date())
    }

    func keep(_ value: AccountReserve<DictationReserve>, token: String) {
        dictations = dictations.filter { $0.key == token }
        dictations[token] = (value, Date())
    }

    func clearBeforeSwitch(_ area: VoiceReserveArea, session: AuthSession) async throws {
        guard let token = session.token else { throw CancellationError() }
        switch area {
        case .readAloud:
            let current = try await readAloud(token: token, force: true)
            guard session.token == token else { throw CancellationError() }
            if current.value != nil {
                let next = try await VoiceAPI.changeReserve(area, VoiceReserveEdit<ReadReserve>.clear, ifRevision: current.revision, token: token)
                guard next.value == nil else { throw NuphosAPI.Failure.invalidResponse }
                keep(next, token: token)
            }
        case .dictation:
            let current = try await dictation(token: token, force: true)
            guard session.token == token else { throw CancellationError() }
            if current.value != nil {
                let next = try await VoiceAPI.changeReserve(area, VoiceReserveEdit<DictationReserve>.clear, ifRevision: current.revision, token: token)
                guard next.value == nil else { throw NuphosAPI.Failure.invalidResponse }
                keep(next, token: token)
            }
        }
        guard session.token == token else { throw CancellationError() }
    }

    /// The marks for one read of `primary`, only while the account's backup is in force for it; nil sends none.
    func readAloudMarks(token: String, primary: String, consent: Bool) async -> (marks: [String: Any], provider: String)? {
        guard let offer = VoiceOffer.shared.capabilities(for: token, consent: consent)?.reserve, offer.readAloud != nil,
              let read = try? await readAloud(token: token), let saved = read.value,
              saved.inForce(primary: primary, offer: offer, area: .readAloud) else { return nil }
        return (VoiceReserve.jsonMarks(revision: read.revision, inForce: true), saved.reserve.destination)
    }

    /// The marks for one take dictated with `primary`, only while the account's backup is in force for it.
    func dictationMarks(token: String, primary: String, consent: Bool) async -> (marks: [String: String], provider: String)? {
        guard let offer = VoiceOffer.shared.capabilities(for: token, consent: consent)?.reserve, offer.dictation != nil,
              let read = try? await dictation(token: token), let saved = read.value,
              saved.inForce(primary: primary, offer: offer, area: .dictation) else { return nil }
        return (VoiceReserve.marks(revision: read.revision, inForce: true), saved.reserve.destination)
    }

    func dictated(byBackup provider: String, token: String) { dictationNote = (token, provider) }

    /// Once, for the sign-in that dictated.
    func takeDictationNote(token: String?) -> String? {
        guard let note = dictationNote else { return nil }
        dictationNote = nil
        guard note.token == token else { return nil }
        return String(localized: "This text came from the backup you picked, \(BotVoiceWords.providerName(note.provider)).")
    }
}

/// Settings > Voice, under read aloud or dictation: the backup of the main provider (MEP-1449). Shown only where the
/// server offers it for this operation. Off until the person picks a destination and allows its notice; turning it
/// off never asks.
struct VoiceReserveSection: View {
    @Environment(AuthSession.self) private var session
    let area: VoiceReserveArea
    let voice: VoiceCapabilities
    let keys: [VoiceKey]
    /// The main provider the operation uses now; nil for this phone, standard dictation or none.
    let primary: String?
    @State private var saved: AccountReserve<ReadReserve>?
    @State private var savedDictation: AccountReserve<DictationReserve>?
    @State private var failed = false
    @State private var busy = false
    @State private var failure: String?
    @State private var catalog: [String: SpeechVoiceOffer]?
    @State private var readDraft: ReadReserve?
    @State private var dictationDraft: DictationReserve?
    @State private var asking = false
    @State private var previewing = false
    @State private var previewFailure: String?
    @State private var player = LivePreviewPlayer()

    private var offer: VoiceReserveOffer? { voice.reserve?.pair(area) == nil ? nil : voice.reserve }
    private var savedDestination: String? { area == .readAloud ? saved?.value?.reserve.destination : savedDictation?.value?.reserve.destination }
    private var savedPrimary: String? { area == .readAloud ? saved?.value?.reserve.primaryProvider : savedDictation?.value?.reserve.primaryProvider }
    private var inForce: Bool {
        area == .readAloud ? saved?.value?.inForce(primary: primary, offer: offer, area: area) == true
            : savedDictation?.value?.inForce(primary: primary, offer: offer, area: area) == true
    }
    private var hasSaved: Bool { savedDestination != nil }
    private var draftDestination: String? {
        area == .readAloud ? (readDraft?.primaryProvider == primary ? readDraft?.destination : nil)
            : (dictationDraft?.primaryProvider == primary ? dictationDraft?.destination : nil)
    }
    private var targets: [String] {
        let offered = area == .readAloud ? voice.tts.filter { voice.speechVoices.contains($0) && catalog?[$0] != nil } : voice.stt
        return VoiceReserve.destinations(primary: primary, pair: offer?.pair(area), offered: offered, keys: keys)
    }

    var body: some View {
        if let offer, let token = session.token {
            Group {
                if failed {
                    Section {
                        Text("Could not load the backup.").foregroundStyle(Theme.attention)
                        Button("Try again") { Task { await load(token, force: true) } }
                    } header: { Text(heading) }
                } else if hasSaved || !targets.isEmpty {
                    content(offer, token: token)
                } else if area == .readAloud ? saved == nil : savedDictation == nil {
                    // An empty view runs no task, so the section that loads the backup has to exist.
                    Section { ProgressView() } header: { Text(heading) }
                }
            }
            .task(id: "\(token)|\(area.rawValue)") { await load(token) }
            .onDisappear { stopPreview() }
            .alert(Text(noticeTitle), isPresented: $asking) {
                Button("Allow backup") { Task { await accept(offer, token: token) } }
                    .accessibilityIdentifier("voiceReserve.allow")
                Button("Cancel", role: .cancel) {}
            } message: {
                Text(noticeText)
            }
            .alert("Could not change the backup", isPresented: Binding(get: { failure != nil }, set: { if !$0 { failure = nil } })) {
                Button("OK", role: .cancel) {}
            } message: {
                Text(failure ?? "")
            }
        }
    }

    private var heading: LocalizedStringKey { area == .readAloud ? LocalizedStringKey("Backup voice") : LocalizedStringKey("Backup dictation") }
    private var noticeTitle: LocalizedStringKey {
        area == .readAloud ? LocalizedStringKey("Turn on the backup voice?") : LocalizedStringKey("Turn on backup dictation?")
    }
    private var pickerTitle: LocalizedStringKey {
        area == .readAloud ? LocalizedStringKey("Backup provider") : LocalizedStringKey("Backup dictation provider")
    }

    private var noticeText: String {
        guard let primary, let destination = draftDestination ?? savedDestination else { return "" }
        return VoiceReserve.notice(area, primary: BotVoiceWords.providerName(primary), destination: BotVoiceWords.providerName(destination))
            .joined(separator: "\n\n")
    }

    @ViewBuilder
    private func content(_ offer: VoiceReserveOffer, token: String) -> some View {
        Section {
            if let destination = savedDestination, draftDestination == nil {
                LabeledContent(heading, value: savedSummary ?? BotVoiceWords.providerName(destination))
                Text(inForce ? String(localized: "On") : String(localized: "Paused until you confirm it again"))
                    .foregroundStyle(inForce ? .secondary : Theme.attention)
                if !inForce, savedPrimary != nil, targets.contains(destination) {
                    Button("Confirm the backup again") { reconfirm(destination) }
                        .accessibilityIdentifier("voiceReserve.reconfirm")
                }
                Button("Turn off the backup", role: .destructive) {
                    Task {
                        switch area {
                        case .readAloud: await change(VoiceReserveEdit<ReadReserve>.clear, token: token)
                        case .dictation: await change(VoiceReserveEdit<DictationReserve>.clear, token: token)
                        }
                    }
                }
                    .disabled(busy)
                    .accessibilityIdentifier("voiceReserve.off")
            }
            if !targets.isEmpty {
                Picker(pickerTitle, selection: Binding(get: { draftDestination ?? "" }, set: pick)) {
                    Text(hasSaved ? LocalizedStringKey("Keep as it is") : LocalizedStringKey("Off")).tag("")
                    ForEach(targets, id: \.self) { Text(BotVoiceWords.providerName($0)).tag($0) }
                }
                .accessibilityIdentifier("voiceReserve.provider.\(area.rawValue)")
            }
            if area == .readAloud, let draft = readDraft, draftDestination != nil,
               case .cloud(let provider, let model, let chosenVoice, _) = draft.choice, let entry = catalog?[provider] {
                if entry.models.count > 1 {
                    Picker("Model", selection: Binding(get: { model ?? "" }, set: { readDraft = ReadReserve(primaryProvider: draft.primaryProvider,
                        choice: .cloud(provider: provider, model: $0, voice: chosenVoice, tuning: nil)) })) {
                        ForEach(entry.models, id: \.self) { Text($0).tag($0) }
                    }
                }
                Picker("Voice", selection: Binding(get: { chosenVoice }, set: { readDraft = ReadReserve(primaryProvider: draft.primaryProvider,
                    choice: .cloud(provider: provider, model: model, voice: $0, tuning: nil)) })) {
                    ForEach(entry.voices, id: \.self) { Text(SpeechVoices.label($0)).tag($0) }
                }
                Button(previewing ? String(localized: "Stop preview") : String(localized: "Listen to a preview")) {
                    if previewing { stopPreview() } else { preview(draft.choice, token: token) }
                }
                .accessibilityIdentifier("voiceReserve.preview")
                if let previewFailure { Text(previewFailure).foregroundStyle(Theme.attention) }
            }
            if draftDestination != nil {
                Button("Turn on the backup…") { asking = true }
                    .disabled(busy)
                    .accessibilityIdentifier("voiceReserve.confirm")
            }
        } header: {
            Text(heading)
        } footer: {
            if let primary {
                let name = BotVoiceWords.providerName(primary)
                if area == .readAloud {
                    Text("Off unless you turn it on. If \(name) fails before anything is sent, the server may read once with the backup instead. It never tries again on its own.")
                } else {
                    Text("Off unless you turn it on. If \(name) fails before anything is sent, the server may transcribe once with the backup instead. It never tries again on its own.")
                }
            } else {
                Text("The backup works only with a provider voice key as the main choice.")
            }
        }
        .listRowBackground(Theme.surface)
    }

    private var savedSummary: String? {
        guard area == .readAloud, let reserve = saved?.value?.reserve else { return nil }
        return BotVoiceWords.reserveSummary(reserve)
    }

    private func pick(_ tag: String) {
        stopPreview()
        guard let primary, !tag.isEmpty else { readDraft = nil; dictationDraft = nil; return }
        if area == .dictation {
            dictationDraft = DictationReserve(primaryProvider: primary, provider: tag)
        } else if let entry = catalog?[tag] {
            readDraft = ReadReserve(primaryProvider: primary, choice: .cloud(provider: tag, model: entry.chosen.model, voice: entry.chosen.voice, tuning: nil))
        }
    }

    /// A paused backup goes back on only with the notice accepted again, for the main provider in use now.
    private func reconfirm(_ destination: String) {
        guard let primary else { return }
        if area == .dictation {
            dictationDraft = DictationReserve(primaryProvider: primary, provider: destination)
        } else if let choice = saved?.value?.reserve.choice {
            readDraft = ReadReserve(primaryProvider: primary, choice: choice)
        }
        asking = true
    }

    private func accept(_ offer: VoiceReserveOffer, token: String) async {
        stopPreview()
        if area == .dictation, let draft = dictationDraft, draft.primaryProvider == primary {
            await change(.accept(draft, notice: offer.noticeVersion), token: token)
        } else if area == .readAloud, let draft = readDraft, draft.primaryProvider == primary {
            await change(.accept(draft, notice: offer.noticeVersion), token: token)
        }
    }

    private func load(_ token: String, force: Bool = false) async {
        failed = false
        do {
            if area == .readAloud {
                // The voices first: the loading row, which holds this task, leaves once the backup is known.
                if catalog == nil { catalog = try? await VoiceAPI.speechVoices(token: token) }
                saved = try await VoiceReserveStore.shared.readAloud(token: token, force: force)
            } else {
                savedDictation = try await VoiceReserveStore.shared.dictation(token: token, force: force)
            }
        } catch is CancellationError {
        } catch {
            failed = true
        }
    }

    private func change(_ edit: VoiceReserveEdit<ReadReserve>, token: String) async {
        guard let revision = saved?.revision, !busy else { return }
        busy = true
        defer { busy = false }
        do {
            let next = try await VoiceAPI.changeReserve(.readAloud, edit, ifRevision: revision, token: token)
            saved = next
            VoiceReserveStore.shared.keep(next, token: token)
            readDraft = nil
        } catch {
            refused(error, token: token)
        }
    }

    private func change(_ edit: VoiceReserveEdit<DictationReserve>, token: String) async {
        guard let revision = savedDictation?.revision, !busy else { return }
        busy = true
        defer { busy = false }
        do {
            let next = try await VoiceAPI.changeReserve(.dictation, edit, ifRevision: revision, token: token)
            savedDictation = next
            VoiceReserveStore.shared.keep(next, token: token)
            dictationDraft = nil
        } catch {
            refused(error, token: token)
        }
    }

    /// The server's code in plain words; a change made elsewhere meanwhile is loaded, never overwritten.
    private func refused(_ error: Error, token: String) {
        failure = BotVoiceAPI.message(for: error)
        if BotVoiceAPI.isConflict(error) { Task { await load(token, force: true) } }
    }

    /// Only after a tap, with the person's own key; it reads a fixed sentence and saves nothing.
    private func preview(_ choice: BotReadChoice, token: String) {
        previewFailure = nil
        previewing = true
        let task = Task {
            defer { previewing = false }
            do {
                let audio = try await BotVoiceAPI.preview(choice, language: LiveCallAPI.language, token: token)
                try Task.checkCancellation()
                if try await !player.play(audio) { previewFailure = String(localized: "Could not play the preview") }
            } catch is CancellationError {
            } catch {
                if !Task.isCancelled { previewFailure = BotVoiceAPI.message(for: error) }
            }
        }
        player.hold(task)
    }

    private func stopPreview() {
        player.stop()
        previewing = false
    }
}
