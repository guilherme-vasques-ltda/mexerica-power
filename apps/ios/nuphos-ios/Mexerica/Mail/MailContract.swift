import Foundation

/// The server's E-mail contract, version 1 (`apps/backend/src/mexerica/mail/contract.ts`).
nonisolated enum MailLimits {
    static let accounts = 10
    static let recipients = 100
    static let bulk = 200
    static let subjectCharacters = 998
    static let bodyCharacters = 200_000
    static let attachments = 20
    static let attachmentBytes = 8 * 1024 * 1024
    static let attachmentsBytes = 20 * 1024 * 1024
    static let fileNameCharacters = 200
}

nonisolated struct MailState: Decodable, Equatable, Sendable {
    struct Plugin: Decodable, Equatable, Sendable {
        let version: Int
        let providers: [String]
        var features: [String]?
    }

    let mail: Plugin
    let active: Bool

    /// An older server names no feature: what depends on it is not shown.
    func offers(_ feature: String) -> Bool { mail.features?.contains(feature) == true }
}

nonisolated struct MailAccount: Decodable, Identifiable, Equatable, Sendable {
    let id: String
    let provider: String
    let address: String
    let displayName: String
    let color: String
    let status: String

    var needsReconnect: Bool { status == "reconnect" }
    var isGmail: Bool { provider == "gmail" }
}

nonisolated struct MailFolder: Decodable, Equatable, Sendable {
    let path: String
    let name: String
    let role: String
    let unread: Int
}

nonisolated struct MailPerson: Codable, Equatable, Hashable, Sendable {
    var name = ""
    let address: String

    var shown: String { name.isEmpty ? address : name }
    var full: String { name.isEmpty || name == address ? address : "\(name) <\(address)>" }
}

nonisolated struct MailAttachment: Decodable, Identifiable, Equatable, Sendable {
    let id: String
    let name: String
    let type: String
    let bytes: Int
}

nonisolated struct MailKey: Hashable, Sendable {
    let accountId: String
    let id: String
}

/// A row of the list. `id` is opaque: it is only ever given back to the server.
nonisolated struct MailSummary: Decodable, Equatable, Sendable {
    let id: String
    let accountId: String
    let from: [MailPerson]
    let to: [MailPerson]
    let subject: String
    let date: String
    var read: Bool
    var starred: Bool
    let answered: Bool
    let hasAttachments: Bool

    var key: MailKey { MailKey(accountId: accountId, id: id) }
}

nonisolated struct MailMessage: Decodable, Equatable, Sendable {
    let id: String
    let accountId: String
    let from: [MailPerson]
    let to: [MailPerson]
    let cc: [MailPerson]
    let replyTo: [MailPerson]
    let subject: String
    let date: String
    var read: Bool
    var starred: Bool
    let text: String
    /// Already cleaned by the server; nil for a plain text message.
    let html: String?
    let blockedImages: Int
    let truncated: Bool
    let attachments: [MailAttachment]
}

nonisolated struct MailPage: Decodable, Equatable, Sendable {
    let messages: [MailSummary]
    let nextCursor: String?
}

nonisolated struct MailDraftInput: Encodable, Equatable, Sendable {
    var accountId: String
    var to: [MailPerson] = []
    var cc: [MailPerson] = []
    var bcc: [MailPerson] = []
    var subject = ""
    var text = ""
    var replyTo: String?
    /// The message being passed on, only when the draft is created. The server copies its files into the draft.
    var forward: String?
    var revision: Int?
}

/// `leftOut` names the files of a forwarded message that did not fit in the draft.
nonisolated struct MailCreatedDraft: Decodable, Equatable, Sendable {
    let draft: MailDraft
    var leftOut: [String]?
}

nonisolated struct MailDraft: Decodable, Identifiable, Equatable, Sendable {
    let id: String
    var accountId: String
    var to: [MailPerson]
    var cc: [MailPerson]
    var bcc: [MailPerson]
    var subject: String
    var text: String
    var isReply: Bool
    var attachments: [MailAttachment]
    var state: String
    var revision: Int
    var digest: String
    var updatedAt: String

    var editable: Bool { state == "draft" }
}

nonisolated struct MailSendResult: Decodable, Equatable, Sendable {
    let state: String
    var rejected: [String]?
    var savedToSent: Bool?
    var draft: MailDraft?
}

nonisolated struct MailEndpoint: Encodable, Equatable, Sendable {
    let host: String
    let port: Int
    let security: String
}

nonisolated struct MailConnect: Encodable, Sendable, CustomStringConvertible, CustomDebugStringConvertible, CustomReflectable {
    let address: String
    let displayName: String
    let username: String?
    let password: String
    let imap: MailEndpoint
    let smtp: MailEndpoint

    /// The password never reaches a log.
    var description: String { "MailConnect" }
    var debugDescription: String { description }
    var customMirror: Mirror { Mirror(self, children: []) }
}

nonisolated enum MailAction: String, Sendable {
    case read, unread, star, unstar, archive, trash

    /// Whether the message leaves the folder it is in.
    var moves: Bool { self == .archive || self == .trash }
}

/// A refusal or a failure. `code` is the server's; its own text is never shown.
nonisolated struct MailFailure: Error, Equatable, Sendable {
    let code: String?
    var status: Int?
}

/// A file picked on the phone, held in memory until the server has it.
nonisolated struct MailFile: Sendable {
    let name: String
    let type: String?
    let bytes: Data
}
