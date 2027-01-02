import Foundation
import Observation

/// The state the new home (MEP-413) shares across its bar, the Bots page's Sessions, Search and the
/// Agenda, for the selected team. What the server announced decides what shows: on a server without
/// Sessions the Bots list is the one before, and nothing is kept on the device in their place.
@MainActor @Observable
final class MexericaHome {
    enum TasksView: Hashable { case list, agenda }

    /// A sheet about Sessions, shown over the home.
    enum SectionSheet: Identifiable, Equatable {
        /// A new Session, with the Bot that goes into it, when made from a Bot's "Move to".
        case create(withSessionId: String?)
        case rename(BotSection)
        case delete(BotSection)

        var id: String {
            switch self {
            case .create(let sessionId): "create:\(sessionId ?? "")"
            case .rename(let section): "rename:\(section.id)"
            case .delete(let section): "delete:\(section.id)"
            }
        }
    }

    struct Toast: Identifiable, Equatable {
        let id = UUID()
        let text: String
        /// The list before the change, which Undo brings back.
        let undo: [BotSection]?

        static func == (a: Toast, b: Toast) -> Bool { a.id == b.id }
    }

    private(set) var capabilities = MexericaHomeCapabilities.none
    /// The team's projects (MEP-500), read with the rest on each refresh.
    let projects = MexericaProjectsStore()
    /// The person's E-mail in this team (MEP-1722); shown only when the server offers it.
    private(set) var mail: MailStore?
    /// What the server's storage announces; the Drive shows only when it does (MEP-1833).
    private(set) var storage = StorageCapabilities.none
    /// The server's list, then each change not yet saved applied over it, in order.
    private(set) var sections: [BotSection] = []
    /// Read from the server: Sessions show only then.
    private(set) var sectionsLoaded = false

    var searchOpen = false
    var railOpen = false
    var tasksView: TasksView = .list
    /// Berga of the open team: the card on Bots and its proposals in the Inbox.
    let berga = MexericaBergaStore()
    /// Devices asking into the person's Vault, which this one can approve.
    private(set) var vaultPending: [VaultAPI.Device] = []
    /// What the Inbox holds besides questions.
    var inboxExtras: Int { berga.waiting.proposals.count + vaultPending.count }

    /// Only a device already in the Vault can approve another, so any other shows nothing.
    func refreshVault(token: String, userId: String) async {
        guard let mine = VaultDeviceKey.meta(for: userId), let devices = try? await VaultAPI.devices(token: token),
              devices.contains(where: { $0.id == mine.deviceId && $0.state == .enrolled }) else {
            if !Task.isCancelled { vaultPending = [] }
            return
        }
        vaultPending = devices.filter { $0.state == .pending && $0.id != mine.deviceId }
    }

    /// What the projects sheet opens on; nil while it is closed.
    var projectsRoute: MexericaProjectsRoute?
    /// A project's form or a new task is open over Projects: a link must not close what is being written.
    var writingInProjects = false
    /// Local to the Bots list. Changing it must not reload or filter the team's tasks.
    var botFilter = BotListFilter.all
    var botQuery = ""
    var unreadTasks = false
    var sheet: SectionSheet?
    var toast: Toast?
    /// The drop places a dragged Bot is over, each with its Session's name (or "My Bots").
    var dropTargets: [String: String] = [:]
    var dropTarget: String? { dropTargets.values.first }
    /// "My Bots" folded, on this device only: it is not a Session the server keeps.
    var looseCollapsed = false

    private var confirmed = BotSectionsSnapshot.empty
    private var pending: [BotSectionsEdit] = []
    private var saving: Task<Void, Never>?
    private var token = ""
    private var teamId = ""

    private static let hintKey = "mexerica.home.sectionsHintDismissed"
    var hintDismissed = UserDefaults.standard.bool(forKey: MexericaHome.hintKey) {
        didSet { UserDefaults.standard.set(hintDismissed, forKey: Self.hintKey) }
    }

    var showsSections: Bool { capabilities.botSections && sectionsLoaded }
    var showsAgenda: Bool { capabilities.automationCalendar }
    var showsMail: Bool { mail?.offered == true }
    var showsDrive: Bool { storage.drive }

    /// Asks the server what it offers and reads the Sessions: on a team change and on coming back to the app.
    func refresh(token: String, teamId: String) async {
        if teamId != self.teamId {
            botFilter = .all
            botQuery = ""
            sections = []
            sectionsLoaded = false
            confirmed = .empty
            pending = []
            sheet = nil
        }
        if mail == nil || token != self.token || teamId != self.teamId { mail = MailStore(api: MailAPI(token: token, teamId: teamId)) }
        if token != self.token { storage = .none }
        self.token = token
        self.teamId = teamId
        berga.follow(token: token, teamId: teamId)
        Task { [mail] in await mail?.refresh() }
        Task {
            let read = await BotStorageAPI.capabilities(token: token, base: NuphosAPI.baseURL(for: token), consentVersion: AccountAPI.aiConsentVersion)
            if read.botStorage, token == self.token { storage = read }
        }
        Task { await projects.refresh(token: token, teamId: teamId) }
        let capabilities = await MexericaHomeAPI.capabilities(token: token, teamId: teamId)
        guard teamId == self.teamId else { return }
        self.capabilities = capabilities
        if !capabilities.automationCalendar { tasksView = .list }
        guard capabilities.botSections else {
            sections = []
            sectionsLoaded = false
            return
        }
        guard pending.isEmpty, let read = try? await MexericaHomeAPI.sections(token: token, teamId: teamId),
              teamId == self.teamId, pending.isEmpty else { return }
        confirmed = read
        sections = read.sections
        sectionsLoaded = true
    }

    func section(of sessionId: String) -> BotSection? { BotSections.section(of: sessionId, in: sections) }

    /// Applies a change on screen at once and saves it after the ones before it.
    func perform(_ edit: BotSectionsEdit, toast text: String? = nil, undoable: Bool = true) {
        guard showsSections else { return }
        let before = sections
        pending.append(edit)
        sections = edit.apply(to: sections)
        if let text { toast = Toast(text: text, undo: undoable ? before : nil) }
        let previous = saving
        let saver = MexericaHomeAPI.saver(token: token, teamId: teamId)
        let team = teamId
        saving = Task {
            await previous?.value
            let outcome = await saver.save(edit, over: confirmed)
            guard team == teamId, !pending.isEmpty else { return }
            pending.removeFirst()
            switch outcome {
            case .saved(let snapshot):
                confirmed = snapshot
            case .failed(let snapshot, let conflict):
                confirmed = snapshot
                toast = Toast(text: conflict
                    ? String(localized: "Your Sessions changed on another device. Showing the latest.")
                    : String(localized: "Couldn't save your Sessions. Check your connection and try again."), undo: nil)
            }
            sections = pending.reduce(confirmed.sections) { $1.apply(to: $0) }
        }
    }

    func undo(_ toast: Toast) {
        guard let kept = toast.undo else { return }
        self.toast = nil
        perform(.restore(kept), undoable: false)
    }

    func create(name: String, with sessionId: String?) {
        let name = BotSections.trimmed(name)
        perform(.create(id: BotSections.newId(), name: name, sessionIds: sessionId.map { [$0] } ?? []),
                toast: sessionId == nil
                    ? String(localized: "Session \(name) created. Drag Bots into it")
                    : String(localized: "Session \(name) created"))
    }

    func rename(_ section: BotSection, to name: String) {
        perform(.rename(id: section.id, name: BotSections.trimmed(name)), toast: String(localized: "Session renamed"))
    }

    func delete(_ section: BotSection) {
        perform(.delete(id: section.id), toast: String(localized: "Session \(section.name) deleted"))
    }

    func toggle(_ section: BotSection) {
        perform(.setCollapsed(id: section.id, collapsed: !section.collapsed), undoable: false)
    }

    /// Into `sectionId` (nil: "My Bots"), at `index` or at the end.
    func move(_ sessionId: String, title: String, to sectionId: String?, at index: Int? = nil) {
        let current = section(of: sessionId)?.id
        if current == sectionId, index == nil { return }
        let place = sectionId.flatMap { id in sections.first { $0.id == id }?.name } ?? String(localized: "My Bots")
        perform(.move(sessionId: sessionId, sectionId: sectionId, index: index),
                toast: current == sectionId ? nil : String(localized: "\(title) moved to \(place)"))
    }
}
