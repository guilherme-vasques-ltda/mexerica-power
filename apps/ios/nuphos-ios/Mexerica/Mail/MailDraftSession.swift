import Foundation
import Observation

nonisolated struct MailFields: Equatable, Sendable {
    var accountId: String
    var to = ""
    var cc = ""
    var bcc = ""
    var subject = ""
    var text = ""

    var hasRecipient: Bool { [to, cc, bcc].contains { !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty } }
    var hasContent: Bool { hasRecipient || [subject, text].contains { !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty } }
}

/// What the person is asked to confirm, or why there is nothing to confirm yet.
nonisolated enum MailReview: Equatable, Sendable { case ready(MailDraft), invalid, empty, tooMany, ignored }

nonisolated enum MailOutcome: Equatable, Sendable {
    case sent(rejected: [String], savedToSent: Bool)
    /// The server could not tell whether it went out; the draft says so.
    case uncertain
    /// No answer came back.
    case unknown
    case ignored
}

/// One draft being written, as Desktop's `draft-session.ts`: every request about it runs in order, and it is only
/// ever sent with the revision and digest of the exact version the person was shown and confirmed.
@MainActor @Observable
final class MailDraftSession {
    enum Busy: Equatable { case saving, attaching, sending }
    /// A forwarded message whose files are not in the draft yet: it cannot be sent.
    enum Files: Equatable { case waiting, failed }

    private(set) var fields: MailFields
    private(set) var draft: MailDraft?
    /// The last send got no clear answer: it waits until the person says they checked.
    private(set) var unconfirmed = false
    /// Sent or discarded, or gone from the server: nothing is written again.
    private(set) var done = false
    /// Files of the forwarded message that did not fit in the draft.
    private(set) var leftOut: [String] = []
    private var copyFailed = false
    private var operation: Busy?
    private var sending = false
    private var savedPayload: MailDraftInput

    @ObservationIgnored private let api: any MailDraftAPI
    @ObservationIgnored private let replyTo: String?
    @ObservationIgnored private let forward: String?
    /// What the person should know before sending.
    @ObservationIgnored let note: String?
    @ObservationIgnored private var tail: Task<Void, Never>?

    var busy: Busy? { sending ? .sending : operation }
    var dirty: Bool { payload(fields) != savedPayload }
    var isReply: Bool { draft?.isReply ?? (replyTo != nil) }
    var isForward: Bool { forward != nil }
    var files: Files? { forward == nil || draft != nil || done ? nil : copyFailed ? .failed : .waiting }

    init(api: any MailDraftAPI, accountId: String, saved: MailDraft? = nil, prefill: MailDraftInput? = nil, note: String? = nil) {
        let fields = saved.map(Self.fields) ?? prefill.map {
            MailFields(accountId: $0.accountId, to: MailRules.formatRecipients($0.to), cc: MailRules.formatRecipients($0.cc),
                       bcc: MailRules.formatRecipients($0.bcc), subject: $0.subject, text: $0.text)
        } ?? MailFields(accountId: accountId)
        self.api = api
        self.replyTo = prefill?.replyTo
        self.forward = prefill?.forward
        self.note = note
        self.fields = fields
        self.draft = saved
        self.savedPayload = Self.payload(fields, replyTo: prefill?.replyTo)
    }

    private static func fields(of draft: MailDraft) -> MailFields {
        MailFields(accountId: draft.accountId, to: MailRules.formatRecipients(draft.to), cc: MailRules.formatRecipients(draft.cc),
                   bcc: MailRules.formatRecipients(draft.bcc), subject: draft.subject, text: draft.text)
    }

    private static func payload(_ fields: MailFields, replyTo: String?) -> MailDraftInput {
        MailDraftInput(accountId: fields.accountId, to: MailRules.parseRecipients(fields.to).people, cc: MailRules.parseRecipients(fields.cc).people,
                       bcc: MailRules.parseRecipients(fields.bcc).people, subject: fields.subject, text: fields.text, replyTo: replyTo)
    }

    private func payload(_ fields: MailFields) -> MailDraftInput { Self.payload(fields, replyTo: replyTo) }

    /// Runs `job` after everything asked before it. Closing the page never cuts it in half.
    private func inOrder<T: Sendable>(_ job: @escaping @MainActor () async throws -> T) async throws -> T {
        let before = tail
        let mine = Task { @MainActor in
            await before?.value
            return try await job()
        }
        tail = Task { _ = try? await mine.value }
        return try await mine.value
    }

    private func adopt(_ next: MailDraft) {
        draft = next
        fields = Self.fields(of: next)
        savedPayload = payload(fields)
    }

    /// Takes the server's version; a draft that is no longer there was sent or removed elsewhere.
    private func reload() async throws {
        let id = draft?.id
        if let found = try await api.drafts().first(where: { $0.id == id }) { adopt(found) } else {
            draft = nil
            done = true
        }
    }

    private func during<T>(_ kind: Busy, _ job: () async throws -> T) async throws -> T {
        operation = kind
        defer { operation = nil }
        do { return try await job() } catch let failure as MailFailure {
            if failure.code == Self.changed { try? await reload() }
            throw failure
        }
    }

    private func create(_ body: MailDraftInput) async throws -> MailDraft {
        guard let forward else { return try await api.createDraft(body) }
        copyFailed = false
        do {
            var body = body
            body.forward = forward
            let created = try await api.forward(body)
            leftOut = created.leftOut ?? []
            return created.draft
        } catch {
            copyFailed = true
            throw error
        }
    }

    /// Writes what is on screen; `required` creates the draft even when nothing was typed yet.
    @discardableResult
    private func write(required: Bool) async throws -> MailDraft? {
        let current = draft
        if done || current?.editable == false { return current }
        let body = payload(fields)
        if let current, body == savedPayload { return current }
        if current == nil, !required, body == savedPayload || !fields.hasContent { return nil }
        return try await during(.saving) {
            let next = if let current { try await api.updateDraft(current.id, revision: current.revision, body) } else { try await create(body) }
            draft = next
            savedPayload = body
            return next
        }
    }

    private func writable() async throws -> MailDraft? {
        guard let written = try await write(required: true), !done, written.editable else { return nil }
        return written
    }

    func edit(_ change: (inout MailFields) -> Void) {
        guard !done, !sending, draft?.editable != false else { return }
        change(&fields)
    }

    /// Asks for the files of a forwarded message as soon as it opens, so the person sees them.
    func prepare() async throws {
        try await inOrder { [self] in
            if forward != nil { try await write(required: true) }
        }
    }

    func save() async throws {
        try await inOrder { [self] in
            if !done, !sending { try await write(required: false) }
        }
    }

    func attach(_ file: MailFile) async throws {
        try await inOrder { [self] in
            guard let current = try await writable() else { return }
            draft = try await during(.attaching) { try await api.attach(current.id, revision: current.revision, file) }
        }
    }

    func detach(_ attachmentId: String) async throws {
        try await inOrder { [self] in
            guard let current = try await writable() else { return }
            draft = try await during(.attaching) { try await api.detach(current.id, attachmentId: attachmentId, revision: current.revision) }
        }
    }

    /// Saves what is on screen and gives back the version the person is asked to confirm.
    func review() async throws -> MailReview {
        try await inOrder { [self] in
            if sending || done || unconfirmed || files != nil || draft?.editable == false { return .ignored }
            let typed = [fields.to, fields.cc, fields.bcc].map(MailRules.parseRecipients)
            let count = typed.reduce(0) { $0 + $1.people.count }
            if typed.contains(where: \.invalid) { return .invalid }
            if count == 0 { return .empty }
            if count > MailLimits.recipients { return .tooMany }
            return try await writable().map(MailReview.ready) ?? .ignored
        }
    }

    /// Sends `confirmed` and nothing else: any change since the person saw it stops the send.
    func send(_ confirmed: MailDraft) async throws -> MailOutcome {
        guard !sending, !done, !unconfirmed, draft?.editable == true else { return .ignored }
        sending = true
        defer { sending = false }
        return try await inOrder { [self] in
            guard !done, let current = draft, current.id == confirmed.id, current.revision == confirmed.revision,
                  current.digest == confirmed.digest, payload(fields) == savedPayload else { throw MailFailure(code: Self.changed) }
            return try await deliver(confirmed)
        }
    }

    private func deliver(_ confirmed: MailDraft) async throws -> MailOutcome {
        do {
            let result = try await api.send(confirmed.id, revision: confirmed.revision, digest: confirmed.digest)
            if result.state == "sent" {
                done = true
                return .sent(rejected: result.rejected ?? [], savedToSent: result.savedToSent ?? true)
            }
            guard result.state == "uncertain", let next = result.draft else { throw MailFailure(code: nil) }
            draft = next
            return .uncertain
        } catch let failure as MailFailure where failure.code.map(Self.notSent.contains) == true {
            try? await reload()
            throw failure
        } catch {
            unconfirmed = true
            try? await reload()
            return .unknown
        }
    }

    /// The person says they looked in the Sent folder.
    func acknowledge() { unconfirmed = false }

    func refresh() async throws { try await inOrder { [self] in try await reload() } }

    /// From "it may have gone out" back to a draft, so the person can decide again.
    func reopen() async throws {
        try await inOrder { [self] in
            guard let current = draft else { return }
            do {
                adopt(try await api.reopen(current.id, revision: current.revision))
                unconfirmed = false
            } catch let failure as MailFailure {
                if failure.code == Self.changed { try? await reload() }
                throw failure
            }
        }
    }

    func discard() async throws {
        if sending || draft?.state == "sending" { return }
        done = true
        do {
            try await inOrder { [self] in if let draft { try await api.deleteDraft(draft.id) } }
        } catch let failure as MailFailure {
            done = false
            if failure.code == Self.changed { try? await reload() }
            throw failure
        }
    }

    nonisolated static let changed = "mail_draft_changed"

    /// The refusals that say for certain the message did not leave.
    nonisolated static let notSent: Set<String> = [
        "mail_sign_in_failed", "mail_unreachable", "mail_gmail_unreachable", "mail_gmail_reconnect", "mail_gmail_off",
        "mail_sign_in_again", "mail_access_send", "mail_access_organize", "mail_outlook_unreachable", "mail_outlook_off",
        "mail_host_not_allowed",
        "mail_account_limit", "mail_inactive", "mail_not_found", changed, "mail_send_refused", "mail_too_large", "mail_busy",
    ]
}
