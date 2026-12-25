import Foundation
import Observation

/// Whether this team's server offers E-mail to the person. Home keeps one per account and team.
@MainActor @Observable
final class MailStore {
    let api: MailAPI
    /// Nil while unknown or when the server has no E-mail.
    var state: MailState?
    /// The server could not be asked and never answered, which is not the same as having no E-mail.
    private(set) var failed = false
    /// The server said whether it has E-mail.
    private(set) var answered = false
    private(set) var checking = false
    /// Whether there is a way into E-mail.
    var offered: Bool { state != nil || failed }

    /// The draft left behind by the composer just closed, still being saved.
    @ObservationIgnored private var saving: Task<Void, Never>?

    init(api: MailAPI) { self.api = api }

    func refresh() async {
        checking = true
        defer { checking = false }
        do {
            state = try await api.state()
            answered = true
            failed = false
        } catch { failed = !answered }
    }

    /// Saves what is left of a draft after its page is gone.
    func leave(_ session: MailDraftSession, failed: @escaping @MainActor () -> Void = {}) {
        let before = saving
        saving = Task {
            await before?.value
            do { try await session.save() } catch { failed() }
        }
    }

    func saved() async { await saving?.value }
}

nonisolated enum MailPlace: Hashable, Sendable {
    case all, drafts
    /// `path` nil is the account's inbox.
    case folder(accountId: String, path: String?)
}

/// What the E-mail page has loaded, only in memory and only while the page is open: closing it, switching team
/// or signing out drops every message.
@MainActor @Observable
final class MailboxState {
    private(set) var accounts: [MailAccount]?
    private(set) var folders: [String: [MailFolder]] = [:]
    /// Folder branches opened or closed by hand, by account and name.
    var branches: [String: Bool] = [:]
    private(set) var drafts: [MailDraft]?
    private(set) var messages: [MailSummary]?
    /// Accounts that could not be read in the merged view.
    private(set) var unread: [MailAccount] = []
    /// Accounts whose server cannot do this search.
    private(set) var unsupported: [MailAccount] = []
    private(set) var failure: MailFailure?
    private(set) var loading = false
    private(set) var query = ""
    /// Grows with every `show`, so choosing the same place or searching the same words again reads again.
    private(set) var asked = 0
    private var chosen: MailPlace?
    private var pages: [String: [MailSummary]] = [:]
    private var cursors: [String: String] = [:]

    @ObservationIgnored private let api: MailAPI
    @ObservationIgnored private var turn = 0

    init(api: MailAPI) { self.api = api }

    var hasMore: Bool { messages != nil && !cursors.isEmpty }

    /// The chosen place while it exists, else the merged inbox or the only one.
    var place: MailPlace {
        let all = accounts ?? []
        switch chosen {
        case .drafts: return .drafts
        case .all where all.count > 1: return .all
        case .folder(let accountId, _) where all.contains { $0.id == accountId }: return chosen!
        default: return all.count == 1 ? .folder(accountId: all[0].id, path: nil) : .all
        }
    }

    /// The folder on screen, once the account's folders are known.
    var folder: MailFolder? {
        guard case .folder(let accountId, let path) = place, let known = folders[accountId] else { return nil }
        return known.first { $0.path == (path ?? MailRules.inboxPath(known)) }
    }

    func account(_ id: String) -> MailAccount? { accounts?.first { $0.id == id } }

    func loadAccounts() async {
        failure = nil
        do { accounts = try await api.accounts() } catch { failure = MailFailure(error) }
    }

    func loadDrafts() async {
        failure = nil
        do { drafts = try await api.drafts() } catch { failure = MailFailure(error) }
    }

    /// Another place or another search: what was on screen does not belong to it.
    func show(_ place: MailPlace? = nil, query: String = "") {
        chosen = place ?? self.place
        self.query = query
        messages = nil
        failure = nil
        unread = []
        unsupported = []
        loading = false
        turn += 1
        asked += 1
    }

    @discardableResult
    func loadFolders(_ accountId: String) async throws -> [MailFolder] {
        let read = try await api.folders(accountId)
        folders[accountId] = read
        return read
    }

    /// The first page of the place, or everything again after a change.
    func reload() async {
        let at = place
        if at == .drafts { return await loadDrafts() }
        turn += 1
        let mine = turn
        loading = true
        failure = nil
        do {
            let (read, missed, cannot) = try await read(at, from: nil)
            guard mine == turn else { return }
            pages = read.mapValues(\.messages)
            cursors = read.compactMapValues(\.nextCursor)
            unread = (accounts ?? []).filter { missed.contains($0.id) }
            unsupported = (accounts ?? []).filter { cannot.contains($0.id) }
            messages = MailRules.merge(pages, cursors: cursors)
        } catch {
            guard mine == turn else { return }
            failure = MailFailure(error)
        }
        loading = false
    }

    func loadOlder() async throws {
        guard !loading, hasMore else { return }
        turn += 1
        let mine = turn
        loading = true
        defer { if mine == turn { loading = false } }
        let (read, _, _) = try await read(place, from: cursors)
        guard mine == turn else { return }
        for (id, page) in read {
            pages[id, default: []] += page.messages
            cursors[id] = page.nextCursor
        }
        messages = MailRules.merge(pages, cursors: cursors)
    }

    private func read(_ at: MailPlace, from: [String: String]?) async throws -> (pages: [String: MailPage], missed: Set<String>, cannot: Set<String>) {
        let q = query
        var ids = (accounts ?? []).map(\.id)
        var path: String?
        if case .folder(let accountId, let chosen) = at { (ids, path) = ([accountId], chosen) }
        if let from { ids = ids.filter { from[$0] != nil } }
        let jobs = ids.map { id in
            (id, Task { @MainActor in
                let known = from == nil ? nil : self.folders[id]
                let inbox: String
                if let path { inbox = path } else if let known { inbox = MailRules.inboxPath(known) } else { inbox = MailRules.inboxPath(try await self.loadFolders(id)) }
                return try await self.api.messages(id, folder: inbox, query: q, cursor: from?[id])
            })
        }
        var pages: [String: MailPage] = [:]
        var failed: MailFailure?
        var cannot = Set<String>()
        for (id, job) in jobs {
            do { pages[id] = try await job.value } catch {
                let failure = MailFailure(error)
                failed = failed ?? failure
                if failure.code == MailFailure.searchUnsupported { cannot.insert(id) }
            }
        }
        if let failed, from != nil || pages.isEmpty { throw failed }
        return (pages, Set(ids).subtracting(pages.keys).subtracting(cannot), cannot)
    }

    /// Asks the server first; the list changes only with what it accepted.
    func act(_ keys: [MailKey], _ action: MailAction) async throws {
        var failed: MailFailure?
        var done = Set<MailKey>()
        for (account, mine) in Dictionary(grouping: keys, by: \.accountId) {
            do {
                try await api.act(account, mine.map(\.id), action)
                done.formUnion(mine)
            } catch { failed = MailFailure(error) }
        }
        pages = pages.mapValues { messages in
            if action.moves { return messages.filter { !done.contains($0.key) } }
            return messages.map { message in
                guard done.contains(message.key) else { return message }
                var next = message
                switch action {
                case .read: next.read = true
                case .unread: next.read = false
                case .star: next.starred = true
                default: next.starred = false
                }
                return next
            }
        }
        if messages != nil { messages = MailRules.merge(pages, cursors: cursors) }
        if let failed { throw failed }
    }

    func put(_ account: MailAccount) {
        var all = accounts ?? []
        if let at = all.firstIndex(where: { $0.id == account.id }) { all[at] = account } else { all.append(account) }
        accounts = all
    }

    func removed(_ accountId: String) {
        accounts?.removeAll { $0.id == accountId }
        folders[accountId] = nil
        show()
    }
}

nonisolated extension MailFailure {
    static let searchUnsupported = "mail_search_unsupported"

    init(_ error: any Error) { self = error as? MailFailure ?? MailFailure(code: nil) }
}
