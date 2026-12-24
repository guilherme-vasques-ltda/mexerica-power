import SwiftUI

enum CompactAPI {
    /// `POST /agent/conversations/:id/compact`; the server writes a blank every few seconds while the AI works.
    static func run(token: String, teamId: String, sessionId: String) async throws -> [CompactOutcome] {
        do {
            return try CompactOutcome.decode(try await AgentChatAPI.send(
                "POST", "agent/conversations/\(sessionId)/compact", query: [URLQueryItem(name: "teamId", value: teamId)],
                token: token, body: JSONValue.object([:]), timeout: 60))
        } catch AgentChatAPI.Conflict.other(let code, _, _) {
            throw CompactRefused(code: code)
        }
    }
}

/// What `/compact` did, over the composer it was sent from; it goes after a moment or with a tap.
struct CompactNotice: View {
    let chat: String?

    var body: some View {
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
