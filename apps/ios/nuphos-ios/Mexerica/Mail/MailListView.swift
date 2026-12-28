import SwiftUI

struct MailListView: View {
    let box: MailboxState
    let filters: Bool
    let act: ([MailKey], MailAction) async -> Bool
    let open: (String) -> Void
    let write: () -> Void
    let accounts: () -> Void
    let say: (String) -> Void

    @State private var typed = ""
    @State private var choosing = false
    @State private var editing = EditMode.inactive
    @State private var selected = Set<MailKey>()

    private var drafts: Bool { box.place == .drafts }
    private var picked: [MailSummary] { editing.isEditing ? (box.messages ?? []).filter { selected.contains($0.key) } : [] }

    var body: some View {
        Group {
            if drafts {
                draftList
            } else if let messages = box.messages, box.failure == nil {
                messageList(messages)
            } else {
                MailBlank(text: box.failure.map(MailText.why), retry: box.failure == nil || box.failure?.code == MailFailure.searchUnsupported ? nil : { Task { await box.reload() } })
            }
        }
        .background(Theme.canvas)
        .navigationTitle(picked.isEmpty ? MailText.s("title") : MailText.s("selected", "\(picked.count)"))
        .modifier(MailSearch(shown: !drafts, filters: filters, typed: $typed) { box.show(query: MailRules.oneLine(typed).trimmingCharacters(in: .whitespaces)) })
        .onChange(of: typed) { _, text in if text.isEmpty, !box.query.isEmpty { box.show() } }
        .onChange(of: box.place) { _, _ in typed = box.query; stopEditing() }
        .onChange(of: editing.isEditing) { _, _ in selected = [] }
        .toolbar { bar }
        .environment(\.editMode, $editing)
        .sheet(isPresented: $choosing) {
            MailPlacesView(box: box) { choosing = false } accounts: { choosing = false; accounts() }
        }
    }

    private func stopEditing() { editing = .inactive }

    @ToolbarContentBuilder private var bar: some ToolbarContent {
        if picked.isEmpty {
            ToolbarItem(placement: .principal) { placeButton }
        }
        ToolbarItemGroup(placement: .topBarTrailing) {
            if !drafts, box.messages?.isEmpty == false { EditButton() }
            if !editing.isEditing {
                Button(action: write) { LucideIcon("square-pen", size: 18).frame(width: 44, height: 44) }
                    .accessibilityLabel(MailText.s("new"))
                    .accessibilityIdentifier("mail-new")
            }
        }
        if editing.isEditing {
            ToolbarItemGroup(placement: .bottomBar) {
                Button(MailText.s("select_all")) { selected = Set((box.messages ?? []).map(\.key)) }
                Spacer()
                let unread = picked.contains { !$0.read }
                barButton(unread ? "mail-open" : "mail", unread ? MailText.s("mark_read") : MailText.s("mark_unread"), unread ? .read : .unread)
                barButton("archive", MailText.s("archive"), .archive)
                barButton("trash-2", MailText.s("trash"), .trash)
            }
        }
    }

    private func barButton(_ icon: String, _ label: String, _ action: MailAction) -> some View {
        Button {
            let keys = picked.map(\.key)
            stopEditing()
            Task { _ = await act(keys, action) }
        } label: { LucideIcon(icon, size: 18).frame(width: 44, height: 44) }
            .accessibilityLabel(label)
            .disabled(picked.isEmpty)
    }

    private var placeName: String {
        switch box.place {
        case .all: MailText.s("all_accounts")
        case .drafts: MailText.s("drafts")
        case .folder(_, let path): box.folder.map(MailText.folder) ?? path ?? MailText.s("inbox")
        }
    }

    private var placeButton: some View {
        Button { choosing = true } label: {
            VStack(spacing: 0) {
                HStack(spacing: 4) {
                    Text(verbatim: placeName).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.heading)
                    LucideIcon("chevron-down", size: 14).foregroundStyle(Theme.muted)
                }
                if case .folder(let accountId, _) = box.place, let account = box.account(accountId) {
                    Text(verbatim: account.address).font(Theme.Text.micro).foregroundStyle(Theme.muted)
                }
            }
            .lineLimit(1)
            .frame(minHeight: 44)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityHint(MailText.s("folders"))
        .accessibilityIdentifier("mail-place")
    }

    private func messageList(_ messages: [MailSummary]) -> some View {
        List(selection: $selected) {
            if !box.unread.isEmpty {
                MailNote(text: MailText.s("accounts_failed", box.unread.map(\.address).joined(separator: ", ")), attention: true)
                    .listRowSeparator(.hidden).listRowBackground(Theme.canvas).selectionDisabled()
            }
            if !box.unsupported.isEmpty {
                MailNote(text: MailText.s("search_unsupported", box.unsupported.map(\.address).joined(separator: ", ")), attention: true)
                    .listRowSeparator(.hidden).listRowBackground(Theme.canvas).selectionDisabled()
            }
            if messages.isEmpty {
                Text(verbatim: box.query.isEmpty ? MailText.s("no_messages") : MailText.s("no_match"))
                    .font(.subheadline).foregroundStyle(Theme.body)
                    .frame(maxWidth: .infinity).padding(.vertical, 40)
                    .listRowSeparator(.hidden).listRowBackground(Theme.canvas).selectionDisabled()
            }
            let outgoing = ["sent", "drafts"].contains(box.folder?.role)
            ForEach(messages, id: \.key) { message in
                NavigationLink(value: MailScreen.read(message.key)) {
                    MailRow(message: message, account: box.place == .all ? box.account(message.accountId) : nil, outgoing: outgoing)
                }
                .listRowBackground(Theme.canvas)
                .accessibilityIdentifier("mail-row")
                .swipeActions(edge: .trailing, allowsFullSwipe: false) {
                    action(message, .trash).tint(Theme.danger)
                    action(message, .archive).tint(Theme.swipeAction)
                }
                .swipeActions(edge: .leading) { action(message, message.read ? .unread : .read).tint(Theme.swipeAction) }
                .contextMenu {
                    action(message, message.read ? .unread : .read)
                    action(message, message.starred ? .unstar : .star)
                    action(message, .archive)
                    action(message, .trash)
                }
            }
            if box.hasMore {
                Button {
                    Task { do { try await box.loadOlder() } catch { say(MailText.failed(MailText.s("older_failed"), error)) } }
                } label: {
                    Text(verbatim: box.loading ? MailText.s("loading") : MailText.s("load_older"))
                        .font(.subheadline.weight(.medium)).foregroundStyle(Theme.link).frame(maxWidth: .infinity, minHeight: 44)
                }
                .disabled(box.loading)
                .listRowSeparator(.hidden).listRowBackground(Theme.canvas).selectionDisabled()
                .accessibilityIdentifier("mail-older")
            }
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        .refreshable { await box.reload() }
        .accessibilityIdentifier("mail-list")
    }

    private func action(_ message: MailSummary, _ action: MailAction) -> some View {
        Button { Task { _ = await act([message.key], action) } } label: { MailLabel(action.label, action.icon) }
    }

    @ViewBuilder private var draftList: some View {
        if box.failure != nil {
            MailBlank(text: MailText.s("drafts_failed"), retry: { Task { await box.loadDrafts() } })
        } else if let drafts = box.drafts {
            List {
                if drafts.isEmpty {
                    Text(verbatim: MailText.s("no_drafts")).font(.subheadline).foregroundStyle(Theme.body)
                        .frame(maxWidth: .infinity).padding(.vertical, 40)
                        .listRowSeparator(.hidden).listRowBackground(Theme.canvas)
                }
                ForEach(drafts.sorted { $0.updatedAt > $1.updatedAt }) { draft in
                    Button { open(draft.id) } label: { MailDraftRow(draft: draft) }
                        .buttonStyle(.plain)
                        .listRowBackground(Theme.canvas)
                        .accessibilityIdentifier("mail-draft")
                }
            }
            .listStyle(.plain)
            .scrollContentBackground(.hidden)
            .refreshable { await box.loadDrafts() }
        } else {
            MailBlank()
        }
    }
}

extension MailAction {
    var label: String {
        switch self {
        case .read: MailText.s("mark_read")
        case .unread: MailText.s("mark_unread")
        case .star: MailText.s("add_star")
        case .unstar: MailText.s("remove_star")
        case .archive: MailText.s("archive")
        case .trash: MailText.s("trash")
        }
    }

    var icon: String {
        switch self {
        case .read: "mail-open"
        case .unread: "mail"
        case .star, .unstar: "star"
        case .archive: "archive"
        case .trash: "trash-2"
        }
    }
}

/// The drafts have no search.
private struct MailSearch: ViewModifier {
    let shown: Bool
    let filters: Bool
    @Binding var typed: String
    let search: () -> Void

    /// Between one word and the next, where a filter can start.
    private var offering: Bool { filters && (typed.isEmpty || typed.hasSuffix(" ")) }

    func body(content: Content) -> some View {
        if shown {
            content.searchable(text: $typed, prompt: Text(verbatim: MailText.s("search"))).onSubmit(of: .search, search)
                .searchSuggestions {
                    if offering {
                        Section(MailText.s("filters")) {
                            filter("filter_sender", "from:")
                            filter("filter_cc", "cc:")
                            filter("filter_read", "is:read ")
                            filter("filter_unread", "is:unread ")
                            filter("filter_week", "newer_than:7d ")
                            filter("filter_after", "after:\(MailRules.searchDay(30))")
                            filter("filter_before", "before:\(MailRules.searchDay(0))")
                        }
                    }
                }
        } else {
            content
        }
    }

    /// Writes a filter in the search field, where the person completes it.
    private func filter(_ name: String, _ words: String) -> some View {
        Button { typed += words } label: { Text(verbatim: MailText.s(name)).foregroundStyle(Theme.heading) }
            .accessibilityIdentifier("mail-\(name)")
    }
}

struct MailRow: View {
    let message: MailSummary
    let account: MailAccount?
    let outgoing: Bool

    private var people: String {
        let names = (outgoing ? message.to : message.from).map(\.shown).joined(separator: ", ")
        return names.isEmpty ? (outgoing ? MailText.s("no_recipient") : MailText.s("unknown_sender")) : names
    }

    var body: some View {
        let weight: Font.Weight = message.read ? .regular : .semibold
        VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 8) {
                Text(verbatim: people).font(.body.weight(weight)).foregroundStyle(Theme.heading).lineLimit(1)
                Spacer(minLength: 4)
                Text(verbatim: MailDates.short(message.date)).font(Theme.Text.caption).foregroundStyle(Theme.muted)
            }
            HStack(spacing: 6) {
                Text(verbatim: MailText.subject(message.subject)).font(.subheadline.weight(weight))
                    .foregroundStyle(message.read ? Theme.body : Theme.heading).lineLimit(1)
                Spacer(minLength: 4)
                if message.answered { mark("reply", MailText.s("replied")) }
                if message.hasAttachments { mark("paperclip", MailText.s("has_attachments")) }
                if message.starred { mark("star", MailText.s("starred")) }
            }
            if let account { MailAddress(account: account) }
        }
        .padding(.vertical, 4)
        .accessibilityElement(children: .combine)
        .accessibilityValue(message.read ? "" : MailText.s("unread"))
    }

    private func mark(_ icon: String, _ label: String) -> some View {
        LucideIcon(icon, size: 14).foregroundStyle(Theme.muted).accessibilityLabel(label)
    }
}

private struct MailDraftRow: View {
    let draft: MailDraft

    var body: some View {
        let people = draft.to.map(\.shown).joined(separator: ", ")
        VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 8) {
                Text(verbatim: people.isEmpty ? MailText.s("no_recipient") : people).font(.body).foregroundStyle(Theme.heading).lineLimit(1)
                Spacer(minLength: 4)
                Text(verbatim: MailDates.short(draft.updatedAt)).font(Theme.Text.caption).foregroundStyle(Theme.muted)
            }
            Text(verbatim: MailText.subject(draft.subject)).font(.subheadline).foregroundStyle(Theme.body).lineLimit(1)
            if !draft.editable {
                Text(verbatim: draft.state == "sending" ? MailText.s("sending") : MailText.s("state_uncertain"))
                    .font(Theme.Text.caption).foregroundStyle(Theme.attention)
            }
        }
        .padding(.vertical, 4)
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(.rect)
        .accessibilityElement(children: .combine)
    }
}

/// Where to read: every account together, the drafts, or one account's folder.
struct MailPlacesView: View {
    let box: MailboxState
    let close: () -> Void
    let accounts: () -> Void
    @State private var open: String?
    @AppStorage("mexerica.mail.compact-folders") private var compact = false

    init(box: MailboxState, close: @escaping () -> Void, accounts: @escaping () -> Void) {
        self.box = box
        self.close = close
        self.accounts = accounts
        var first = box.accounts?.count == 1 ? box.accounts?.first?.id : nil
        if case .folder(let accountId, _) = box.place { first = accountId }
        _open = State(initialValue: first)
    }

    private func go(_ place: MailPlace) {
        box.show(place)
        close()
    }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    row(MailText.s(compact ? "folders_all" : "folders_fewer"), current: false) { compact.toggle() }
                        .accessibilityIdentifier("mail-compact")
                    if (box.accounts?.count ?? 0) > 1 { row(MailText.s("all_accounts"), current: box.place == .all) { go(.all) } }
                    if !compact { row(MailText.s("drafts"), current: box.place == .drafts) { go(.drafts) } }
                }
                ForEach(box.accounts ?? []) { account in
                    Section {
                        Button { open = open == account.id ? nil : account.id } label: {
                            HStack(spacing: 10) {
                                MailAccountDot(color: account.color)
                                Text(verbatim: account.address).foregroundStyle(Theme.heading).lineLimit(1)
                                Spacer(minLength: 8)
                                LucideIcon(open == account.id ? "chevron-up" : "chevron-down", size: 14).foregroundStyle(Theme.muted)
                            }
                            .frame(minHeight: 28)
                            .contentShape(.rect)
                        }
                        .buttonStyle(.plain)
                        if account.needsReconnect {
                            Button(MailText.s("reconnect"), action: accounts).foregroundStyle(Theme.link)
                        }
                        if open == account.id { folders(account.id) }
                    }
                }
                if let hidden { Section { row(hidden, current: true) { compact = false } } }
                Section { row(MailText.s("accounts"), current: false, action: accounts).accessibilityIdentifier("mail-accounts") }
            }
            .listRowBackground(Theme.raised)
            .scrollContentBackground(.hidden)
            .background(Theme.canvas)
            .navigationTitle(MailText.s("folders"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(action: close) { MexericaIcon("x", size: 17).foregroundStyle(Theme.heading).frame(width: 44, height: 44) }
                        .accessibilityLabel("Close")
                }
            }
        }
        .presentationDetents([.medium, .large])
        .task(id: open) { if let open, box.folders[open] == nil { _ = try? await box.loadFolders(open) } }
    }

    /// The short list leaves this out, so it gets a line of its own that leads back to the full one.
    private var hidden: String? {
        guard compact else { return nil }
        if box.place == .drafts { return MailText.s("drafts") }
        guard let folder = box.folder, !MailRules.inCompactList(folder) else { return nil }
        return MailText.folder(folder)
    }

    @ViewBuilder private func folders(_ accountId: String) -> some View {
        if let folders = box.folders[accountId] {
            ForEach(MailRules.ordered(folders.filter { $0.role != "other" }).filter { !compact || MailRules.inCompactList($0) }, id: \.path) { folder in
                row(MailText.folder(folder), current: here(accountId, folder), count: folder.unread) { go(.folder(accountId: accountId, path: folder.path)) }
            }
            if !compact {
                let tree = MailRules.folderTree(folders, nested: box.account(accountId)?.provider == "gmail")
                ForEach(shown(tree, accountId, depth: 0), id: \.node.key) { own($0, accountId) }
            }
        } else {
            row(MailText.s("inbox"), current: false) { go(.folder(accountId: accountId, path: nil)) }
        }
    }

    /// The rows of the person's own folders that are open: a branch opens by hand, or around the folder being read.
    private func shown(_ nodes: [MailFolderNode], _ accountId: String, depth: Int) -> [(node: MailFolderNode, depth: Int, open: Bool)] {
        var reading: String?
        if case .folder(accountId, _) = box.place { reading = box.folder?.path }
        return nodes.flatMap { node -> [(node: MailFolderNode, depth: Int, open: Bool)] in
            let open = !node.children.isEmpty && (box.branches["\(accountId)\n\(node.key)"] ?? reading.map(node.holds) ?? false)
            return [(node, depth, open)] + (open ? shown(node.children, accountId, depth: depth + 1) : [])
        }
    }

    private func own(_ item: (node: MailFolderNode, depth: Int, open: Bool), _ accountId: String) -> some View {
        let node = item.node
        let toggle = { box.branches["\(accountId)\n\(node.key)"] = !item.open }
        return HStack(spacing: 4) {
            row(node.label, current: node.folder.map { here(accountId, $0) } ?? false, count: node.folder?.unread ?? 0) {
                if let folder = node.folder { go(.folder(accountId: accountId, path: folder.path)) } else { toggle() }
            }
            if !node.children.isEmpty {
                Button(action: toggle) {
                    LucideIcon(item.open ? "chevron-up" : "chevron-down", size: 14).foregroundStyle(Theme.muted)
                        .frame(width: 44, height: 28).contentShape(.rect)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(MailText.s(item.open ? "folder_collapse" : "folder_expand", node.key))
            }
        }
        .padding(.leading, CGFloat(item.depth) * 16)
    }

    private func here(_ accountId: String, _ folder: MailFolder) -> Bool {
        if case .folder(accountId, _) = box.place { return box.folder?.path == folder.path }
        return false
    }

    private func row(_ label: String, current: Bool, count: Int = 0, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 10) {
                Text(verbatim: label).fontWeight(current ? .semibold : .regular)
                    .foregroundStyle(current ? Theme.actionPrimary : Theme.heading).lineLimit(1)
                Spacer(minLength: 8)
                if count > 0 { Text(count, format: .number).font(.subheadline.monospacedDigit()).foregroundStyle(Theme.muted) }
            }
            .frame(minHeight: 28)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(current ? .isSelected : [])
    }
}
