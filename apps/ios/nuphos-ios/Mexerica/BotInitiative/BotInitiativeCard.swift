import SwiftUI

/// Whether this Bot may write to its owner first (MEP-1769), in its details and only for its owner. Nothing is drawn
/// on an older server. The quiet hours are changed on Desktop.
struct BotInitiativeCard: View {
    let bot: ChatSession
    @Environment(AuthSession.self) private var session
    @State private var model: BotInitiativeModel?

    var body: some View {
        Group {
            if let model, model.choice != nil || model.unread {
                SummaryCard("Start conversations") {
                    if let choice = model.choice {
                        content(choice, model)
                    } else {
                        note(Text("Could not load this setting."))
                        Button("Try again") { Task { await model.load() } }.font(.subheadline)
                    }
                }
                .padding(.top, 16)
            } else {
                // An empty view runs no task, so this stands in until the server answers.
                Color.clear.frame(height: 0)
            }
        }
        .task(id: "\(LaunchCache.accountKey(session.token ?? ""))|\(bot.sessionId)|\(bot.ownsChat)") {
            guard bot.ownsChat, let token = session.token else { model = nil; return }
            let fresh = BotInitiativeModel(server: BotInitiativeAPI(token: token, botId: bot.sessionId))
            await fresh.load()
            guard !Task.isCancelled else { return }
            model = fresh
        }
    }

    @ViewBuilder
    private func content(_ choice: BotInitiative, _ model: BotInitiativeModel) -> some View {
        Toggle(isOn: Binding(get: { choice.enabled }, set: { on in Task { await model.set(on) } })) {
            VStack(alignment: .leading, spacing: 2) {
                Text("Let this Bot write to you first").font(.subheadline)
                note(help(choice))
            }
        }
        .disabled(model.busy || !choice.canChange)
        .accessibilityIdentifier("bot-initiative-switch")
        if choice.hasQuietHours {
            LabeledContent("Quiet hours") { Text(verbatim: "\(time(choice.quietStart)) – \(time(choice.quietEnd))") }
                .font(.subheadline)
        }
        if model.failed {
            Text("Something went wrong. Try again.").font(Theme.Text.caption).foregroundStyle(Theme.attention)
        }
        note(Text("Only about its own work: a question waiting for you, a finished job or a deadline. It only talks and never acts on its own."))
    }

    private func help(_ choice: BotInitiative) -> Text {
        if choice.deletionPending == true { return Text("Your account is being deleted, so this Bot does not write to you.") }
        if !choice.available { return Text("Only for a Bot that has a private chat with you alone.") }
        if !choice.enabled, choice.turnedOffAt != nil {
            return Text("Turned off after \(choice.limits.ignored) messages without an answer from you.")
        }
        return Text("Up to \(choice.limits.perBot) messages a day, and \(choice.limits.perPerson) a day from all your Bots together.")
    }

    private func note(_ text: Text) -> some View {
        text.font(Theme.Text.caption).foregroundStyle(Theme.muted)
    }

    private func time(_ minutes: Int) -> String {
        ClockPreference.shared.label(Date(timeIntervalSince1970: TimeInterval(minutes * 60)), timeZone: .gmt)
    }
}
