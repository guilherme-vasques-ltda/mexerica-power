import SwiftUI

/// What a Bot's private chat tells its composer about suggested replies.
struct ReplyChat: Equatable {
    let teamId: String
    let channelId: String
    let loaded: Bool
    /// The Bot's newest message when it can be answered.
    let newest: String?
    /// Nothing else in the chat waits for the person: a question or an approval always comes first.
    let free: Bool
    let working: Bool
}

/// The suggested next message's place when a Bot wrote: up to three replies, each one only filling the field.
struct ReplySuggestionsBar: View {
    let chat: ReplyChat
    let idle: Bool
    var onUse: (String) -> Void
    @Environment(AuthSession.self) private var auth
    @State private var asks = ReplyAsks()
    @State private var dismissed: String?
    @State private var saving = false
    @State private var failed = false

    private struct Moment: Equatable {
        let chat: ReplyChat
        let on: Bool
    }

    private var on: Bool {
        guard chat.free, auth.aiConsentAccepted, NextPromptPreference.shared.shows(account: auth.user?.id),
              let current = ReplySwitches.shared.of(auth.user?.id) else { return false }
        return current.enabled && current.ai == .ready
    }

    private var offer: ReplyOffer? {
        guard on, idle, let offer = asks.offer(for: chat.newest, working: chat.working), offer.messageId != dismissed else { return nil }
        return offer
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let offer {
                HStack(spacing: 0) {
                    VStack(alignment: .leading, spacing: 1) {
                        Text("Suggested replies").font(Theme.Text.label).foregroundStyle(Theme.body)
                            .accessibilityAddTraits(.isHeader)
                        Text("These suggestions use your own AI.").font(Theme.Text.caption).foregroundStyle(Theme.muted)
                    }
                    Spacer(minLength: 8)
                    Button {
                        dismissed = offer.messageId
                        announce("Suggestion dismissed.")
                    } label: {
                        LucideIcon("x").font(Theme.Text.micro.weight(.bold)).foregroundStyle(Theme.muted)
                            .frame(width: 32, height: 32).contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Dismiss")
                    .accessibilityIdentifier("replies.dismiss")
                    menu
                }
                ForEach(Array(offer.options.enumerated()), id: \.offset) { index, text in
                    Button {
                        dismissed = offer.messageId
                        onUse(text)
                    } label: {
                        Text(text).font(Theme.Text.label).foregroundStyle(Theme.body)
                            .multilineTextAlignment(.leading)
                            .padding(.horizontal, 14).padding(.vertical, 8)
                            .background(Theme.sunken, in: RoundedRectangle(cornerRadius: 18))
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Use suggestion: \(text)")
                    .accessibilityIdentifier("replies.option.\(index)")
                }
                if failed {
                    Text("Could not change suggested replies. Try again.").font(Theme.Text.label).foregroundStyle(.red)
                }
            }
        }
        .padding(.horizontal, offer == nil ? 0 : 16)
        .padding(.bottom, offer == nil ? 0 : 6)
        .task(id: chat.free) {
            guard chat.free, let account = auth.user?.id, let token = auth.token else { return }
            await ReplySwitches.shared.load(account: account, token: token, teamId: chat.teamId)
        }
        .task(id: Moment(chat: chat, on: on)) { await ask() }
    }

    private func ask() async {
        guard chat.loaded else { return }
        asks.open(newest: chat.newest)
        guard on, let id = chat.newest, let token = auth.token, let wait = asks.wait(for: id) else { return }
        if wait > 0 { try? await Task.sleep(for: .seconds(wait)) }
        guard !Task.isCancelled else { return }
        let options = try? await ReplySuggestionsAPI.suggest(token: token, channelId: chat.channelId, messageId: id)
        // A request given up because the chat changed is asked again; the server keeps the first answer.
        guard !Task.isCancelled else { return }
        asks.answered(id, with: options ?? [])
    }

    private var menu: some View {
        Menu {
            Toggle(LocalizedStringKey(saving ? "Saving…" : "Suggest replies in my Bot chats"), isOn: Binding(
                get: { true }, set: { if !$0 { turnOff() } }
            ))
            .disabled(saving)
            Section {
                Text("Suggestions are written by the AI you connected with your key, and count toward its use. Choosing one only fills the message box.")
            }
        } label: {
            LucideIcon("slider.horizontal.3").font(Theme.Text.label).foregroundStyle(Theme.muted)
                .frame(width: 32, height: 32).contentShape(Rectangle())
        }
        .accessibilityLabel("Suggestion options")
        .accessibilityIdentifier("replies.options")
    }

    private func turnOff() {
        guard !saving, let account = auth.user?.id, let token = auth.token else { return }
        saving = true
        failed = false
        Task {
            let done = await ReplySwitches.shared.set(false, account: account, token: token)
            saving = false
            failed = !done
            if done { announce("Suggested replies are off. You can turn them on again in Settings.") }
        }
    }

    private func announce(_ key: String.LocalizationValue) {
        AccessibilityNotification.Announcement(String(localized: key)).post()
    }
}

/// Settings -> Conversations: suggested replies in the person's Bot chats. Hidden on an older server.
struct ReplySuggestionsSetting: View {
    @Environment(AuthSession.self) private var auth
    @State private var saving = false
    @State private var failed = false

    var body: some View {
        Group {
            if let account = auth.user?.id, let token = auth.token, let current = ReplySwitches.shared.of(account) {
                Section {
                    Toggle("Suggest up to three replies after a Bot writes to you.", isOn: Binding(
                        get: { current.enabled }, set: { save($0, account: account, token: token) }
                    ))
                    .disabled(saving)
                    .accessibilityIdentifier("replies.setting")
                    if failed {
                        Text("Could not change suggested replies. Try again.").font(Theme.Text.caption).foregroundStyle(Theme.attention)
                    }
                } header: {
                    Text("Suggested replies")
                } footer: {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("Suggestions are written by the AI you connected with your key, and count toward its use. Choosing one only fills the message box.")
                        switch current.ai {
                        case .missing:
                            Text("No AI is connected on your computer yet. Connect one in Mexerica on your computer.")
                        case .unsupported:
                            Text("Suggestions do not use subscription plans yet. In Mexerica on your computer, connect an AI with a key.")
                        case .ready:
                            if current.enabled, !NextPromptPreference.shared.shows(account: account) {
                                Text("Suggestions are hidden on this device by the option above.")
                            }
                        }
                    }
                }
                .listRowBackground(Theme.surface)
            }
        }
    }

    private func save(_ enabled: Bool, account: String, token: String) {
        saving = true
        failed = false
        Task {
            failed = !(await ReplySwitches.shared.set(enabled, account: account, token: token))
            saving = false
        }
    }
}

/// Asks for the switch from the page: its own section is empty until the answer, so it cannot ask by itself.
private struct ReplySwitchLoader: ViewModifier {
    let teamId: String?
    @Environment(AuthSession.self) private var auth

    func body(content: Content) -> some View {
        content.task(id: "\(auth.token ?? "")|\(auth.user?.id ?? "")|\(teamId ?? "")") {
            guard let account = auth.user?.id, let token = auth.token, let teamId else { return }
            await ReplySwitches.shared.load(account: account, token: token, teamId: teamId)
        }
    }
}

extension View {
    func loadsReplySwitch(teamId: String?) -> some View { modifier(ReplySwitchLoader(teamId: teamId)) }
}
