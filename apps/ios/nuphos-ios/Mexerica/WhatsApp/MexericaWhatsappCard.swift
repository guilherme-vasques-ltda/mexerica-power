import SwiftUI

/// The bot's WhatsApp in its details, only for its owner and only when the server offers WhatsApp:
/// on an older server, or with the area off, nothing is drawn (MEP-174).
struct MexericaWhatsappCard: View {
    let bot: ChatSession
    @Environment(AuthSession.self) private var session
    @State private var model: MexericaWhatsappModel?

    var body: some View {
        Group {
            if let model, model.phase == .ready || model.phase == .failed {
                SummaryCard(LocalizedStringKey(MexericaWhatsappText.title)) {
                    NavigationLink {
                        MexericaWhatsappScreen(model: model)
                    } label: { row(model) }
                    .accessibilityIdentifier("bot-details-whatsapp")
                }
                .buttonStyle(.plain)
            }
        }
        .task(id: "\(LaunchCache.accountKey(session.token ?? ""))|\(bot.sessionId)|\(bot.ownsChat)") {
            guard bot.ownsChat, let token = session.token else { model = nil; return }
            let fresh = MexericaWhatsappModel(server: MexericaWhatsappAPI(token: token, teamId: bot.teamId, botId: bot.sessionId))
            await fresh.load()
            guard !Task.isCancelled else { return }
            model = fresh
        }
    }

    private func row(_ model: MexericaWhatsappModel) -> some View {
        HStack(spacing: 12) {
            LucideIcon("message-circle", size: 14).foregroundStyle(Theme.body)
            Text(model.number.map { MexericaWhatsappText.state($0.state) } ?? MexericaWhatsappText.state(""))
                .font(.system(.subheadline, weight: .medium)).foregroundStyle(Theme.heading)
            Spacer(minLength: 8)
            if model.number?.turnRefusal != nil {
                LucideIcon("triangle-alert", size: 14).foregroundStyle(Theme.attention)
            } else if let masked = model.number?.maskedNumber {
                Text(masked).font(.subheadline).foregroundStyle(Theme.muted).lineLimit(1)
            }
            LucideIcon("chevron-right", size: 14).foregroundStyle(Theme.muted)
        }
        .padding(.vertical, 3)
        .contentShape(Rectangle())
    }
}
