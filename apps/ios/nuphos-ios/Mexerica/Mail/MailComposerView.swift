import PhotosUI
import SwiftUI
import UniformTypeIdentifiers

/// Writing one draft. It is saved on the server a moment after the last key, when the app leaves the screen and on closing.
struct MailComposerView: View {
    let store: MailStore
    let session: MailDraftSession
    let accounts: [MailAccount]
    let say: (String) -> Void
    let close: () -> Void
    let gone: () -> Void

    @Environment(\.scenePhase) private var scenePhase
    @State private var copies: Bool
    @State private var problem: String?
    @State private var confirming: MailDraft?
    @State private var discarding = false
    @State private var importing = false
    @State private var picking = false
    @State private var photos: [PhotosPickerItem] = []

    init(store: MailStore, session: MailDraftSession, accounts: [MailAccount], say: @escaping (String) -> Void,
         close: @escaping () -> Void, gone: @escaping () -> Void) {
        self.store = store
        self.session = session
        self.accounts = accounts
        self.say = say
        self.close = close
        self.gone = gone
        _copies = State(initialValue: !(session.fields.cc + session.fields.bcc).isEmpty)
    }

    private var sending: Bool { session.busy == .sending }
    private var locked: Bool { sending || session.draft?.editable == false }
    private var attachable: Bool { !locked && session.busy != .attaching }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                notes
                from
                line(MailText.s("to"), \.to, "mail-to", .emailAddress)
                if copies {
                    line(MailText.s("cc"), \.cc, "mail-cc", .emailAddress)
                    line(MailText.s("bcc"), \.bcc, "mail-bcc", .emailAddress)
                } else {
                    Button { copies = true } label: {
                        Text(verbatim: MailText.s("add_copies")).font(.subheadline.weight(.medium)).foregroundStyle(Theme.link)
                            .frame(minHeight: 44).contentShape(.rect)
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("mail-copies")
                }
                line(MailText.s("subject"), \.subject, "mail-subject-field", .default, limit: MailLimits.subjectCharacters)
                TextField(MailText.s("message"), text: Binding(get: { session.fields.text }, set: { value in
                    session.edit { $0.text = MailRules.cut(value, MailLimits.bodyCharacters) }
                }), axis: .vertical)
                    .font(.body)
                    .foregroundStyle(Theme.heading)
                    .lineLimit(8...)
                    .disabled(locked)
                    .padding(.vertical, 12)
                    .accessibilityIdentifier("mail-body")
                ForEach(session.draft?.attachments ?? []) { attached($0) }
                footer
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(Theme.canvas)
        .navigationTitle(session.isReply ? MailText.s("reply") : session.isForward ? MailText.s("forward") : MailText.s("new"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { bar }
        .task { if session.isForward { attempt(MailText.s("copy_files_failed")) { try await session.prepare() } } }
        .task(id: session.fields) {
            try? await Task.sleep(for: .milliseconds(1200))
            if !Task.isCancelled, session.dirty { attempt(MailText.s("save_draft_failed")) { try await session.save() } }
        }
        .onChange(of: scenePhase) { _, phase in if phase == .background { store.leave(session) } }
        .onDisappear {
            store.leave(session) { say(MailText.s("save_draft_failed")) }
            gone()
        }
        .fileImporter(isPresented: $importing, allowedContentTypes: [.item], allowsMultipleSelection: true) { result in
            if case .success(let urls) = result { attach(count: urls.count) { try await MailPicked.read(urls) } }
        }
        .photosPicker(isPresented: $picking, selection: $photos, maxSelectionCount: MailLimits.attachments, matching: .any(of: [.images, .videos]))
        .onChange(of: photos) { _, items in
            guard !items.isEmpty else { return }
            photos = []
            attach(count: items.count) { try await MailPicked.read(items) }
        }
        .sheet(item: $confirming) { asked in
            MailConfirmSend(draft: asked, from: accounts.first { $0.id == asked.accountId }) { confirming = nil } send: {
                confirming = nil
                send(asked)
            }
        }
        .alert(MailText.s("discard_title"), isPresented: $discarding) {
            Button(MailText.s("discard"), role: .destructive) {
                attempt(MailText.s("discard_failed")) { try await session.discard(); close() }
            }
            Button("Cancel", role: .cancel) {}
        } message: { Text(verbatim: MailText.s("discard_body")) }
    }

    // MARK: Requests

    /// Requests about the draft outlive the page: closing it never cuts a send or a save in half.
    private func attempt(_ title: String, _ job: @escaping @MainActor () async throws -> Void) {
        problem = nil
        Task {
            do { try await job() } catch {
                let why = MailText.failed(title, error)
                if session.done { say(why); close() } else { problem = why }
            }
        }
    }

    private func review() {
        attempt(MailText.s("send_failed")) {
            switch try await session.review() {
            case .ready(let draft): confirming = draft
            case .invalid: problem = MailText.s("invalid_address")
            case .empty: problem = MailText.s("add_recipient")
            case .tooMany: problem = MailText.s("use_up_to", "\(MailLimits.recipients)")
            case .ignored: if session.done { close() }
            }
        }
    }

    private func send(_ confirmed: MailDraft) {
        attempt(MailText.s("send_failed")) {
            switch try await session.send(confirmed) {
            case .sent(let rejected, let savedToSent):
                var lines = [MailText.s("sent")]
                if !rejected.isEmpty { lines.append(MailText.s("some_refused") + ": " + rejected.joined(separator: ", ")) }
                if !savedToSent { lines.append(MailText.s("no_sent_copy")) }
                say(lines.joined(separator: "\n"))
                close()
            case .unknown: if session.done { say(MailText.s("may_have_sent")); close() }
            case .uncertain, .ignored: break
            }
        }
    }

    private func attach(count: Int, _ read: @escaping @MainActor () async throws -> [MailFile]) {
        attempt(MailText.s("attach_failed")) {
            let current = session.draft?.attachments ?? []
            guard MailRules.fileProblem(current: current, sizes: Array(repeating: 0, count: count)) == nil else {
                return problem = MailText.s("too_many_files", "\(MailLimits.attachments)")
            }
            let files = try await read()
            switch MailRules.fileProblem(current: current, sizes: files.map(\.bytes.count)) {
            case .tooMany: problem = MailText.s("too_many_files", "\(MailLimits.attachments)")
            case .tooLarge: problem = MailText.s("file_limit", MailLimits.attachmentBytes.formatted(.byteCount(style: .memory)))
            case .tooLargeTogether: problem = MailText.s("files_limit", MailLimits.attachmentsBytes.formatted(.byteCount(style: .memory)))
            case nil: for file in files { try await session.attach(file) }
            }
        }
    }

    // MARK: Parts

    @ToolbarContentBuilder private var bar: some ToolbarContent {
        ToolbarItemGroup(placement: .topBarTrailing) {
            Menu {
                Button { importing = true } label: { Label("Files", systemImage: "folder") }
                Button { picking = true } label: { Label("Photos", systemImage: "photo") }
            } label: { LucideIcon("paperclip", size: 18).frame(width: 44, height: 44) }
                .disabled(!attachable)
                .accessibilityLabel(MailText.s("attach"))
                .accessibilityIdentifier("mail-attach")
            Button(action: review) { LucideIcon("send", size: 18).frame(width: 44, height: 44) }
                .disabled(!attachable || session.unconfirmed || session.files != nil || !session.fields.hasRecipient)
                .accessibilityLabel(MailText.s("send"))
                .accessibilityIdentifier("mail-send")
        }
    }

    @ViewBuilder private var notes: some View {
        if session.draft?.state == "uncertain" {
            MailNote(text: MailText.s("uncertain"), attention: true, action: String(localized: "Try again"), identifier: "mail-reopen") {
                attempt(MailText.s("reopen_failed")) { try await session.reopen() }
            }
        } else if session.draft?.state == "sending", !sending {
            MailNote(text: MailText.s("being_sent"), attention: true, action: MailText.s("refresh"), identifier: "mail-refresh") {
                attempt(MailText.s("refresh_draft_failed")) {
                    try await session.refresh()
                    if session.done { say(MailText.s("may_have_sent")); close() }
                }
            }
        } else if session.unconfirmed {
            MailNote(text: MailText.s("unconfirmed"), attention: true, action: MailText.s("checked_sent"), identifier: "mail-checked") { session.acknowledge() }
        } else if session.files == .failed, session.busy == nil {
            MailNote(text: MailText.s("files_not_copied"), attention: true, action: String(localized: "Try again"), identifier: "mail-copy-files") {
                attempt(MailText.s("copy_files_failed")) { try await session.prepare() }
            }
        }
        if let note = session.note { MailNote(text: note, attention: true).padding(.top, 8) }
        if !session.leftOut.isEmpty { MailNote(text: MailText.s("left_out", session.leftOut.joined(separator: ", ")), attention: true).padding(.top, 8) }
        if let problem { MailNote(text: problem, attention: true, identifier: "mail-problem").padding(.top, 8) }
    }

    @ViewBuilder private var from: some View {
        let current = accounts.first { $0.id == session.fields.accountId }
        let choose = !locked && session.files == nil && !(session.isReply && current != nil) && (accounts.count > 1 || current == nil)
        Menu {
            ForEach(accounts) { account in
                Button { session.edit { $0.accountId = account.id } } label: { Text(verbatim: account.address) }
            }
        } label: {
            HStack(spacing: 8) {
                Text(verbatim: MailText.s("from")).font(.subheadline).foregroundStyle(Theme.muted)
                if let current {
                    MailAccountDot(color: current.color)
                    Text(verbatim: current.address).font(.body).foregroundStyle(Theme.heading).lineLimit(1)
                }
                Spacer(minLength: 0)
                if choose { LucideIcon("chevron-down", size: 14).foregroundStyle(Theme.muted) }
            }
            .frame(minHeight: 48)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .disabled(!choose)
        .accessibilityIdentifier("mail-from")
        divider
    }

    private var divider: some View { Theme.separator.frame(height: 1) }

    @ViewBuilder private func line(_ label: String, _ field: WritableKeyPath<MailFields, String>, _ identifier: String, _ keyboard: UIKeyboardType,
                                   limit: Int = 60_000) -> some View {
        HStack(spacing: 8) {
            Text(verbatim: label).font(.subheadline).foregroundStyle(Theme.muted).accessibilityHidden(true)
            TextField("", text: Binding(get: { session.fields[keyPath: field] }, set: { value in
                session.edit { $0[keyPath: field] = MailRules.cut(MailRules.oneLine(value), limit) }
            }))
                .font(.body)
                .foregroundStyle(Theme.heading)
                .keyboardType(keyboard)
                .textInputAutocapitalization(keyboard == .default ? .sentences : .never)
                .autocorrectionDisabled(keyboard != .default)
                .disabled(locked)
                .accessibilityLabel(label)
                .accessibilityIdentifier(identifier)
        }
        .frame(minHeight: 48)
        divider
    }

    private func attached(_ file: MailAttachment) -> some View {
        HStack(spacing: 8) {
            LucideIcon("paperclip", size: 16).foregroundStyle(Theme.muted)
            VStack(alignment: .leading, spacing: 0) {
                Text(verbatim: file.name).font(.subheadline).foregroundStyle(Theme.heading).lineLimit(1).truncationMode(.middle)
                Text(verbatim: file.bytes.formatted(.byteCount(style: .file))).font(Theme.Text.caption).foregroundStyle(Theme.muted)
            }
            Spacer(minLength: 8)
            Button { attempt(MailText.s("remove_file_failed")) { try await session.detach(file.id) } } label: {
                LucideIcon("x", size: 16).foregroundStyle(Theme.heading).frame(width: 44, height: 44)
            }
            .buttonStyle(.plain)
            .disabled(!attachable)
            .accessibilityLabel(MailText.s("remove_name", file.name))
        }
        .accessibilityIdentifier("mail-attached")
    }

    private var status: String {
        switch session.busy {
        case .sending: MailText.s("sending")
        case .saving: MailText.s("saving")
        case .attaching: MailText.s("uploading")
        case nil: session.draft?.editable == true && !session.dirty ? MailText.s("draft_saved") : ""
        }
    }

    private var footer: some View {
        HStack {
            Text(verbatim: status).font(Theme.Text.caption).foregroundStyle(Theme.muted)
                .accessibilityAddTraits(.updatesFrequently)
                .accessibilityIdentifier("mail-status")
            Spacer(minLength: 8)
            Button { if session.draft != nil || session.dirty { discarding = true } else { close() } } label: {
                Text(verbatim: MailText.s("discard")).font(.subheadline.weight(.medium)).foregroundStyle(Theme.danger)
                    .frame(minHeight: 44).contentShape(.rect)
            }
            .buttonStyle(.plain)
            .disabled(sending || session.draft?.state == "sending")
            .accessibilityIdentifier("mail-discard")
        }
    }
}

/// What the person picked, read into memory; nothing is copied to the app's own files.
enum MailPicked {
    static func read(_ urls: [URL]) async throws -> [MailFile] {
        try await Task.detached(priority: .userInitiated) {
            try urls.map { url in
                let scoped = url.startAccessingSecurityScopedResource()
                defer { if scoped { url.stopAccessingSecurityScopedResource() } }
                let known = try? url.resourceValues(forKeys: [.fileSizeKey, .contentTypeKey])
                if let size = known?.fileSize, size > MailLimits.attachmentBytes { throw MailFailure(code: "mail_too_large") }
                guard let bytes = try? Data(contentsOf: url) else { throw MailFailure(code: nil) }
                return MailFile(name: url.lastPathComponent, type: known?.contentType?.preferredMIMEType, bytes: bytes)
            }
        }.value
    }

    static func read(_ items: [PhotosPickerItem]) async throws -> [MailFile] {
        var files: [MailFile] = []
        for (index, item) in items.enumerated() {
            guard let bytes = try? await item.loadTransferable(type: Data.self) else { throw MailFailure(code: nil) }
            let type = item.supportedContentTypes.first { $0.preferredFilenameExtension != nil }
            files.append(MailFile(name: "\(index + 1).\(type?.preferredFilenameExtension ?? "jpg")", type: type?.preferredMIMEType, bytes: bytes))
        }
        return files
    }
}

/// The last question before a message leaves: who gets it, hidden copies too, as the server has it.
struct MailConfirmSend: View {
    let draft: MailDraft
    let from: MailAccount?
    let cancel: () -> Void
    let send: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text(verbatim: MailText.s("confirm_title")).font(.headline).foregroundStyle(Theme.heading).accessibilityAddTraits(.isHeader)
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    fact(MailText.s("from"), from?.address ?? "")
                    fact(MailText.s("to"), draft.to.map(\.full).joined(separator: "\n"))
                    fact(MailText.s("cc"), draft.cc.map(\.full).joined(separator: "\n"))
                    fact(MailText.s("bcc"), draft.bcc.map(\.full).joined(separator: "\n"))
                    fact(MailText.s("subject"), MailText.subject(draft.subject))
                    fact(MailText.s("attachments"), draft.attachments.map(\.name).joined(separator: "\n"))
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .scrollBounceBehavior(.basedOnSize)
            MexericaSheetButtons(cancel: "Cancel", confirm: "mail.send", onCancel: cancel, onConfirm: send)
        }
        .padding(20)
        .background(Theme.canvas)
        .presentationDetents([.medium, .large])
        .presentationBackground(Theme.canvas)
        .accessibilityIdentifier("mail-confirm-send")
    }

    @ViewBuilder private func fact(_ label: String, _ value: String) -> some View {
        if !value.isEmpty {
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: label).font(Theme.Text.caption).foregroundStyle(Theme.muted)
                Text(verbatim: value).font(.subheadline).foregroundStyle(Theme.heading)
            }
            .accessibilityElement(children: .combine)
        }
    }
}
