import Foundation

/// The three ways to write from a message, as Desktop's `answers.ts`: to its sender, to everyone in it, or on to someone else.
enum MailAnswer: String, Identifiable {
    case reply, replyAll, forward

    var id: Self { self }

    var label: String {
        switch self {
        case .reply: MailText.s("reply")
        case .replyAll: MailText.s("reply_all")
        case .forward: MailText.s("forward")
        }
    }

    var icon: String {
        switch self {
        case .reply: "reply"
        case .replyAll: "reply-all"
        case .forward: "forward"
        }
    }
}

struct MailAnswers {
    let store: MailStore
    let accounts: [MailAccount]

    private var own: [String] { accounts.map(\.address) }

    func offered(_ message: MailMessage) -> [MailAnswer] {
        let everyone = MailRules.everyone(message, own: own)
        // Forward is missing when the server cannot take the files along.
        return [.reply] + (everyone.to.count + everyone.cc.count > 1 ? [.replyAll] : []) + (store.state?.offers("forward") == true ? [.forward] : [])
    }

    func start(_ message: MailMessage, _ answer: MailAnswer) -> MailDraftSession {
        switch answer {
        case .reply:
            return session(message, reply(message))
        case .replyAll:
            let everyone = MailRules.everyone(message, own: own)
            var prefill = reply(message)
            prefill.to = everyone.to
            prefill.cc = everyone.cc
            return session(message, prefill, note: everyone.hiddenCopy ? MailText.s("hidden_copy") : nil)
        case .forward:
            return session(message, MailRules.forward(message, heading: heading(message)), note: message.truncated ? MailText.s("text_cut") : nil)
        }
    }

    private func session(_ message: MailMessage, _ prefill: MailDraftInput, note: String? = nil) -> MailDraftSession {
        MailDraftSession(api: store.api, accountId: message.accountId, prefill: prefill, note: note)
    }

    private func reply(_ message: MailMessage) -> MailDraftInput {
        MailRules.reply(to: message, intro: MailText.s("wrote", MailDates.long(message.date), message.from.first?.shown ?? MailText.s("unknown_sender")),
                        own: accounts.first { $0.id == message.accountId }?.address ?? "")
    }

    /// Never Bcc: the server does not say who was in it.
    private func heading(_ message: MailMessage) -> String {
        var lines = [
            "---------- \(MailText.s("forwarded")) ----------",
            MailText.s("from_people", MailRules.formatRecipients(message.from)),
            MailText.s("date_line", MailDates.long(message.date)),
            MailText.s("subject_line", MailText.subject(message.subject)),
            MailText.s("to_people", MailRules.formatRecipients(message.to)),
        ]
        if !message.cc.isEmpty { lines.append(MailText.s("cc_people", MailRules.formatRecipients(message.cc))) }
        return lines.joined(separator: "\n")
    }
}
