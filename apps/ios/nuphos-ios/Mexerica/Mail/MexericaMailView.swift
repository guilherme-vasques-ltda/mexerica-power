import SwiftUI

enum MailScreen: Hashable {
    case read(MailKey), write(Int), accounts, connect
}

/// The person's E-mail (MEP-1722): the same accounts, folders and drafts as Desktop, on the same routes.
struct MexericaMailView: View {
    let store: MailStore
    let openConnectors: () -> Void
    let onClose: () -> Void

    @Environment(MexericaHome.self) private var home
    @State private var box: MailboxState
    @State private var path: [MailScreen] = []
    @State private var sessions: [Int: MailDraftSession] = [:]

    init(store: MailStore, openConnectors: @escaping () -> Void, onClose: @escaping () -> Void) {
        self.store = store
        self.openConnectors = openConnectors
        self.onClose = onClose
        _box = State(initialValue: MailboxState(api: store.api))
    }

    private var active: Bool { store.state?.active == true }

    /// What the list on screen was read for.
    private struct Asked: Equatable {
        let accounts: [String]
        let place: MailPlace
        let turn: Int
    }

    var body: some View {
        NavigationStack(path: $path) {
            root
                .navigationBarTitleDisplayMode(.inline)
                .navigationDestination(for: MailScreen.self) { destination($0) }
        }
        .overlay(alignment: .bottom) {
            if let toast = home.toast { MexericaToastView(toast: toast).padding(.bottom, 16) }
        }
        .task { await store.refresh() }
        .task(id: active) { if active, box.accounts == nil { await box.loadAccounts() } }
        .task(id: Asked(accounts: (box.accounts ?? []).map(\.id), place: box.place, turn: box.asked)) {
            guard box.accounts?.isEmpty == false else { return }
            if box.place == .drafts { await store.saved() }
            if box.messages == nil || box.place == .drafts { await box.reload() }
        }
        .onChange(of: active) { _, on in if !on { path = [] } }
    }

    @ViewBuilder private var root: some View {
        if store.state == nil {
            unknown
                .navigationTitle(MailText.s("title"))
                .toolbar { closeButton }
        } else if !active {
            MailTurnOn(store: store).toolbar { closeButton }
        } else if box.accounts == nil {
            MailBlank(text: box.failure.map(MailText.why), retry: box.failure == nil ? nil : { Task { await box.loadAccounts() } })
                .navigationTitle(MailText.s("title"))
                .toolbar { closeButton }
        } else if box.accounts?.isEmpty == true {
            MailConnectView(store: store, first: true, openConnectors: openConnectors) { box.put($0); box.show() }
                .toolbar { closeButton }
        } else {
            MailListView(box: box, filters: store.state?.offers("search") == true, act: act, open: openDraft, write: { write(MailDraftSession(api: store.api, accountId: sender)) },
                         accounts: { path.append(.accounts) }, say: say)
                .toolbar { closeButton }
        }
    }

    /// Nothing known about E-mail here: the server has none, could not be asked, or is being asked.
    @ViewBuilder private var unknown: some View {
        if store.answered {
            MailBlank(text: MailText.s("not_offered"))
        } else if store.failed {
            MailBlank(text: MailText.s("load_failed"), retry: { Task { await store.refresh() } }, busy: store.checking)
        } else {
            MailBlank()
        }
    }

    private var closeButton: some ToolbarContent {
        ToolbarItem(placement: .cancellationAction) {
            Button(action: onClose) {
                MexericaIcon("x", size: 17).foregroundStyle(Theme.heading).frame(width: 44, height: 44)
            }
            .accessibilityLabel("Close")
        }
    }

    /// The account a new message starts from: the one being read, else the first.
    private var sender: String {
        if case .folder(let accountId, _) = box.place { return accountId }
        return box.accounts?.first?.id ?? ""
    }

    @ViewBuilder private func destination(_ screen: MailScreen) -> some View {
        switch screen {
        case .read(let key):
            let account = box.account(key.accountId)
            let answers = MailAnswers(store: store, accounts: box.accounts ?? [])
            MailReaderView(api: store.api, key: key, account: (box.accounts?.count ?? 0) > 1 ? account : nil, answers: answers, answer: { message, choice in
                write(answers.start(message, choice))
            }, act: { action in
                let done = await act([key], action)
                if done, action.moves, path.last == .read(key) { path.removeLast() }
                return done
            }, say: say)
        case .write(let number):
            if let session = sessions[number] {
                MailComposerView(store: store, session: session, accounts: box.accounts ?? [], say: say) {
                    if path.last == screen { path.removeLast() }
                } gone: {
                    sessions[number] = nil
                    Task {
                        await store.saved()
                        if box.place == .drafts { await box.loadDrafts() }
                    }
                }
            }
        case .accounts:
            MailAccountsView(store: store, box: box, openConnectors: openConnectors) { path.append(.connect) }
        case .connect:
            MailConnectView(store: store, first: false, openConnectors: openConnectors) {
                box.put($0)
                box.show()
                path = []
            }
        }
    }

    private func write(_ session: MailDraftSession) {
        let number = (sessions.keys.max() ?? 0) + 1
        sessions[number] = session
        path.append(.write(number))
    }

    private func openDraft(_ id: String) {
        Task {
            // The composer just closed may still be saving; read what it, or another device, left.
            await store.saved()
            await box.loadDrafts()
            if let failure = box.failure { return say(MailText.failed(MailText.s("open_draft_failed"), failure)) }
            guard path.isEmpty, let draft = box.drafts?.first(where: { $0.id == id }) else { return }
            write(MailDraftSession(api: store.api, accountId: draft.accountId, saved: draft))
        }
    }

    @discardableResult
    private func act(_ keys: [MailKey], _ action: MailAction) async -> Bool {
        do { try await box.act(keys, action); return true } catch {
            say(MailText.failed(MailText.s("update_failed"), error))
            return false
        }
    }

    /// The home's own notice, so it is still there when this page is already closed.
    private func say(_ text: String) {
        home.toast = .init(text: text, undo: nil)
        AccessibilityNotification.Announcement(text).post()
    }
}

struct MailTurnOn: View {
    let store: MailStore
    @State private var busy = false
    @State private var failure: String?

    var body: some View {
        ScrollView {
            VStack(spacing: 14) {
                MexericaIcon("mail", size: 36).foregroundStyle(Theme.muted)
                Text(verbatim: MailText.s("title")).font(.headline).foregroundStyle(Theme.heading)
                Text(verbatim: MailText.s("intro")).font(.subheadline).foregroundStyle(Theme.body).multilineTextAlignment(.center)
                if let failure { MailNote(text: failure, attention: true) }
                Button(busy ? MailText.s("turning_on") : MailText.s("turn_on")) {
                    busy = true
                    failure = nil
                    Task {
                        do { store.state = try await store.api.activate() } catch { failure = MailText.failed(MailText.s("turn_on_failed"), error) }
                        busy = false
                    }
                }
                .prominentButton()
                .disabled(busy)
                .accessibilityIdentifier("mail-turn-on")
            }
            .padding(28)
            .frame(maxWidth: .infinity)
        }
        .background(Theme.canvas)
    }
}
