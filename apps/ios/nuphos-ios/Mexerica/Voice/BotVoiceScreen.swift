import SwiftUI

/// Reads whether the selected team offers Bot voices, on the Voice screen, which shows its areas once it is offered.
struct BotVoicesOfferLoader: ViewModifier {
    @Environment(AuthSession.self) private var session
    @Environment(AgentStore.self) private var store: AgentStore?

    func body(content: Content) -> some View {
        let teamId = store?.selectedTeam?.id
        content.task(id: "\(session.token ?? "")|\(teamId ?? "")|\(session.aiConsentAccepted)") {
            await BotVoiceAreasStore.shared.load(token: session.token, teamId: teamId, consent: session.aiConsentAccepted)
        }
    }
}

/// The settings of every Bot the person owns in the team, one area at a time, and the changes made here.
@MainActor @Observable
final class BotVoiceModel {
    /// `value`: the change carried the area's value; `backup`: it carried the read aloud backup.
    struct Done { let botId: String; let saved: BotVoiceSaved; var value = true; var backup = false }

    let token: String
    let teamId: String
    let offer: BotVoiceAreasOffer
    /// The read aloud backup (MEP-1449), nil where the server does not offer it: the routes are then asked as before.
    let reserveOffer: VoiceReserveOffer?
    private(set) var bots: [AgentConversation] = []
    private(set) var views: [BotVoiceArea: [String: BotVoiceView]] = [:]
    private(set) var unreadable: [BotVoiceArea: Set<String>] = [:]
    private(set) var failed: Set<BotVoiceArea> = []
    private(set) var busy = false
    var alert: String?
    var notice: String?
    /// The last change of each area and whom it touched ("all" or a Bot), so it can be undone once.
    private(set) var undo: [BotVoiceArea: (scope: String, done: [Done])] = [:]
    /// Earlier backups an undo left off, each waiting for the person to allow it again or keep it off (MEP-1449).
    private(set) var restore: [VoiceReserveRestore] = []
    private(set) var speechCatalog: [String: SpeechVoiceOffer]?
    private(set) var liveOptions: [String: LiveCallOptions] = [:]

    init(token: String, teamId: String, offer: BotVoiceAreasOffer, reserve: VoiceReserveOffer? = nil) {
        self.token = token
        self.teamId = teamId
        self.offer = offer
        self.reserveOffer = reserve?.readAloud == nil ? nil : reserve
    }

    var reserveOn: Bool { reserveOffer != nil }

    var ids: [String] { bots.map(\.sessionId) }

    func show(_ bots: [AgentConversation]) { self.bots = bots }

    func load(_ area: BotVoiceArea) async {
        failed.remove(area)
        var fresh: [String: BotVoiceView] = [:]
        var bad: Set<String> = []
        do {
            for start in stride(from: 0, to: ids.count, by: offer.maxBots) {
                let part = Array(ids[start..<min(start + offer.maxBots, ids.count)])
                let read = try await BotVoiceAPI.views(area, ids: part, teamId: teamId, token: token, reserve: reserveOn)
                fresh.merge(read.views) { _, new in new }
                bad.formUnion(read.unreadable)
            }
            views[area] = fresh
            unreadable[area] = bad
        } catch is CancellationError {
        } catch {
            failed.insert(area)
        }
    }

    /// One Bot, at the revision it was read at. A change made elsewhere meanwhile is loaded, never overwritten.
    func save(_ area: BotVoiceArea, botId: String, value: BotVoiceValue?) async {
        guard let view = views[area]?[botId], !busy else { return }
        busy = true
        defer { busy = false }
        do {
            let saved = try await BotVoiceAPI.change(area, botId: botId, value: value, ifRevision: view.revision, teamId: teamId, token: token,
                                                     reserve: reserveOn)
            views[area]?[botId] = saved.view
            undo[area] = (botId, [Done(botId: botId, saved: saved)])
            notice = String(localized: "Saved")
        } catch {
            alert = BotVoiceAPI.message(for: error)
            if BotVoiceAPI.isConflict(error) { await load(area) }
        }
    }

    /// Only the Bot's read aloud backup: turned on with the notice just accepted, or off, which never needs it.
    func saveReserve(botId: String, _ edit: VoiceReserveEdit<ReadReserve>) async {
        guard reserveOn, let view = views[.readAloud]?[botId], !busy else { return }
        busy = true
        defer { busy = false }
        do {
            let saved = try await BotVoiceAPI.change(.readAloud, botId: botId, value: nil, ifRevision: view.revision, teamId: teamId, token: token,
                                                     reserve: true, keepValue: true, backup: edit)
            views[.readAloud]?[botId] = saved.view
            undo[.readAloud] = (botId, [Done(botId: botId, saved: saved, value: false, backup: true)])
            notice = String(localized: "Saved")
        } catch {
            alert = BotVoiceAPI.message(for: error)
            if BotVoiceAPI.isConflict(error) { await load(.readAloud) }
        }
    }

    /// The same value for the Bots listed, only in this area, each at the revision it was read at. Each Bot is
    /// saved or refused on its own; a refusal undoes nobody else.
    /// With `backup`, the read aloud backup goes with the value to each Bot listed; a Bot that cannot take it is refused alone.
    func applyAll(_ area: BotVoiceArea, value: BotVoiceValue?, keepValue: Bool = false, backup: VoiceReserveEdit<ReadReserve> = .keep) async {
        guard !busy else { return }
        busy = true
        defer { busy = false }
        let parts = BotVoiceChange.parts(shown: ids, views: views[area] ?? [:], max: offer.maxBots)
        let total = parts.reduce(0) { $0 + $1.count }
        var done: [Done] = []
        var refused: [String] = []
        var reload = false
        for part in parts {
            do {
                for result in try await BotVoiceAPI.batch(area, value: value, bots: part, teamId: teamId, token: token, reserve: reserveOn,
                                                          keepValue: reserveOn && keepValue, backup: reserveOn ? backup : .keep) {
                    switch result.outcome {
                    case .saved(let saved):
                        views[area]?[result.botId] = saved.view
                        done.append(Done(botId: result.botId, saved: saved, value: !(reserveOn && keepValue), backup: reserveOn && backup != .keep))
                    case .refused(let code):
                        refused.append("\(name(result.botId)): \(BotVoiceWords.refusal(code))")
                        if code == "bot_voice_conflict" || code == "not_found" { reload = true }
                    }
                }
            } catch {
                refused.append(BotVoiceAPI.message(for: error))
                reload = true
                break
            }
        }
        if !done.isEmpty { undo[area] = ("all", done) }
        notice = String(localized: "Applied to \(done.count) of \(total) Bots")
        if !refused.isEmpty { alert = refused.joined(separator: "\n") }
        if reload { await load(area) }
    }

    /// Each Bot goes back to what it had, at the revision the change answered; alike Bots go back together.
    func undoLast(_ area: BotVoiceArea) async {
        guard let last = undo[area], !busy else { return }
        busy = true
        defer { busy = false }
        var refused: [String] = []
        // A backup is never turned back on by undoing: one the change set is removed, and an earlier one waits for a new consent.
        for kind in [(value: true, backup: false), (value: true, backup: true), (value: false, backup: true)] {
            let backup: VoiceReserveEdit<ReadReserve> = kind.backup ? .clear : .keep
            let picked = last.done.filter { $0.value == kind.value && $0.backup == kind.backup }
            for group in BotVoiceChange.undoGroups(picked.map { ($0.botId, $0.saved) }) {
                for start in stride(from: 0, to: group.bots.count, by: offer.maxBots) {
                    let part = Array(group.bots[start..<min(start + offer.maxBots, group.bots.count)])
                    do {
                        if part.count == 1, let only = part.first {
                            let saved = try await BotVoiceAPI.change(area, botId: only.botId, value: group.value, ifRevision: only.ifRevision,
                                                                     teamId: teamId, token: token, reserve: reserveOn, keepValue: !kind.value,
                                                                     backup: backup)
                            views[area]?[only.botId] = saved.view
                        } else {
                            for result in try await BotVoiceAPI.batch(area, value: group.value, bots: part, teamId: teamId, token: token,
                                                                      reserve: reserveOn, keepValue: !kind.value, backup: backup) {
                                switch result.outcome {
                                case .saved(let saved): views[area]?[result.botId] = saved.view
                                case .refused(let code): refused.append("\(name(result.botId)): \(BotVoiceWords.refusal(code))")
                                }
                            }
                        }
                    } catch {
                        refused.append(BotVoiceAPI.message(for: error))
                    }
                }
            }
        }
        undo[area] = nil
        if refused.isEmpty {
            restore = area == .readAloud && reserveOn ? VoiceReserveRestore.groups(last.done.filter(\.backup).map { done in
                (botId: done.botId, before: done.saved.beforeReserve, primary: BotVoiceModel.primary(views[area]?[done.botId]))
            }, offer: reserveOffer) : []
            notice = restore.isEmpty && last.done.contains { $0.backup && $0.saved.beforeReserve != nil }
                ? String(localized: "Changes undone. The earlier backup stays off until you confirm it again.")
                : String(localized: "Changes undone.")
        } else {
            alert = refused.joined(separator: "\n")
            await load(area)
        }
    }

    /// The provider voice a Bot reads with now, the only main voice a backup can back.
    static func primary(_ view: BotVoiceView?) -> String? {
        guard case .readAloud(let read)? = view?.value, read.enabled, case .cloud(let provider, _, _, _)? = read.choice else { return nil }
        return provider
    }

    /// The person allowed an earlier backup again, under the notice offered now: only the backup changes, on each Bot
    /// at the revision the undo answered. A Bot that cannot take it is refused alone.
    func restoreBackup(_ item: VoiceReserveRestore) async {
        answered(item)
        guard reserveOn, let noticeVersion = reserveOffer?.noticeVersion, !busy else { return }
        busy = true
        defer { busy = false }
        let edit = VoiceReserveEdit.accept(item.reserve, notice: noticeVersion)
        let bots = item.bots.compactMap { id in views[.readAloud]?[id].map { (botId: id, ifRevision: $0.revision) } }
        var refused: [String] = []
        for start in stride(from: 0, to: bots.count, by: offer.maxBots) {
            let part = Array(bots[start..<min(start + offer.maxBots, bots.count)])
            do {
                if part.count == 1, let only = part.first {
                    let saved = try await BotVoiceAPI.change(.readAloud, botId: only.botId, value: nil, ifRevision: only.ifRevision, teamId: teamId,
                                                             token: token, reserve: true, keepValue: true, backup: edit)
                    views[.readAloud]?[only.botId] = saved.view
                } else {
                    for result in try await BotVoiceAPI.batch(.readAloud, value: nil, bots: part, teamId: teamId, token: token, reserve: true,
                                                              keepValue: true, backup: edit) {
                        switch result.outcome {
                        case .saved(let saved): views[.readAloud]?[result.botId] = saved.view
                        case .refused(let code): refused.append("\(name(result.botId)): \(BotVoiceWords.refusal(code))")
                        }
                    }
                }
            } catch {
                refused.append(BotVoiceAPI.message(for: error))
            }
        }
        if refused.isEmpty {
            notice = String(localized: "Saved")
        } else {
            alert = refused.joined(separator: "\n")
            await load(.readAloud)
        }
    }

    /// The notice was answered: it is not asked again.
    func answered(_ item: VoiceReserveRestore) { restore.removeAll { $0 == item } }

    /// The person did not allow it: the backup stays off, and the screen says how to turn it on later.
    func keepBackupOff(_ item: VoiceReserveRestore) {
        answered(item)
        notice = String(localized: "The earlier backup stays off. You can turn it on again under Backup voice.")
    }

    func loadCatalog() async {
        guard speechCatalog == nil else { return }
        speechCatalog = try? await VoiceAPI.speechVoices(token: token)
    }

    func loadLive(_ provider: String) async {
        guard liveOptions[provider] == nil else { return }
        if let options = try? await LiveCallAPI.options(provider: provider, token: token) { liveOptions[provider] = options }
    }

    func name(_ botId: String) -> String { bots.first { $0.sessionId == botId }?.displayTitle ?? botId }
}

/// Settings -> Voice where the selected team's server announces Bot voices (MEP-1450): one "Add a connection",
/// three areas and, in each, All and the Bots the person owns, then the person's own settings of that area.
/// A Bot someone else made reads and calls with the person's own choice.
struct BotVoiceScreen<Intro: View, Account: View>: View {
    @Environment(AgentStore.self) private var store
    let token: String
    let teamId: String
    let offer: BotVoiceAreasOffer
    let voice: VoiceCapabilities
    let keys: [VoiceKey]
    let addConnection: () -> Void
    @ViewBuilder let intro: () -> Intro
    /// The person's own settings shown under the Bots of an area.
    @ViewBuilder let account: (BotVoiceArea) -> Account
    @State private var model: BotVoiceModel?
    @State private var area: BotVoiceArea = .readAloud

    var body: some View {
        VoiceSettingsList {
            intro()

            Section {
                Button(action: addConnection) {
                    Label("Add a connection", systemImage: "plus.circle").foregroundStyle(Theme.link)
                }
                .accessibilityIdentifier("botVoices.addConnection")
            } footer: {
                Text("Connect a service once with your own key, then choose which Bots use it.")
            }
            .listRowBackground(Theme.surface)

            Section {
                Picker("Area", selection: $area) {
                    ForEach(BotVoiceArea.allCases) { area in
                        Text(BotVoiceWords.tab(area)).accessibilityLabel(Text(BotVoiceWords.title(area))).tag(area)
                    }
                }
                .pickerStyle(.segmented)
                .accessibilityIdentifier("botVoices.area")
            } footer: {
                VStack(alignment: .leading, spacing: 4) {
                    Text(BotVoiceWords.title(area)).fontWeight(.semibold).foregroundStyle(Theme.heading)
                    if area == .live { VoiceTag(text: "costs more", tone: Theme.attention) }
                    Text(BotVoiceWords.about(area))
                }
            }
            .listRowBackground(Theme.surface)

            if area != .tools || offer.toolsAvailable {
                if let model { bots(model) } else { ProgressView().frame(maxWidth: .infinity).listRowBackground(Theme.surface) }
            }

            account(area)
        }
        .task(id: "\(token)|\(teamId)") {
            if !store.channelsLoaded { await store.loadChannels() }
            let fresh = BotVoiceModel(token: token, teamId: teamId, offer: offer, reserve: voice.reserve)
            fresh.show(store.bots.filter { $0.ownsChat && ($0.teamId ?? teamId) == teamId })
            model = fresh
        }
        .task(id: "\(model != nil)|\(area.rawValue)") {
            if area != .tools || offer.toolsAvailable { await model?.load(area) }
        }
        .modifier(BotVoiceAlerts(model: model))
    }

    @ViewBuilder
    private func bots(_ model: BotVoiceModel) -> some View {
        if model.bots.isEmpty {
            Text("You have no Bots of your own in this team. Bots made by others read and call with your own voice choice.")
                .foregroundStyle(.secondary)
                .listRowBackground(Theme.surface)
        } else if model.failed.contains(area) {
            Section {
                Text("Could not load your Bots' settings.").foregroundStyle(Theme.attention)
                Button("Try again") { Task { await model.load(area) } }
            }
            .listRowBackground(Theme.surface)
        } else {
            let views = model.views[area] ?? [:]
            Section {
                NavigationLink {
                    BotVoiceEditor(model: model, area: area, botId: nil, voice: voice, keys: keys)
                } label: {
                    HStack(spacing: 12) {
                        Image(systemName: "person.3.fill").frame(width: 32, height: 32).foregroundStyle(Theme.heading)
                        VStack(alignment: .leading, spacing: 2) {
                            Text("All").foregroundStyle(Theme.heading)
                            Text("\(views.count) Bots").font(.footnote).foregroundStyle(.secondary)
                        }
                    }
                }
                .disabled(views.isEmpty)
                .accessibilityIdentifier("botVoices.all")
                ForEach(model.bots, id: \.sessionId) { bot in
                    let view = views[bot.sessionId]
                    NavigationLink {
                        BotVoiceEditor(model: model, area: area, botId: bot.sessionId, voice: voice, keys: keys)
                    } label: {
                        HStack(spacing: 12) {
                            AgentAvatar(agentId: bot.sessionId, runtime: bot.agentRuntime, size: 32, showBadge: false)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(bot.displayTitle).foregroundStyle(Theme.heading).lineLimit(1)
                                Text(BotVoiceWords.summary(view, unreadable: model.unreadable[area]?.contains(bot.sessionId) == true,
                                                            catalog: model.speechCatalog))
                                    .font(.footnote).foregroundStyle(.secondary).lineLimit(2)
                            }
                        }
                    }
                    .disabled(view == nil)
                    .accessibilityIdentifier("botVoices.bot.\(bot.sessionId)")
                }
            } header: {
                Text("Your Bots")
            }
            .listRowBackground(Theme.surface)
            .task { await model.loadCatalog() }
        }
    }
}

/// The words of the Bot voices screen.
extension BotVoiceWords {
    /// The short name on the area's tab; the full name heads the area below it.
    static func tab(_ area: BotVoiceArea) -> LocalizedStringKey {
        switch area {
        case .readAloud: "Reading"
        case .live: "Live voice"
        case .tools: "Tools"
        }
    }

    static func title(_ area: BotVoiceArea) -> LocalizedStringKey {
        switch area {
        case .readAloud: "Read aloud and dictation"
        case .live: "Live conversation"
        case .tools: "Transcription and translation"
        }
    }

    static func about(_ area: BotVoiceArea) -> LocalizedStringKey {
        switch area {
        case .readAloud: "Text to speech: the Bot reads a reply already written. The cheapest way to hear messages."
        case .live: "Speech to speech: you talk and the Bot answers right away, like a call. More natural, but usually costs more than reading."
        case .tools: "Tools your Bots use in conversations when you ask. Nothing is processed on this screen."
        }
    }

    /// One line under a Bot: off, the person's own choice, or the voice it uses.
    static func summary(_ view: BotVoiceView?, unreadable: Bool, catalog: [String: SpeechVoiceOffer]?) -> String {
        if unreadable { return String(localized: "Update the app to change this") }
        guard let view else { return String(localized: "Loading…") }
        switch view.value {
        case .readAloud(let read):
            guard read.enabled else { return String(localized: "Off") }
            switch read.choice {
            case nil: return String(localized: "My account's choice")
            case .device?: return String(localized: "This phone’s voice")
            case .cloud(let provider, _, let voice, _)?: return "\(BotVoiceWords.providerName(provider)) · \(SpeechVoices.label(voice))"
            }
        case .live(let live):
            guard live.enabled else { return String(localized: "Off") }
            guard let choice = live.choice else { return String(localized: "My account's choice") }
            return "\(BotVoiceWords.providerName(choice.provider)) · \(SpeechVoices.label(choice.voice))"
        case .tools(let tools):
            var on: [String] = []
            if tools.transcription { on.append(String(localized: "Transcription tools")) }
            if tools.translation { on.append(String(localized: "Translation tools")) }
            return on.isEmpty ? String(localized: "Off") : on.joined(separator: " · ")
        }
    }

    /// The backup's provider and voice, as a Bot's own voice reads.
    static func reserveSummary(_ reserve: ReadReserve) -> String {
        guard case .cloud(let provider, _, let voice, _) = reserve.choice else { return providerName(reserve.destination) }
        return "\(providerName(provider)) · \(SpeechVoices.label(voice))"
    }

    static func providerName(_ provider: String) -> String {
        VoiceKey.names[provider] ?? ["elevenlabs": "ElevenLabs"][provider] ?? provider
    }
}

/// What a change answered: a short note while it is fresh, and why it was refused.
private struct BotVoiceAlerts: ViewModifier {
    let model: BotVoiceModel?

    func body(content: Content) -> some View {
        content.alert("Could not change the Bot voice", isPresented: Binding(get: { model?.alert != nil }, set: { if !$0 { model?.alert = nil } })) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(model?.alert ?? "")
        }
    }
}

/// One area of one Bot, saved as it changes, or of "All": a draft applied to the Bots listed when the person says so.
struct BotVoiceEditor: View {
    @Environment(AuthSession.self) private var session
    let model: BotVoiceModel
    let area: BotVoiceArea
    /// Nil edits "All".
    let botId: String?
    let voice: VoiceCapabilities
    let keys: [VoiceKey]
    @State private var draft: BotVoiceValue?
    @State private var sliding: [String: Double] = [:]
    @State private var previewing = false
    @State private var player = LivePreviewPlayer()
    @State private var previewFailure: String?
    /// The read aloud backup being picked (MEP-1449), saved only after its notice is accepted.
    @State private var backupDraft: ReadReserve?
    @State private var pendingBackup: PendingBackup?
    private static let previewID = "mexerica-bot-voice-preview"

    /// The notice waiting for the person's answer, and the Bots it covers in "All".
    struct PendingBackup {
        let reserve: ReadReserve
        let bots: [String]
    }

    private var view: BotVoiceView? { botId.flatMap { model.views[area]?[$0] } }
    private var value: BotVoiceValue { draft ?? view?.value ?? BotVoiceEditor.start(area, views: model.views[area] ?? [:], order: model.ids) }
    private var scope: String { botId ?? "all" }

    var body: some View {
        List {
            if botId == nil {
                Section {
                    Button(model.busy ? String(localized: "Saving…") : String(localized: "Apply to all")) {
                        if let backup = allBackup {
                            pendingBackup = PendingBackup(reserve: backup, bots: model.ids.filter { model.views[area]?[$0] != nil }.map(model.name))
                        } else {
                            Task { await model.applyAll(area, value: value) }
                        }
                    }
                    .disabled(model.busy || (model.views[area] ?? [:]).isEmpty)
                    .accessibilityIdentifier("botVoices.applyAll")
                } footer: {
                    Text("Applies to the \((model.views[area] ?? [:]).count) Bots listed, only in this area. You can still change each one later.")
                }
                .listRowBackground(Theme.surface)
            }
            switch value {
            case .readAloud(let read): readAloud(read)
            case .live(let live): liveSection(live)
            case .tools(let tools): toolsSection(tools)
            }
            Section {
                if let notice = model.notice { Text(notice).foregroundStyle(.secondary) }
                if model.undo[area]?.scope == scope {
                    Button("Undo") { Task { await model.undoLast(area); draft = nil } }
                        .disabled(model.busy)
                        .accessibilityIdentifier("botVoices.undo")
                }
                if let view, !view.inherited {
                    Button("Reset to default") { Task { await model.save(area, botId: botId!, value: nil); draft = nil } }
                        .disabled(model.busy)
                }
            }
            .listRowBackground(Theme.surface)
        }
        .scrollContentBackground(.hidden)
        .background(Theme.canvas)
        .navigationTitle(botId.map(model.name) ?? String(localized: "All"))
        .navigationBarTitleDisplayMode(.inline)
        .disabled(model.busy && botId != nil)
        .task { model.notice = nil; await model.loadCatalog() }
        .onDisappear { stopPreview() }
        .modifier(BotVoiceAlerts(model: model))
        .alert(Text("Turn on the backup voice?"), isPresented: Binding(get: { pendingBackup != nil }, set: { if !$0 { pendingBackup = nil } }),
               presenting: pendingBackup) { pending in
            Button("Allow backup") { accept(pending) }
                .accessibilityIdentifier("botVoices.backup.allow")
            Button("Cancel", role: .cancel) {}
        } message: { pending in
            Text(VoiceReserve.notice(.readAloud, primary: BotVoiceWords.providerName(pending.reserve.primaryProvider),
                                     destination: BotVoiceWords.providerName(pending.reserve.destination), bots: pending.bots)
                .joined(separator: "\n\n"))
        }
        .alert(Text("Turn the earlier backup on again?"), isPresented: Binding(get: { area == .readAloud && model.restore.first != nil },
                                                                             set: { _ in }),
               presenting: model.restore.first) { item in
            Button("Allow backup") { model.answered(item); Task { await model.restoreBackup(item) } }
                .accessibilityIdentifier("botVoices.backup.restore")
            Button("Keep it off", role: .cancel) { model.keepBackupOff(item) }
                .accessibilityIdentifier("botVoices.backup.keepOff")
        } message: { item in
            Text(VoiceReserve.notice(.readAloud, primary: BotVoiceWords.providerName(item.reserve.primaryProvider),
                                     destination: BotVoiceWords.providerName(item.reserve.destination), bots: item.bots.map(model.name))
                .joined(separator: "\n\n"))
        }
    }

    /// The backup picked in "All", only while it backs the main voice of the draft.
    private var allBackup: ReadReserve? {
        guard botId == nil, model.reserveOn, case .readAloud(let read) = value, read.enabled,
              case .cloud(let primary, _, _, _)? = read.choice, backupDraft?.primaryProvider == primary else { return nil }
        return backupDraft
    }

    /// The notice was accepted: a Bot saves only its backup; "All" applies it with the draft to each Bot listed.
    private func accept(_ pending: PendingBackup) {
        guard let notice = model.reserveOffer?.noticeVersion else { return }
        stopPreview()
        let edit = VoiceReserveEdit.accept(pending.reserve, notice: notice)
        if let botId {
            Task { await model.saveReserve(botId: botId, edit); backupDraft = nil }
        } else {
            Task { await model.applyAll(area, value: value, backup: edit); backupDraft = nil; draft = nil }
        }
    }

    /// Where "All" starts: the first Bot listed, so applying it changes as little as possible.
    static func start(_ area: BotVoiceArea, views: [String: BotVoiceView], order: [String]) -> BotVoiceValue {
        if let first = order.lazy.compactMap({ views[$0] }).first { return first.value }
        switch area {
        case .readAloud: return .readAloud(BotReadAloud(enabled: true, choice: nil))
        case .live: return .live(BotLive(enabled: true, choice: nil, silenceSeconds: nil))
        case .tools: return .tools(BotToolsValue(transcription: false, translation: false))
        }
    }

    /// A Bot is saved at once; "All" keeps the draft until it is applied.
    private func set(_ next: BotVoiceValue) {
        stopPreview()
        if let botId {
            Task { await model.save(area, botId: botId, value: next) }
        } else {
            draft = next
        }
    }

    // MARK: Read aloud

    @ViewBuilder
    private func readAloud(_ read: BotReadAloud) -> some View {
        let catalog = model.speechCatalog ?? [:]
        let usable = voice.tts.filter { voice.speechVoices.contains($0) && VoiceKey.works($0, in: keys) && catalog[$0] != nil }
        let current = read.choice?.provider
        let listed = usable + (current.map { $0 == "device" || usable.contains($0) ? [] : [$0] } ?? [])
        Section {
            Toggle("Read replies aloud", isOn: Binding(get: { read.enabled }, set: { set(.readAloud(BotReadAloud(enabled: $0, choice: read.choice))) }))
                .accessibilityIdentifier("botVoices.enabled")
            if read.enabled {
                Picker("Provider", selection: Binding(get: { current ?? "account" }, set: { tag in
                    let choice: BotReadChoice?
                    switch tag {
                    case "account": choice = nil
                    case "device": choice = .device(voice: nil)
                    default:
                        guard let offer = catalog[tag] else { return }
                        choice = .cloud(provider: tag, model: offer.chosen.model, voice: offer.chosen.voice, tuning: nil)
                    }
                    set(.readAloud(BotReadAloud(enabled: true, choice: choice)))
                })) {
                    Text("My account's choice").tag("account")
                    Text("This phone’s voice (free)").tag("device")
                    ForEach(listed, id: \.self) { Text(BotVoiceWords.providerName($0)).tag($0) }
                }
                if case .cloud(let provider, let chosenModel, let chosenVoice, let tuning)? = read.choice {
                    let change = { (model: String?, voice: String, tuning: BotReadTuning?) in
                        set(.readAloud(BotReadAloud(enabled: true, choice: .cloud(provider: provider, model: model, voice: voice, tuning: tuning))))
                    }
                    if let offer = catalog[provider] {
                        if offer.models.count > 1 {
                            Picker("Model", selection: Binding(get: { chosenModel ?? "" }, set: { change($0, chosenVoice, nil) })) {
                                ForEach(offer.models, id: \.self) { Text($0).tag($0) }
                            }
                        }
                        Picker("Voice", selection: Binding(get: { chosenVoice }, set: { change(chosenModel, $0, tuning) })) {
                            ForEach(offer.voices, id: \.self) { Text(SpeechVoices.label($0)).tag($0) }
                        }
                    } else {
                        LabeledContent("Voice", value: SpeechVoices.label(chosenVoice))
                    }
                    let controls = BotVoiceAreasOffer.controls(for: provider, model: chosenModel, in: model.offer.readTuning)
                    tuningRows(controls, tuning: tuning ?? BotReadTuning()) { change(chosenModel, chosenVoice, $0) }
                }
                if read.choice != nil { previewButton { preview(read.choice!) } }
            }
        } footer: {
            VStack(alignment: .leading, spacing: 4) {
                Text("Used by the listen button under each reply. A provider voice is billed to your key; the phone’s voice is free and stays on this phone.")
                if case .cloud? = read.choice {
                    Text("Tone and pace guide the voice; they do not promise an exact intonation or speed.")
                }
            }
        }
        .listRowBackground(Theme.surface)
        if model.reserveOn, read.enabled, case .cloud(let primary, _, _, _)? = read.choice {
            backupSection(primary: primary, catalog: catalog)
        }
    }

    /// The read aloud backup (MEP-1449): off until picked here and allowed in its notice. It backs only this main
    /// provider; the phone's voice or the account's choice never use it.
    @ViewBuilder
    private func backupSection(primary: String, catalog: [String: SpeechVoiceOffer]) -> some View {
        let offered = voice.tts.filter { voice.speechVoices.contains($0) && catalog[$0] != nil }
        let targets = VoiceReserve.destinations(primary: primary, pair: model.reserveOffer?.readAloud, offered: offered, keys: keys)
        let saved = view?.reserve
        let inForce = saved?.inForce(primary: primary, offer: model.reserveOffer, area: .readAloud) == true
        let picked = backupDraft?.primaryProvider == primary ? backupDraft : nil
        if !targets.isEmpty || saved != nil {
            Section {
                if let saved, picked == nil {
                    LabeledContent("Backup voice", value: BotVoiceWords.reserveSummary(saved.reserve))
                    Text(inForce ? String(localized: "On") : String(localized: "Paused until you confirm it again"))
                        .foregroundStyle(inForce ? .secondary : Theme.attention)
                    if !inForce, targets.contains(saved.reserve.destination) {
                        Button("Confirm the backup again") {
                            pendingBackup = PendingBackup(reserve: ReadReserve(primaryProvider: primary, choice: saved.reserve.choice), bots: [])
                        }
                        .accessibilityIdentifier("botVoices.backup.reconfirm")
                    }
                    if let botId {
                        Button("Turn off the backup", role: .destructive) { Task { await model.saveReserve(botId: botId, .clear) } }
                            .accessibilityIdentifier("botVoices.backup.off")
                    }
                }
                if botId == nil, picked == nil, (model.views[area] ?? [:]).values.contains(where: { $0.reserve != nil }) {
                    Button("Turn off the backup for all", role: .destructive) {
                        Task { await model.applyAll(area, value: nil, keepValue: true, backup: .clear) }
                    }
                    .disabled(model.busy)
                    .accessibilityIdentifier("botVoices.backup.offAll")
                }
                if !targets.isEmpty {
                    Picker("Backup provider", selection: Binding(get: { picked?.destination ?? "" }, set: { tag in
                        stopPreview()
                        guard let offer = catalog[tag] else { backupDraft = nil; return }
                        backupDraft = ReadReserve(primaryProvider: primary,
                                                  choice: .cloud(provider: tag, model: offer.chosen.model, voice: offer.chosen.voice, tuning: nil))
                    })) {
                        Text(saved == nil || botId == nil ? LocalizedStringKey("Off") : LocalizedStringKey("Keep as it is")).tag("")
                        ForEach(targets, id: \.self) { Text(BotVoiceWords.providerName($0)).tag($0) }
                    }
                    .accessibilityIdentifier("botVoices.backup.provider")
                }
                if let picked, case .cloud(let provider, let chosenModel, let chosenVoice, let tuning) = picked.choice, let offer = catalog[provider] {
                    let change = { (model: String?, voice: String, tuning: BotReadTuning?) in
                        backupDraft = ReadReserve(primaryProvider: primary, choice: .cloud(provider: provider, model: model, voice: voice, tuning: tuning))
                    }
                    if offer.models.count > 1 {
                        Picker("Model", selection: Binding(get: { chosenModel ?? "" }, set: { change($0, chosenVoice, nil) })) {
                            ForEach(offer.models, id: \.self) { Text($0).tag($0) }
                        }
                    }
                    Picker("Voice", selection: Binding(get: { chosenVoice }, set: { change(chosenModel, $0, tuning) })) {
                        ForEach(offer.voices, id: \.self) { Text(SpeechVoices.label($0)).tag($0) }
                    }
                    let controls = BotVoiceAreasOffer.controls(for: provider, model: chosenModel, in: model.offer.readTuning)
                    tuningRows(controls, tuning: tuning ?? BotReadTuning()) { change(chosenModel, chosenVoice, $0) }
                    previewButton(id: "botVoices.backup.preview") { preview(picked.choice) }
                    if botId != nil {
                        Button("Turn on the backup…") { pendingBackup = PendingBackup(reserve: picked, bots: []) }
                            .accessibilityIdentifier("botVoices.backup.confirm")
                    }
                }
            } header: {
                Text("Backup voice")
            } footer: {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Off unless you turn it on. If \(BotVoiceWords.providerName(primary)) fails before anything is sent, the server may read once with the backup instead. It never tries again on its own.")
                    if botId == nil, picked != nil { Text("The backup goes with Apply to all, after you allow it.") }
                }
            }
            .listRowBackground(Theme.surface)
        }
    }

    /// Only the controls the server announces for this provider and model; the rest is not shown.
    @ViewBuilder
    private func tuningRows(_ controls: [String: BotVoiceControl], tuning: BotReadTuning, save: @escaping (BotReadTuning) -> Void) -> some View {
        ForEach(BotReadTuning.keys.filter { controls[$0] != nil }, id: \.self) { key in
            switch controls[key]! {
            case .range(let min, let max, let step):
                let shown = sliding[key] ?? tuning.number(key) ?? BotVoiceEditor.middle(key, min: min, max: max)
                VStack(alignment: .leading) {
                    LabeledContent(BotVoiceEditor.title(key), value: BotVoiceEditor.format(key, shown))
                    Slider(value: Binding(get: { shown }, set: { sliding[key] = $0 }), in: min...max, step: step, onEditingChanged: { editing in
                        guard !editing, let picked = sliding[key] else { return }
                        sliding[key] = nil
                        var next = tuning
                        next.set(key, BotVoiceAreasOffer.clamp(picked, to: controls[key]!))
                        save(next)
                    })
                    .accessibilityIdentifier("botVoices.tuning.\(key)")
                }
            case .values(let values):
                Picker(BotVoiceEditor.title(key), selection: Binding(get: { key == "tone" ? tuning.tone?.rawValue ?? "" : tuning.pace?.rawValue ?? "" }, set: { picked in
                    var next = tuning
                    if key == "tone" { next.tone = BotVoiceTone(rawValue: picked) } else { next.pace = BotVoicePace(rawValue: picked) }
                    save(next)
                })) {
                    Text("Default").tag("")
                    ForEach(values, id: \.self) { Text(BotVoiceEditor.valueName($0)).tag($0) }
                }
            }
        }
    }

    // MARK: Live

    @ViewBuilder
    private func liveSection(_ live: BotLive) -> some View {
        let usable = LiveCallModel.providers(offer: voice, keys: keys).filter(BotLiveChoice.providers.contains)
        let current = live.choice?.provider
        let listed = usable + (current.map { usable.contains($0) ? [] : [$0] } ?? [])
        Section {
            Toggle("Take calls", isOn: Binding(get: { live.enabled }, set: { var next = live; next.enabled = $0; set(.live(next)) }))
                .accessibilityIdentifier("botVoices.enabled")
            if live.enabled {
                Picker("Provider", selection: Binding(get: { current ?? "account" }, set: { tag in
                    var next = live
                    if tag == "account" {
                        next.choice = nil
                    } else {
                        guard let options = model.liveOptions[tag], let picked = options.model(saved: nil), let sound = options.voice(saved: nil) else {
                            Task { await model.loadLive(tag) }
                            return
                        }
                        next.choice = BotLiveChoice(provider: tag, model: picked, voice: sound)
                    }
                    set(.live(next))
                })) {
                    Text("My account's choice").tag("account")
                    ForEach(listed, id: \.self) { Text(BotVoiceWords.providerName($0)).tag($0) }
                }
                if let choice = live.choice {
                    if let options = model.liveOptions[choice.provider] {
                        Picker("Model", selection: Binding(get: { choice.model }, set: { var next = live; next.choice?.model = $0; next.choice?.tone = nil; next.choice?.pace = nil; set(.live(next)) })) {
                            ForEach(options.models + (options.models.contains(choice.model) ? [] : [choice.model]), id: \.self) { Text($0).tag($0) }
                        }
                        Picker("Voice", selection: Binding(get: { choice.voice }, set: { var next = live; next.choice?.voice = $0; set(.live(next)) })) {
                            ForEach(options.voices + (options.voices.contains(choice.voice) ? [] : [choice.voice]), id: \.self) { Text(SpeechVoices.label($0)).tag($0) }
                        }
                    } else {
                        LabeledContent("Voice", value: SpeechVoices.label(choice.voice))
                    }
                    let controls = BotVoiceAreasOffer.controls(for: choice.provider, model: choice.model, in: model.offer.liveTuning)
                    ForEach(["tone", "pace"].filter { controls[$0] != nil }, id: \.self) { key in
                        if case .values(let values) = controls[key]! {
                            Picker(BotVoiceEditor.title(key), selection: Binding(get: { key == "tone" ? choice.tone?.rawValue ?? "" : choice.pace?.rawValue ?? "" }, set: { picked in
                                var next = live
                                if key == "tone" { next.choice?.tone = BotVoiceTone(rawValue: picked) } else { next.choice?.pace = BotVoicePace(rawValue: picked) }
                                set(.live(next))
                            })) {
                                Text("Default").tag("")
                                ForEach(values, id: \.self) { Text(BotVoiceEditor.valueName($0)).tag($0) }
                            }
                        }
                    }
                    previewButton { previewLive(choice) }
                }
                if let choices = voice.relay?.silenceChoices, !choices.isEmpty {
                    Picker("End the call after silence", selection: Binding(get: { live.silenceSeconds ?? 0 }, set: { var next = live; next.silenceSeconds = $0 == 0 ? nil : $0; set(.live(next)) })) {
                        Text("Default").tag(0)
                        ForEach(choices, id: \.self) { Text(LiveCallSettingsSection.silenceName($0)).tag($0) }
                    }
                }
            }
        } footer: {
            VStack(alignment: .leading, spacing: 4) {
                Text("In a call, the Bot's spoken answers go to the voice provider of your key. They may quote the conversation, files and tool results.")
                Text("Call the Bot of a chat with the phone button beside the microphone. Calls and voice samples are billed by the provider to your own key.")
            }
        }
        .listRowBackground(Theme.surface)
        .task(id: listed) { for provider in listed { await model.loadLive(provider) } }
    }

    // MARK: Tools

    @ViewBuilder
    private func toolsSection(_ tools: BotToolsValue) -> some View {
        Section {
            Toggle("Transcription tools", isOn: Binding(get: { tools.transcription }, set: { set(.tools(BotToolsValue(transcription: $0, translation: tools.translation))) }))
                .accessibilityIdentifier("botVoices.transcription")
            if model.offer.translation || tools.translation {
                Toggle("Translation tools", isOn: Binding(get: { tools.translation }, set: { set(.tools(BotToolsValue(transcription: tools.transcription, translation: $0))) }))
                    .accessibilityIdentifier("botVoices.translation")
            }
        } footer: {
            VStack(alignment: .leading, spacing: 4) {
                Text("Anyone who talks to the bot can use these, and you pay for them.")
                Text("Tools your Bots use in conversations when you ask. Nothing is processed on this screen.")
            }
        }
        .listRowBackground(Theme.surface)
    }

    // MARK: Preview

    private func previewButton(id: String = "botVoices.preview", _ start: @escaping () -> Void) -> some View {
        Group {
            Button(previewing ? String(localized: "Stop preview") : String(localized: "Listen to a preview")) {
                if previewing { stopPreview() } else { start() }
            }
            .accessibilityIdentifier(id)
            if let previewFailure { Text(previewFailure).foregroundStyle(Theme.attention) }
        }
    }

    /// Only after a tap: a provider preview may be billed to the person's key. This phone's voice stays on the phone.
    private func preview(_ choice: BotReadChoice) {
        previewFailure = nil
        if case .device(let voice) = choice {
            ReadAloud.shared.toggle(id: Self.previewID, text: String(localized: "Hi, I'm Mexerica! I'm here to help you organize your day and bring your ideas to life."),
                                    session: session, bot: .device(voice: voice)) { _ in previewFailure = String(localized: "Could not play the preview") }
            return
        }
        play { [token = model.token] in try await BotVoiceAPI.preview(choice, language: LiveCallAPI.language, token: token) }
    }

    private func previewLive(_ choice: BotLiveChoice) {
        previewFailure = nil
        play { [token = model.token] in
            try await LiveCallAPI.preview(provider: choice.provider, model: choice.model, voice: choice.voice, language: LiveCallAPI.language,
                                          token: token, tone: choice.tone?.rawValue, pace: choice.pace?.rawValue)
        }
    }

    private func play(_ fetch: @escaping () async throws -> Data) {
        previewing = true
        let task = Task {
            defer { previewing = false }
            do {
                let audio = try await fetch()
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
        if ReadAloud.shared.readingID == Self.previewID { ReadAloud.shared.stop() }
        previewing = false
    }

    // MARK: Words

    static func title(_ key: String) -> LocalizedStringKey {
        switch key {
        case "speed": "Speed"
        case "stability": "Stability"
        case "similarity": "Similarity to the original voice"
        case "styleExaggeration": "Style intensity"
        case "tone": "Tone of voice"
        default: "Pace"
        }
    }

    static func valueName(_ value: String) -> LocalizedStringKey {
        switch value {
        case "natural": "Natural"
        case "calm": "Calm"
        case "animated": "Animated"
        case "formal": "Formal"
        case "slow": "Slow"
        case "normal": "Normal"
        default: "Fast"
        }
    }

    static func middle(_ key: String, min: Double, max: Double) -> Double {
        key == "speed" && (min...max).contains(1) ? 1 : (min + max) / 2
    }

    static func format(_ key: String, _ value: Double) -> String {
        key == "speed" ? value.formatted(.number.precision(.fractionLength(0...2))) + "×" : (value).formatted(.percent.precision(.fractionLength(0)))
    }
}
