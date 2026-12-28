import SwiftUI

/// Sample cases for a Bot before it works for real, in its details and only for its owner (MEP-1793).
/// Nothing is drawn on an older server.
struct BotInterviewCard: View {
    let bot: ChatSession
    let name: String
    @Environment(AgentStore.self) private var store
    @State private var model: BotInterviewModel?
    @State private var open = false

    var body: some View {
        // A stack, not a Group: an empty view runs no task, so it would never ask.
        VStack(spacing: 0) {
            if let model, model.offered {
                SummaryCard("Interview Bot") {
                    InterviewNote(Text("See how it answers before it works for real. Here it has no tools: it sends, reads and changes nothing."))
                    Button("Interview") { open = true }
                        .buttonStyle(.bordered)
                        .accessibilityIdentifier("bot-interview-open")
                }
                .padding(.top, 16)
            } else {
                Color.clear.frame(height: 0)
            }
        }
        .task(id: "\(bot.sessionId)|\(bot.ownsChat)") {
            guard bot.ownsChat else { model = nil; return }
            let store = store, botId = bot.sessionId
            let fresh = BotInterviewModel(server: BotInterviewAPI(token: store.token, teamId: bot.teamId, botId: botId) {
                try await store.saveBot(botId, title: nil, face: nil, instructions: $0)
            })
            await fresh.askOffer()
            guard !Task.isCancelled else { return }
            model = fresh
        }
        .sheet(isPresented: $open) {
            if let model { BotInterviewSheet(model: model, name: name) }
        }
    }
}

struct InterviewNote: View {
    let text: Text
    init(_ text: Text) { self.text = text }
    var body: some View {
        text.font(.footnote).foregroundStyle(Theme.muted).frame(maxWidth: .infinity, alignment: .leading)
    }
}
