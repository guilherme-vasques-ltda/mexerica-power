import SwiftUI

/// Settings -> "Bot reactions and emoji", listed only when the server offers the setting.
struct BotReactionsSection: View {
    @Environment(AuthSession.self) private var session
    let teamId: String?
    @State private var on: Bool?
    @State private var saving = false
    @State private var failed = false
    private var reactions: MexericaReactions { .shared }

    var body: some View {
        Group {
            if reactions.capabilities(for: session.token).botReactionsSetting {
                Section {
                    // Until the server gives the person's choice (no session, an older server, an error) there is no switch.
                    if let on {
                        Toggle("Bot reactions and emoji", isOn: Binding(get: { on }, set: { save($0) }))
                            .disabled(saving)
                            .accessibilityIdentifier("reactions.botReactions")
                    }
                    if failed {
                        Text("Couldn't save this setting.").font(Theme.Text.caption).foregroundStyle(Theme.attention)
                    }
                } footer: {
                    if on != nil { Text("Bots react to your messages with emoji, use emoji in their replies and see how you reacted to their messages. Turn off for text-only replies, with no reactions from Bots. You can still react to messages.") }
                }
                .listRowBackground(Theme.surface)
                .task(id: session.token) { await load() }
            }
        }
        .task(id: session.token) { await reactions.refresh(token: session.token, teamId: teamId ?? "") }
    }

    private func load() async {
        guard let token = session.token else { return }
        on = await AgentChatAPI.botReactionsIfGiven(token: token)
    }

    private func save(_ value: Bool) {
        guard let token = session.token else { return }
        let before = on
        on = value
        saving = true
        failed = false
        Task {
            do { on = try await AgentChatAPI.setBotReactions(token: token, on: value) } catch {
                on = before
                failed = true
            }
            saving = false
        }
    }
}
