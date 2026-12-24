import SwiftUI

enum CompactAPI {
    /// `POST /agent/conversations/:id/compact`; the server writes a blank every few seconds while the AI works.
    static func run(token: String, teamId: String, sessionId: String, renew: [String]) async throws -> [CompactOutcome] {
        do {
            return try CompactOutcome.decode(try await AgentChatAPI.send(
                "POST", "agent/conversations/\(sessionId)/compact", query: [URLQueryItem(name: "teamId", value: teamId)],
                token: token, body: renew.isEmpty ? .object([:]) : .object(["renew": .array(renew.map(JSONValue.string))]), timeout: 60))
        } catch AgentChatAPI.Conflict.other(let code, _, _) {
            throw CompactRefused(code: code)
        }
    }
}

/// What `/compact` did, over the composer it was sent from; it goes after a moment or with a tap.
struct CompactNotice: View {
    let chat: String?

    private var question: Compactor.Question? { Compactor.shared.questions[chat ?? Compactor.newChat] }

    var body: some View {
        notice
            // Only its buttons put it away, and each one answers.
            .alert("Start a new AI session?", isPresented: Binding(get: { question != nil }, set: { _ in }), presenting: question) { _ in
                Button("Start new session", role: .destructive) { Compactor.shared.answer(true, chat: chat) }
                Button("Cancel", role: .cancel) { Compactor.shared.answer(false, chat: chat) }
            } message: { question in
                let body = String(localized: "Mexerica found no way to compact this AI. A new session restarts its context with only the recent messages. Your messages stay in the chat, but the AI loses the older details, and this cannot be undone.")
                Text(verbatim: question.names.isEmpty ? body : question.names.joined(separator: ", ") + "\n\n" + body)
            }
    }

    @ViewBuilder private var notice: some View {
        if let notice = Compactor.shared.notices[chat ?? Compactor.newChat] {
            HintRow(text: notice.lines.joined(separator: "\n"), isError: notice.isError)
                .padding(.horizontal, 20)
                .padding(.bottom, 6)
                .contentShape(Rectangle())
                .onTapGesture { Compactor.shared.dismiss(notice.id, chat: chat) }
                .accessibilityElement(children: .combine)
                .accessibilityIdentifier("compact.notice")
                .task(id: notice.id) {
                    AccessibilityNotification.Announcement(notice.lines.joined(separator: " ")).post()
                    guard !notice.running, (try? await Task.sleep(for: .seconds(8))) != nil else { return }
                    Compactor.shared.dismiss(notice.id, chat: chat)
                }
        }
    }
}
