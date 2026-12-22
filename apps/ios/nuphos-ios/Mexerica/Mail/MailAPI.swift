import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// What a draft being written asks of the server. A protocol so its rules are tested without one.
@MainActor
protocol MailDraftAPI {
    func drafts() async throws -> [MailDraft]
    func createDraft(_ body: MailDraftInput) async throws -> MailDraft
    func forward(_ body: MailDraftInput) async throws -> MailCreatedDraft
    func updateDraft(_ id: String, revision: Int, _ body: MailDraftInput) async throws -> MailDraft
    func deleteDraft(_ id: String) async throws
    func attach(_ id: String, revision: Int, _ file: MailFile) async throws -> MailDraft
    func detach(_ id: String, attachmentId: String, revision: Int) async throws -> MailDraft
    func reopen(_ id: String, revision: Int) async throws -> MailDraft
    func send(_ id: String, revision: Int, digest: String) async throws -> MailSendResult
}

/// The person's E-mail on `/mexerica-mail/v1/:teamId` (MEP-1722). The server talks to the mail providers;
/// the session is ephemeral, so no answer is kept on the device, and a redirect is never followed.
@MainActor
struct MailAPI: MailDraftAPI {
    let origin: URL
    let token: String
    let teamId: String
    var headers: [String: String] = [:]
    var session: URLSession = MexericaNoRedirect.session

    private struct Accounts: Decodable { let accounts: [MailAccount] }
    private struct Account: Decodable { let account: MailAccount }
    private struct Choices: Decodable { let addresses: [String] }
    private struct Folders: Decodable { let folders: [MailFolder] }
    private struct Message: Decodable { let message: MailMessage }
    private struct Drafts: Decodable { let drafts: [MailDraft] }
    private struct Draft: Decodable { let draft: MailDraft }
    private struct Refusal: Decodable {
        struct Reason: Decodable { let code: String? }
        let error: Reason?
        let code: String?
    }
    private struct Gmail: Encodable { let address: String, displayName: String }
    private struct Password: Encodable { let password: String }
    private struct Act: Encodable { let messageIds: [String], action: String }
    private struct Revision: Encodable { let revision: Int }
    private struct Send: Encodable { let revision: Int, digest: String }

    /// Nil when the server has no E-mail: the area is not shown there.
    func state() async throws -> MailState? {
        do {
            let state: MailState = try await call("GET", ["state"])
            return state.mail.version >= 1 ? state : nil
        } catch let failure as MailFailure where failure.status == 404 { return nil }
    }

    func activate() async throws -> MailState { try await call("POST", ["activate"]) }
    func deactivate() async throws -> MailState { try await call("POST", ["deactivate"]) }

    func accounts() async throws -> [MailAccount] { (try await call("GET", ["accounts"]) as Accounts).accounts }
    func connect(_ body: MailConnect) async throws -> MailAccount { (try await call("POST", ["accounts"], json(body), timeout: 60) as Account).account }
    func gmailChoices() async throws -> [String] { (try await call("GET", ["accounts", "gmail"]) as Choices).addresses }
    func connectGmail(address: String, displayName: String) async throws -> MailAccount {
        (try await call("POST", ["accounts", "gmail"], json(Gmail(address: address, displayName: displayName)), timeout: 60) as Account).account
    }
    func changePassword(_ accountId: String, _ password: String) async throws -> MailAccount {
        (try await call("PATCH", ["accounts", accountId], json(Password(password: password)), timeout: 60) as Account).account
    }
    func removeAccount(_ accountId: String) async throws { _ = try await raw("DELETE", ["accounts", accountId]) }

    func folders(_ accountId: String) async throws -> [MailFolder] {
        (try await call("GET", ["accounts", accountId, "folders"]) as Folders).folders
    }

    func messages(_ accountId: String, folder: String, query: String, cursor: String?) async throws -> MailPage {
        var items = [("folder", folder)]
        let q = query.trimmingCharacters(in: .whitespacesAndNewlines)
        if !q.isEmpty { items.append(("q", MailRules.cut(q, 300))) }
        if let cursor { items.append(("cursor", cursor)) }
        return try await call("GET", ["accounts", accountId, "messages"], query: items)
    }

    /// `images` only after the person asked for them in this message.
    func message(_ key: MailKey, images: Bool) async throws -> MailMessage {
        (try await call("GET", ["accounts", key.accountId, "messages", key.id], query: images ? [("images", "1")] : []) as Message).message
    }

    func act(_ accountId: String, _ ids: [String], _ action: MailAction) async throws {
        for start in stride(from: 0, to: ids.count, by: MailLimits.bulk) {
            let part = Array(ids[start..<min(start + MailLimits.bulk, ids.count)])
            _ = try await raw("POST", ["accounts", accountId, "actions"], json(Act(messageIds: part, action: action.rawValue)))
        }
    }

    func download(_ key: MailKey, attachmentId: String) async throws -> Data {
        try await raw("GET", ["accounts", key.accountId, "messages", key.id, "attachments", attachmentId], timeout: 120)
    }

    func drafts() async throws -> [MailDraft] { (try await call("GET", ["drafts"]) as Drafts).drafts }
    func createDraft(_ body: MailDraftInput) async throws -> MailDraft { try await draft("POST", ["drafts"], json(body)) }
    /// The server reads every file of the message before it answers.
    func forward(_ body: MailDraftInput) async throws -> MailCreatedDraft { try await call("POST", ["drafts"], json(body), timeout: 120) }
    func updateDraft(_ id: String, revision: Int, _ body: MailDraftInput) async throws -> MailDraft {
        var body = body
        body.revision = revision
        return try await draft("PUT", ["drafts", id], json(body))
    }
    func deleteDraft(_ id: String) async throws { _ = try await raw("DELETE", ["drafts", id]) }
    func attach(_ id: String, revision: Int, _ file: MailFile) async throws -> MailDraft {
        try await draft("POST", ["drafts", id, "attachments"], (file.bytes, file.type ?? "application/octet-stream"),
                        query: [("name", MailRules.fileName(file.name)), ("revision", String(revision))], timeout: 120)
    }
    func detach(_ id: String, attachmentId: String, revision: Int) async throws -> MailDraft {
        try await draft("DELETE", ["drafts", id, "attachments", attachmentId], query: [("revision", String(revision))])
    }
    func reopen(_ id: String, revision: Int) async throws -> MailDraft { try await draft("POST", ["drafts", id, "reopen"], json(Revision(revision: revision))) }
    func send(_ id: String, revision: Int, digest: String) async throws -> MailSendResult {
        try await call("POST", ["drafts", id, "send"], json(Send(revision: revision, digest: digest)), timeout: 120)
    }

    private typealias Body = (data: Data, type: String)

    private func json<B: Encodable>(_ body: B) throws -> Body { (try JSONEncoder().encode(body), "application/json") }

    private func draft(_ method: String, _ path: [String], _ body: Body? = nil, query: [(String, String)] = [], timeout: TimeInterval = 60) async throws -> MailDraft {
        (try await call(method, path, body, query: query, timeout: timeout) as Draft).draft
    }

    private func call<T: Decodable>(_ method: String, _ path: [String], _ body: Body? = nil, query: [(String, String)] = [], timeout: TimeInterval = 60) async throws -> T {
        let data = try await raw(method, path, body, query: query, timeout: timeout)
        guard let value = try? JSONDecoder().decode(T.self, from: data) else { throw MailFailure(code: nil) }
        return value
    }

    private func raw(_ method: String, _ path: [String], _ body: Body? = nil, query: [(String, String)] = [], timeout: TimeInterval = 60) async throws -> Data {
        let request = try request(method, path, body, query: query, timeout: timeout)
        let data: Data
        let http: HTTPURLResponse
        do { (data, http) = try await MexericaNoRedirect.data(for: request, session: session) } catch { throw MailFailure(code: nil) }
        guard (200..<300).contains(http.statusCode) else {
            let refusal = try? JSONDecoder().decode(Refusal.self, from: data)
            throw MailFailure(code: refusal?.error?.code ?? refusal?.code, status: http.statusCode)
        }
        return data
    }

    private func request(_ method: String, _ path: [String], _ body: Body?, query: [(String, String)], timeout: TimeInterval) throws -> URLRequest {
        guard var parts = URLComponents(url: origin, resolvingAgainstBaseURL: false) else { throw MailFailure(code: nil) }
        let segments = try (["mexerica-mail", "v1", teamId] + path).map(segment)
        var base = parts.percentEncodedPath
        while base.hasSuffix("/") { base.removeLast() }
        parts.percentEncodedPath = base + "/" + segments.joined(separator: "/")
        if !query.isEmpty { parts.percentEncodedQuery = query.map { "\($0)=\(encoded($1))" }.joined(separator: "&") }
        guard let url = parts.url else { throw MailFailure(code: nil) }
        var request = MexericaNoRedirect.request(method, url, token: token, headers: headers, body: body?.data ?? Data(), timeout: timeout)
        if body == nil { request.httpBody = nil }
        request.setValue(body?.type, forHTTPHeaderField: "content-type")
        return request
    }

    private func encoded(_ value: String) -> String {
        value.addingPercentEncoding(withAllowedCharacters: CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-._~")) ?? ""
    }

    /// One path segment, as on Desktop: an id with a slash or made of dots is never sent.
    private func segment(_ value: String) throws -> String {
        guard !value.isEmpty, value.utf16.count <= 900, value != ".", value != "..", !value.contains("/"), !value.contains("\\") else {
            throw MailFailure(code: "mail_not_found")
        }
        return encoded(value)
    }
}
