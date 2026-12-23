import SwiftUI

/// The bot's WhatsApp in its details, only for its owner and only when the server offers WhatsApp:
/// on an older server, or with the area off, nothing is drawn (MEP-174).
struct MexericaWhatsappCard: View {
    let bot: ChatSession
    @Environment(AuthSession.self) private var session
    @State private var model: MexericaWhatsappModel?
    @State private var contacts: MexericaWhatsappContacts?

    var body: some View {
        Group {
            if let model, model.phase == .ready || model.phase == .failed {
                SummaryCard(LocalizedStringKey(MexericaWhatsappText.title)) {
                    NavigationLink {
                        MexericaWhatsappScreen(model: model, contacts: contacts)
                    } label: { row(model) }
                    .accessibilityIdentifier("bot-details-whatsapp")
                }
                .buttonStyle(.plain)
                .padding(.top, 16)
            } else {
                // An empty view runs no task, so this stands in until the server answers.
                Color.clear.frame(height: 0)
            }
        }
        .task(id: "\(LaunchCache.accountKey(session.token ?? ""))|\(bot.sessionId)|\(bot.ownsChat)") {
            guard bot.ownsChat, let token = session.token else { model = nil; contacts = nil; return }
            let api = MexericaWhatsappAPI(token: token, teamId: bot.teamId, botId: bot.sessionId)
            let fresh = MexericaWhatsappModel(server: api)
            await fresh.load()
            guard !Task.isCancelled else { return }
            contacts = MexericaWhatsappContacts(server: api)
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
