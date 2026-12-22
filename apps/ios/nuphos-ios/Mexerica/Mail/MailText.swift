import Foundation

/// E-mail's texts. Their keys are `mail.<name>`, because several English words here ("Archive", "To") already are
/// keys with another meaning.
nonisolated enum MailText {
    static func s(_ name: String, _ values: String...) -> String {
        let text = Bundle.main.localizedString(forKey: "mail.\(name)", value: nil, table: nil)
        return values.enumerated().reduce(text) { $0.replacingOccurrences(of: "%\($1.offset + 1)$@", with: $1.element) }
    }

    static let otherError = "error_other"
    static let errors = [
        "mail_sign_in_failed": "error_sign_in", "mail_unreachable": "error_unreachable", "mail_host_not_allowed": "error_host",
        "mail_gmail_unreachable": "error_gmail_unreachable", "mail_gmail_reconnect": "error_gmail_reconnect", "mail_gmail_off": "error_gmail_off",
        "mail_account_exists": "error_account_exists", "mail_account_limit": "error_account_limit", "mail_inactive": "error_inactive",
        "mail_not_found": "error_not_found", "mail_draft_limit": "error_draft_limit", "mail_draft_space": "error_draft_space",
        "mail_move_unsupported": "error_move_unsupported", "mail_draft_changed": "error_draft_changed", "mail_send_refused": "error_send_refused",
        "mail_too_large": "error_too_large", "mail_busy": "error_busy", MailFailure.searchUnsupported: "error_search",
    ]

    /// What a refusal of the server reads as. The server's own text is never shown.
    static func why(_ error: any Error) -> String { s(MailFailure(error).code.flatMap { errors[$0] } ?? otherError) }

    static func failed(_ title: String, _ error: any Error) -> String { "\(title). \(why(error))" }

    static func subject(_ value: String) -> String {
        value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? s("no_subject") : value
    }

    static func folder(_ folder: MailFolder) -> String {
        switch folder.role {
        case "inbox": s("inbox")
        case "sent": s("folder_sent")
        case "drafts": s("provider_drafts")
        case "archive": s("folder_archive")
        case "junk": s("spam")
        case "trash": s("folder_trash")
        default: folder.name
        }
    }
}
