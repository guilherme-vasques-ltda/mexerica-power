import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

// MEP-1722: E-mail's rules, its draft session and its requests, apart from the views, with made-up mail.

/// A server that keeps one draft, with each call recorded.
@MainActor private final class FakeDrafts: MailDraftAPI {
    var calls: [String] = []
    var bodies: [MailDraftInput] = []
    var kept: MailDraft?
    var onSend: () throws -> MailSendResult = { MailSendResult(state: "sent") }
    var onForward: (() throws -> Void)?
    var onUpdate: (() throws -> Void)?
    var onDelete: (() throws -> Void)?
    var sends: Int { calls.filter { $0.hasPrefix("send") }.count }

    private func store(_ body: MailDraftInput, _ revision: Int) -> MailDraft {
        let next = MailDraft(id: "d1", accountId: body.accountId, to: body.to, cc: body.cc, bcc: body.bcc, subject: body.subject, text: body.text,
                             isReply: body.replyTo != nil, attachments: kept?.attachments ?? [], state: "draft", revision: revision, digest: "digest-\(revision)", updatedAt: "")
        kept = next
        return next
    }

    func drafts() async throws -> [MailDraft] { calls.append("drafts"); return kept.map { [$0] } ?? [] }
    func createDraft(_ body: MailDraftInput) async throws -> MailDraft { calls.append("create"); bodies.append(body); return store(body, 1) }
    func forward(_ body: MailDraftInput) async throws -> MailCreatedDraft {
        calls.append("forward")
        bodies.append(body)
        try onForward?()
        return MailCreatedDraft(draft: store(body, 1), leftOut: ["large.zip"])
    }
    func updateDraft(_ id: String, revision: Int, _ body: MailDraftInput) async throws -> MailDraft {
        calls.append("update \(revision)")
        try onUpdate?()
        return store(body, revision + 1)
    }
    func deleteDraft(_ id: String) async throws { calls.append("delete"); try onDelete?(); kept = nil }
    func attach(_ id: String, revision: Int, _ file: MailFile) async throws -> MailDraft {
        calls.append("attach \(revision)")
        kept!.attachments.append(MailAttachment(id: "f1", name: file.name, type: "", bytes: file.bytes.count))
        kept!.revision = revision + 1
        kept!.digest = "digest-\(revision + 1)"
        return kept!
    }
    func detach(_ id: String, attachmentId: String, revision: Int) async throws -> MailDraft { kept!.attachments = []; kept!.revision += 1; return kept! }
    func reopen(_ id: String, revision: Int) async throws -> MailDraft { kept!.state = "draft"; kept!.revision += 1; return kept! }
    func send(_ id: String, revision: Int, digest: String) async throws -> MailSendResult {
        calls.append("send \(revision) \(digest)")
        return try onSend()
    }
}

@main @MainActor
struct MexericaMailTests {
    static func expect(_ condition: Bool, _ what: String, line: UInt = #line) {
        guard condition else { fatalError("line \(line): \(what)") }
    }

    static func code(_ job: () async throws -> Void) async -> String? {
        do { try await job(); return "ok" } catch { return MailFailure(error).code }
    }

    static func confirmed(_ session: MailDraftSession) async throws -> MailDraft {
        guard case .ready(let draft) = try await session.review() else { fatalError("nothing to confirm") }
        return draft
    }

    static func main() async throws {
        recipients()
        replies()
        try everyone()
        try folderTree()
        forwards()
        lists()
        frame()
        try await drafts()
        try await forwarding()
        try await refusals()
        try await requests()
        await entry()
        if let origin = ProcessInfo.processInfo.environment["MAIL_LIVE_ORIGIN"] { try await live(URL(string: origin)!) }
        if CommandLine.arguments.count > 1 { try texts(CommandLine.arguments[1]) }
        print("Mexerica mail tests passed")
    }

    static func recipients() {
        let typed = MailRules.parseRecipients("ana@example.com; \"Souza, Bia\" <bia@example.com>,\nCaio <caio@example.com>, ")
        expect(!typed.invalid, "valid")
        expect(typed.people == [MailPerson(address: "ana@example.com"), MailPerson(name: "Souza, Bia", address: "bia@example.com"), MailPerson(name: "Caio", address: "caio@example.com")], "people")
        expect(MailRules.parseRecipients(MailRules.formatRecipients(typed.people)).people == typed.people, "written and read back")
        expect(MailRules.parseRecipients("ana@example.com, not an address").invalid, "invalid")
        let sneaky = MailRules.formatRecipients([MailPerson(name: "Bia\" <eve@example.com>,\n", address: "bia@example.com")])
        expect(MailRules.parseRecipients(sneaky).people.map(\.address) == ["bia@example.com"], "a name cannot smuggle a recipient")
        for value in ["a@example.com", "a.b+c@mail.example.com"] { expect(MailRules.isAddress(value), value) }
        for value in ["a", "a@b", ".a@example.com", "a..b@example.com", "a@example.com\n"] { expect(!MailRules.isAddress(value), value) }
        expect(MailRules.isHost("imap.example.com"), "host")
        for value in ["localhost", "127.0.0.1", "https://imap.example.com", "imap.example.com:993"] { expect(!MailRules.isHost(value), value) }
    }

    static func message(from: MailPerson = MailPerson(name: "Bia", address: "bia@example.com"), replyTo: [MailPerson] = [], subject: String = "Plan", text: String = "One\n\nTwo\n") -> MailMessage {
        MailMessage(id: "m1", accountId: "a1", from: [from], to: [MailPerson(address: "caio@example.com")], cc: [], replyTo: replyTo, subject: subject,
                    date: "", read: true, starred: false, text: text, html: nil, blockedImages: 0, truncated: false, attachments: [])
    }

    static func replies() {
        let reply = MailRules.reply(to: message(), intro: "Bia wrote:", own: "ana@example.com")
        expect(reply.to.map(\.address) == ["bia@example.com"] && reply.subject == "Re: Plan" && reply.replyTo == "m1", "reply")
        expect(reply.text == "\n\nBia wrote:\n> One\n>\n> Two", "quote")
        expect(MailRules.reply(to: message(subject: "RE: Plan"), intro: "", own: "").subject == "RE: Plan", "one Re:")
        expect(MailRules.reply(to: message(replyTo: [MailPerson(address: "list@example.com")]), intro: "", own: "").to.first?.address == "list@example.com", "reply-to")
        expect(MailRules.reply(to: message(from: MailPerson(address: "Ana@example.com")), intro: "", own: "ana@example.com").to.first?.address == "caio@example.com", "own message")
    }

    /// The cases of every app, in one file.
    static func everyone() throws {
        let file = URL(fileURLWithPath: "../desktop/shared/mexerica/mail-reply-all-cases.json")
        let cases = try JSONSerialization.jsonObject(with: Data(contentsOf: file)) as! [[String: Any]]
        expect(cases.count >= 8, "cases")
        for one in cases {
            let people = { (key: String) in (one[key] as! [String]).map { MailPerson(address: $0) } }
            let base = message()
            let mail = MailMessage(id: base.id, accountId: base.accountId, from: people("from"), to: people("to"), cc: people("cc"), replyTo: people("replyTo"), subject: "",
                                   date: "", read: true, starred: false, text: "", html: nil, blockedImages: 0, truncated: false, attachments: [])
            let answer = MailRules.everyone(mail, own: one["own"] as! [String])
            let wanted = one["expect"] as! [String: Any]
            expect(answer.to.map(\.address) == wanted["to"] as! [String] && answer.cc.map(\.address) == wanted["cc"] as! [String]
                && answer.hiddenCopy == wanted["hiddenCopy"] as! Bool, one["name"] as! String)
        }
    }

    /// Nested Gmail labels, by the cases of every app.
    static func folderTree() throws {
        let file = URL(fileURLWithPath: "../desktop/shared/mexerica/mail-folder-tree-cases.json")
        let cases = try JSONSerialization.jsonObject(with: Data(contentsOf: file)) as! [[String: Any]]
        expect(cases.count >= 5, "folder cases")
        func rows(_ nodes: [MailFolderNode], _ depth: Int) -> [[String]] {
            nodes.flatMap { [["\(depth)", $0.label, $0.folder?.path ?? "-"]] + rows($0.children, depth + 1) }
        }
        for one in cases {
            let folders = (one["folders"] as! [String]).map { MailFolder(path: $0, name: $0, role: "other", unread: 0) }
            let tree = MailRules.folderTree(folders, nested: one["nested"] as! Bool, locale: Locale(identifier: "en_US"))
            let wanted = (one["tree"] as! [[Any]]).map { ["\($0[0] as! Int)", $0[1] as! String, $0[2] as? String ?? "-"] }
            expect(rows(tree, 0) == wanted, one["name"] as! String)
        }
        let all = ["trash", "junk", "archive", "drafts", "sent", "inbox", "other"].map { MailFolder(path: $0, name: $0, role: $0, unread: 0) }
        expect(MailRules.ordered(all).filter(MailRules.inCompactList).map(\.role) == ["inbox", "sent", "junk"], "short list")
    }

    static func forwards() {
        let draft = MailRules.forward(message(text: "Hello\n"), heading: "Heading")
        expect((draft.to + draft.cc + draft.bcc).isEmpty && draft.subject == "Fwd: Plan" && draft.forward == "m1" && draft.replyTo == nil, "forward")
        expect(draft.text == "\n\nHeading\n\nHello", "forwarded text")
        expect(MailRules.forward(message(subject: "Enc: Plan"), heading: "").subject == "Enc: Plan", "one Fwd:")
        let day = MailRules.date("2026-12-22T12:00:00Z")!
        expect(MailRules.searchDay(21, today: day, zone: TimeZone(identifier: "UTC")!) == "2026/12/01", "day")
    }

    static func summary(_ account: String, _ id: String, _ date: String) -> MailSummary {
        MailSummary(id: id, accountId: account, from: [], to: [], subject: "", date: date, read: true, starred: false, answered: false, hasAttachments: false)
    }

    static func lists() {
        let loaded = ["a": [summary("a", "1", "2026-12-20T10:00:00.000Z"), summary("a", "2", "2026-12-18T10:00:00.000Z")],
                      "b": [summary("b", "1", "2026-12-19T10:00:00.000Z"), summary("b", "2", "2026-12-01T10:00:00.000Z")]]
        expect(MailRules.merge(loaded, cursors: ["a": "more"]).map { $0.accountId + $0.id } == ["a1", "b1", "a2"], "older messages wait")
        expect(MailRules.merge(loaded, cursors: [:]).count == 4, "all")
        let mega = 1024 * 1024
        expect(MailRules.fileProblem(current: [], sizes: [8 * mega]) == nil, "fits")
        expect(MailRules.fileProblem(current: [], sizes: [8 * mega + 1]) == .tooLarge, "one file")
        expect(MailRules.fileProblem(current: [MailAttachment(id: "f", name: "f", type: "", bytes: 8 * mega)], sizes: [8 * mega, 8 * mega]) == .tooLargeTogether, "together")
        expect(MailRules.fileProblem(current: [], sizes: Array(repeating: 1, count: 21)) == .tooMany, "count")
        let long = MailRules.fileName(String(repeating: "a", count: 300) + ".pdf")
        expect(long.utf16.count == 200 && long.hasSuffix(".pdf"), "name")
        expect(MailRules.cut(String(repeating: "🍊", count: 3), 5).count == 2, "no half character")
        let end = MailEndpoint(host: "mail.example.com", port: 993, security: "tls")
        let secret = MailConnect(address: "a@example.com", displayName: "", username: nil, password: "not-a-real-one", imap: end, smtp: end)
        expect(!"\(secret) \(String(reflecting: secret))".contains("not-a-real-one"), "the password is not in a log")
    }

    static func frame() {
        let closed = MailFrame.document("<link rel=\"preconnect\" href=\"https://t.example.com\"><p>Hi</p>", images: false)
        expect(closed.contains("default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"), "policy")
        expect(!closed.contains("https:"), "no address")
        expect(MailFrame.fits(String(repeating: "a", count: MailFrame.maxBytes)), "drawn up to the limit")
        expect(!MailFrame.fits(String(repeating: "a", count: MailFrame.maxBytes + 1)), "too heavy to draw")
        expect(MailFrame.document("", images: true).contains("img-src data: https:"), "images once asked")
        for images in [false, true] {
            let rules = try! JSONSerialization.jsonObject(with: Data(MailFrame.blockList(images: images).utf8)) as! [[String: [String: Any]]]
            expect(rules[0]["trigger"]!["url-filter"] as? String == ".*" && rules[0]["action"]!["type"] as? String == "block", "everything is blocked first")
            expect(rules.contains { $0["trigger"]!["url-filter"] as? String == "^https:" } == images, "images only when asked")
            expect(!rules.contains { ($0["trigger"]!["url-filter"] as! String).contains("|") }, "WebKit has no alternatives in a rule")
        }
        expect(MailFrame.link("https://example.com", tapped: false) == nil, "not tapped")
        expect(MailFrame.link("https://example.com", tapped: true) != nil, "tapped")
        for url in ["javascript:alert(1)", "file:///data", "app://x"] { expect(MailFrame.link(url, tapped: true) == nil, url) }
    }

    static func drafts() async throws {
        var fake = FakeDrafts()
        var session = MailDraftSession(api: fake, accountId: "a1")
        try await session.save()
        expect(fake.calls.isEmpty, "an empty composer writes nothing")

        session.edit { $0.to = "bia@example.com" }
        try await session.save()
        session.edit { $0.text = "typed after the last save" }
        var asked = try await confirmed(session)
        expect(asked.text == "typed after the last save" && fake.sends == 0, "asked first")
        expect(try await session.send(asked) == .sent(rejected: [], savedToSent: true), "sent")
        expect(fake.calls == ["create", "update 1", "send 2 digest-2"], "\(fake.calls)")
        expect(try await session.send(asked) == .ignored && session.done, "once")

        fake = FakeDrafts()
        session = MailDraftSession(api: fake, accountId: "a1")
        session.edit { $0.to = "bia@example.com" }
        asked = try await confirmed(session)
        session.edit { $0.bcc = "eve@example.com" }
        expect(await code { _ = try await session.send(asked) } == "mail_draft_changed", "changed after the question")
        try await session.save()
        expect(await code { _ = try await session.send(asked) } == "mail_draft_changed" && fake.sends == 0, "saved after the question")

        fake = FakeDrafts()
        session = MailDraftSession(api: fake, accountId: "a1")
        expect(try await session.review() == .empty, "empty")
        session.edit { $0.to = "bia@example.com, not an address" }
        expect(try await session.review() == .invalid, "invalid")
        session.edit { $0.to = (1...101).map { "p\($0)@example.com" }.joined(separator: ",") }
        expect(try await session.review() == .tooMany && fake.calls.isEmpty, "too many")

        fake = FakeDrafts()
        session = MailDraftSession(api: fake, accountId: "a1")
        session.edit { $0.to = "bia@example.com" }
        asked = try await confirmed(session)
        let (one, two) = (Task { try await session.send(asked) }, Task { try await session.send(asked) })
        _ = try await (one.value, two.value)
        expect(fake.sends == 1, "two taps send once")

        fake = FakeDrafts()
        session = MailDraftSession(api: fake, accountId: "a1", prefill: MailDraftInput(accountId: "a1", to: [MailPerson(address: "bia@example.com")], subject: "Re: hi", replyTo: "m1"))
        try await session.save()
        expect(session.isReply && fake.calls.isEmpty, "an untouched reply is not saved")
        try await session.attach(MailFile(name: "plan.txt", type: "text/plain", bytes: Data("abc".utf8)))
        expect(fake.bodies.first?.replyTo == "m1" && fake.calls == ["create", "attach 1"], "a file needs a draft")
        asked = try await confirmed(session)
        expect(asked.attachments.map(\.name) == ["plan.txt"] && asked.revision == 2, "the file is part of what is confirmed")
        try await session.discard()
        session.edit { $0.text = "late" }
        try await session.save()
        expect(fake.calls == ["create", "attach 1", "delete"], "discarded stays discarded")
    }

    static func forwarding() async throws {
        let start = { (fake: FakeDrafts) in
            let session = MailDraftSession(api: fake, accountId: "a1", prefill: MailDraftInput(accountId: "a1", subject: "Fwd: One", text: "One", forward: "m1"))
            session.edit { $0.to = "bia@example.com" }
            return session
        }
        var fake = FakeDrafts()
        var session = start(fake)
        expect(session.files == .waiting, "files on their way")
        expect(try await session.review() == .ignored, "not before the files")
        try await session.prepare()
        try await session.prepare()
        expect(fake.calls == ["forward"] && fake.bodies[0].forward == "m1", "copied once")
        expect(session.files == nil && session.leftOut == ["large.zip"], "what stayed out")
        session.edit { $0.text = "Two" }
        var asked = try await confirmed(session)
        expect(try await session.send(asked) == .sent(rejected: [], savedToSent: true), "forwarded")
        expect(fake.calls == ["forward", "update 1", "send 2 digest-2"], "\(fake.calls)")

        fake = FakeDrafts()
        session = start(fake)
        fake.onForward = { throw MailFailure(code: "mail_unreachable", status: 502) }
        expect(await code { try await session.prepare() } == "mail_unreachable" && session.files == .failed, "not copied")
        expect(try await session.review() == .ignored && fake.sends == 0, "held without the files")
        fake.onForward = nil
        try await session.prepare()
        asked = try await confirmed(session)
        _ = try await session.send(asked)
        expect(fake.sends == 1, "sent after another try")
    }

    static func refusals() async throws {
        var fake = FakeDrafts()
        var session = MailDraftSession(api: fake, accountId: "a1")
        session.edit { $0.subject = "First" }
        try await session.save()
        fake.onUpdate = { [fake] in
            fake.kept!.subject = "From Desktop"
            fake.kept!.revision = 4
            throw MailFailure(code: "mail_draft_changed", status: 409)
        }
        session.edit { $0.subject = "Second" }
        expect(await code { try await session.save() } == "mail_draft_changed" && session.fields.subject == "From Desktop" && !session.dirty, "the newer version is shown")

        for refusal in ["mail_access_send", "mail_sign_in_again", "mail_gmail_reconnect", "mail_gmail_off",
                        "mail_access_organize", "mail_outlook_unreachable", "mail_outlook_off"] {
            fake = FakeDrafts()
            session = MailDraftSession(api: fake, accountId: "a1")
            session.edit { $0.to = "bia@example.com" }
            let ready = try await confirmed(session)
            fake.onSend = { throw MailFailure(code: refusal, status: 403) }
            expect(await code { _ = try await session.send(ready) } == refusal && !session.unconfirmed && session.draft?.editable == true, "\(refusal) was not sent")
            fake.onSend = { MailSendResult(state: "sent") }
            let again = try await confirmed(session)
            expect(try await session.send(again) == .sent(rejected: [], savedToSent: true), "\(refusal) can be sent later")
        }

        fake = FakeDrafts()
        session = MailDraftSession(api: fake, accountId: "a1")
        session.edit { $0.to = "bia@example.com" }
        var asked = try await confirmed(session)
        fake.onSend = { throw MailFailure(code: nil) }
        expect(try await session.send(asked) == .unknown && session.unconfirmed, "no answer")
        expect(try await session.review() == .ignored, "held")
        expect(try await session.send(asked) == .ignored && fake.sends == 1, "never again on its own")
        session.acknowledge()
        asked = try await confirmed(session)

        fake.onSend = { MailSendResult(state: "uncertain", draft: { var next = asked; next.state = "uncertain"; return next }()) }
        expect(try await session.send(asked) == .uncertain, "uncertain")
        session.edit { $0.subject = "ignored" }
        expect(session.fields.subject.isEmpty && session.draft?.editable == false, "locked")
        try await session.reopen()
        expect(session.draft?.editable == true, "reopened")

        fake.onDelete = { [fake] in
            fake.kept!.state = "sending"
            throw MailFailure(code: "mail_draft_changed", status: 409)
        }
        expect(await code { try await session.discard() } == "mail_draft_changed" && session.draft?.state == "sending" && !session.done, "a delete too late")
    }

    static func requests() async throws {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [Stub.self]
        let api = MailAPI(origin: URL(string: "https://mail.example.com/base/")!, token: "synthetic", teamId: "t1", session: URLSession(configuration: configuration))
        Stub.answer = { _ in (404, #"{"error":{"code":"not_found","message":"Synthetic"}}"#) }
        expect(try await api.state() == nil, "a server without E-mail is not an error")
        Stub.answer = { _ in (200, #"{"mail":{"version":1,"providers":["imap"],"features":["later"]},"active":true}"#) }
        let state = try await api.state()
        expect(state?.active == true && state?.offers("later") == true && state?.offers("forward") == false, "only what the server names")
        Stub.answer = { _ in (200, #"{"mail":{"version":1,"providers":["imap"]},"active":true}"#) }
        expect(try await api.state()?.offers("forward") == false, "an older server names nothing")
        Stub.answer = { _ in (409, #"{"error":{"code":"mail_inactive","message":"Synthetic refusal"}}"#) }
        expect(await code { _ = try await api.accounts() } == "mail_inactive", "only the code")
        let before = Stub.urls.count
        for id in ["../../teams", "a/b", "a\\b", ".", "..", ""] {
            expect(await code { _ = try await api.message(MailKey(accountId: "a1", id: id), images: false) } == "mail_not_found", id)
        }
        expect(Stub.urls.count == before, "an id never leaves its place in the address")
        _ = await code { _ = try await api.message(MailKey(accountId: "a1", id: "x?y=1"), images: true) }
        expect(Stub.urls.last == "https://mail.example.com/base/mexerica-mail/v1/t1/accounts/a1/messages/x%3Fy%3D1?images=1", Stub.urls.last ?? "")
        Stub.answer = { _ in (200, "{}") }
        let sent = Stub.urls.count
        try await api.act("a1", (0...200).map { "m\($0)" }, .archive)
        expect(Stub.urls.count - sent == 2, "in the sizes the server takes")

        let box = MailboxState(api: api)
        Stub.answer = { url in
            if url.hasSuffix("/accounts") { return (200, #"{"accounts":[{"id":"a1","provider":"imap","address":"a@example.com","displayName":"","color":"orange","status":"connected"},{"id":"a2","provider":"other","address":"b@example.com","displayName":"","color":"new","status":"connected"}]}"#) }
            if url.hasSuffix("/folders") { return (200, #"{"folders":[{"path":"INBOX","name":"INBOX","role":"inbox","unread":0}]}"#) }
            if url.contains("/a2/") { return (502, #"{"error":{"code":"mail_unreachable"}}"#) }
            return (200, #"{"messages":[{"id":"m1","accountId":"a1","from":[],"to":[],"subject":"S","date":"2026-12-22T13:05:00.000Z","read":false,"starred":false,"answered":false,"hasAttachments":false}],"nextCursor":null}"#)
        }
        await box.loadAccounts()
        expect(box.place == .all, "two accounts are read together")
        await box.reload()
        expect(box.messages?.count == 1 && box.unread.map(\.id) == ["a2"] && box.failure == nil, "one account down does not hide the other")
        let turn = box.asked
        box.show(box.place)
        expect(box.messages == nil && box.asked == turn + 1, "the same place reads again")
        await box.reload()
        try await box.act([MailKey(accountId: "a1", id: "m1")], .read)
        expect(box.messages?.first?.read == true, "read")
        try await box.act([MailKey(accountId: "a1", id: "m1")], .trash)
        expect(box.messages?.isEmpty == true, "moved away")
    }

    /// A server that failed to answer is not a server without E-mail.
    static func entry() async {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [Stub.self]
        let api = MailAPI(origin: URL(string: "https://mail.example.com/")!, token: "synthetic", teamId: "t1", session: URLSession(configuration: configuration))
        func answer(_ status: Int, _ body: String) { Stub.answer = { _ in (status, body) } }

        let store = MailStore(api: api)
        expect(!store.offered, "nothing known yet")
        answer(500, #"{"error":{"code":"internal_error"}}"#)
        await store.refresh()
        expect(store.offered && store.failed && store.state == nil, "a failure keeps the way in")
        expect(!store.answered && !store.checking, "a failure is not an answer")
        answer(200, #"{"mail":{"version":1,"providers":["imap"]},"active":false}"#)
        await store.refresh()
        expect(store.offered && !store.failed && store.state?.active == false, "tried again, turned off")
        answer(500, #"{"error":{"code":"internal_error"}}"#)
        await store.refresh()
        expect(!store.failed && store.state?.active == false, "a later failure keeps what was known")

        let without = MailStore(api: api)
        answer(404, #"{"error":{"code":"not_found"}}"#)
        await without.refresh()
        answer(500, #"{"error":{"code":"internal_error"}}"#)
        await without.refresh()
        expect(!without.offered, "a server without E-mail stays without a way in")

        let retried = MailStore(api: api)
        await retried.refresh()
        answer(404, #"{"error":{"code":"not_found"}}"#)
        await retried.refresh()
        expect(retried.answered && !retried.failed && retried.state == nil, "tried again, the server has no E-mail")
    }

    /// Every text the screens name is in the catalog, in every language.
    static func texts(_ path: String) throws {
        let catalog = try JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: path))) as! [String: Any]
        let strings = catalog["strings"] as! [String: [String: Any]]
        let folder = "nuphos-ios/Mexerica/Mail"
        let name = try NSRegularExpression(pattern: #"MailText\.(?:s|error)\(\s*"([a-z_]+)""#)
        var used = Set(MailText.errors.values).union([MailText.otherError])
        for file in try FileManager.default.contentsOfDirectory(atPath: folder) where file.hasSuffix(".swift") {
            let source = try String(contentsOfFile: "\(folder)/\(file)", encoding: .utf8)
            for match in name.matches(in: source, range: NSRange(source.startIndex..., in: source)) { used.insert(String(source[Range(match.range(at: 1), in: source)!])) }
        }
        expect(used.count > 80, "\(used.count) texts")
        for slug in used {
            let languages = strings["mail.\(slug)"]?["localizations"] as? [String: Any]
            expect(languages?.count == 21, "mail.\(slug) in \(languages?.count ?? 0) languages")
        }
    }

    /// Against a local server with made-up mail; only when `MAIL_LIVE_ORIGIN` names one.
    static func live(_ origin: URL) async throws {
        let id = { String((0..<24).map { _ in "0123456789abcdef".randomElement()! }) }
        let (team, user) = (id(), id())
        func control(_ body: String) async throws -> String {
            var request = URLRequest(url: origin.appendingPathComponent("_test"))
            request.httpMethod = "POST"
            request.setValue("application/json", forHTTPHeaderField: "content-type")
            request.httpBody = Data(body.utf8)
            return String(decoding: try await MexericaNoRedirect.data(for: request).0, as: UTF8.self)
        }
        _ = try await control(#"{"reset":true,"enabled":true,"accounts":2,"seed":{"teamId":"\#(team)","userId":"\#(user)"}}"#)
        let api = MailAPI(origin: origin, token: user, teamId: team)
        let accounts = try await api.accounts()
        let account = accounts[0].id
        expect(accounts.count == 2, "accounts")
        expect(try await api.folders(account).contains { $0.role == "trash" }, "folders")
        let first = try await api.messages(account, folder: "INBOX", query: "", cursor: nil)
        let second = try await api.messages(account, folder: "INBOX", query: "", cursor: first.nextCursor)
        expect(first.messages.count == 50 && second.messages.count == 8, "pages")
        let found = try await api.messages(account, folder: "INBOX", query: "cozinha", cursor: nil).messages[0]
        let plain = try await api.message(found.key, images: false)
        expect(plain.blockedImages > 0 && !plain.html!.contains("images.example.com"), "images wait")
        expect(try await api.message(found.key, images: true).html!.contains("https://images.example.com"), "images asked")
        expect(try await !api.download(found.key, attachmentId: plain.attachments[0].id).isEmpty, "download")

        let desktop = MailDraftSession(api: api, accountId: account)
        desktop.edit { $0.to = "bia@example.com"; $0.subject = "From Desktop"; $0.text = "one" }
        try await desktop.save()
        let phone = MailDraftSession(api: api, accountId: account, saved: try await api.drafts()[0])
        phone.edit { $0.text = "one and two" }
        try await phone.save()
        expect(try await api.drafts()[0].text == "one and two", "continued on the phone")
        desktop.edit { $0.text = "old" }
        expect(await code { try await desktop.save() } == "mail_draft_changed" && desktop.fields.text == "one and two", "and back, nothing lost")
        try await phone.discard()

        let reply = MailDraftSession(api: api, accountId: account, prefill: MailRules.reply(to: plain, intro: "Bia wrote:", own: "ana@example.com"))
        reply.edit { $0.cc = "caio@example.com"; $0.bcc = "dani@example.com" }
        try await reply.attach(MailFile(name: "plan é.txt", type: "text/plain", bytes: Data("the plan".utf8)))
        let asked = try await confirmed(reply)
        expect(asked.attachments.map(\.name) == ["plan é.txt"], "file name")
        expect(try await reply.send(asked) == .sent(rejected: [], savedToSent: true), "sent")
        if try await api.state()?.offers("forward") == true {
            let forward = MailDraftSession(api: api, accountId: account, prefill: MailRules.forward(plain, heading: "Heading"))
            try await forward.prepare()
            expect(forward.draft?.attachments.map(\.name) == plain.attachments.map(\.name) && forward.leftOut.isEmpty, "the files came along")
            forward.edit { $0.to = "caio@example.com" }
            let asked = try await confirmed(forward)
            expect(try await forward.send(asked) == .sent(rejected: [], savedToSent: true), "forwarded")
            expect(await code { _ = try await api.messages(account, folder: "INBOX", query: "has:attachment", cursor: nil) } == "mail_search_unsupported", "a search it cannot do")
            expect(try await !api.messages(account, folder: "INBOX", query: "newer_than:5y", cursor: nil).messages.isEmpty, "a filter")
            print("Live forward and search passed")
        }
        try await api.act(account, [found.id], .archive)
        expect(try await api.messages(account, folder: "Archive", query: "", cursor: nil).messages.count == 1, "archived")
        try await api.act(account, [second.messages[0].id], .trash)
        expect(try await api.messages(account, folder: "Trash", query: "", cursor: nil).messages.count == 1, "in the trash")
        _ = try await control(#"{"enabled":false}"#)
        expect(try await api.state() == nil, "hidden without the feature")
        _ = try await control(#"{"enabled":true}"#)
        print("Live mail acceptance passed")
    }
}

/// Answers requests without a network.
nonisolated private final class Stub: URLProtocol, @unchecked Sendable {
    nonisolated(unsafe) static var answer: (String) -> (Int, String) = { _ in (200, "{}") }
    nonisolated(unsafe) static var urls: [String] = []
    private static let lock = NSLock()

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        let url = request.url!.absoluteString
        let (status, body) = Self.lock.withLock { Self.urls.append(url); return Self.answer(url) }
        client?.urlProtocol(self, didReceive: HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: nil, headerFields: nil)!, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(body.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
    override func stopLoading() {}
}
