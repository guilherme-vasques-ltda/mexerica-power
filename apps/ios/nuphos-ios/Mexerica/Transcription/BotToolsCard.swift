import SwiftUI

/// The bot's transcription and translation tools in its details, only for its owner and only when the
/// server offers them: on an older server, or for someone else's bot, nothing is drawn (MEP-191).
struct BotToolsCard: View {
    let bot: ChatSession
    @Environment(AuthSession.self) private var session
    @State private var model: BotToolsModel?

    var body: some View {
        Group {
            if let model, let tools = model.tools {
                SummaryCard("Bot tools") {
                    toggle("Transcription tools", tools.transcription, id: "transcription") { $0.transcription = $1 }
                    if model.offersTranslation {
                        toggle("Translation tools", tools.translation, id: "translation") { $0.translation = $1 }
                    }
                    Text("Anyone who talks to the bot can use these, and you pay for them.")
                        .font(Theme.Text.caption).foregroundStyle(Theme.muted)
                    if let error = model.error {
                        Text(error).font(Theme.Text.caption).foregroundStyle(Theme.attention)
                    }
                }
                .disabled(model.busy)
                .padding(.top, 16)
            } else {
                // An empty view runs no task, so this stands in until the server answers.
                Color.clear.frame(height: 0)
            }
        }
        .task(id: "\(LaunchCache.accountKey(session.token ?? ""))|\(bot.sessionId)|\(bot.ownsChat)") {
            guard bot.ownsChat, let token = session.token else { model = nil; return }
            let fresh = BotToolsModel(server: BotToolsAPI(token: token, botId: bot.sessionId))
            await fresh.load()
            guard !Task.isCancelled else { return }
            model = fresh
        }
    }

    private func toggle(_ title: LocalizedStringKey, _ on: Bool, id: String, _ change: @escaping (inout BotTools, Bool) -> Void) -> some View {
        Toggle(title, isOn: Binding(get: { on }, set: { value in Task { await model?.set { change(&$0, value) } } }))
            .font(.subheadline)
            .accessibilityIdentifier("bot-tools-\(id)")
    }
}
