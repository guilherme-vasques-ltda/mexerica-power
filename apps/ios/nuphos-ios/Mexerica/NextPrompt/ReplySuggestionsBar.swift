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

    @MainActor
    func scope(for auth: AuthSession) -> ReplyScope? {
        guard loaded, free, auth.aiConsentAccepted, let account = auth.user?.id,
              NextPromptPreference.shared.shows(account: account),
              let current = ReplySwitches.shared.of(account, teamId: teamId),
              current.enabled, current.ai == .ready else { return nil }
        return ReplyScope(account: account, teamId: teamId, channelId: channelId, revision: current.revision)
    }
}

/// The suggested next message's place when a Bot wrote: up to three replies, each one only filling the field.
struct ReplySuggestionsBar: View {
    let chat: ReplyChat
    let editorIdle: Bool
    let offer: ReplyOffer?
    @Binding var asks: ReplyAsks
    var onAct: (ReplyOffer, String?) -> Bool
    @Environment(AuthSession.self) private var auth
    @Environment(\.scenePhase) private var scenePhase
    @State private var saving = false
    @State private var failed = false

    private struct Moment: Equatable {
        let chat: ReplyChat
        let scope: ReplyScope?
    }

    private var ready: ReplyScope? {
        guard editorIdle, !chat.working, scenePhase == .active else { return nil }
        return chat.scope(for: auth)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let offer, let first = offer.options.first {
                HStack(spacing: 0) {
                    AcceptSuggestionButton(text: first) { _ = onAct(offer, first) }
                        .accessibilityIdentifier("replies.option.0")
                    if offer.options.count > 1 {
                        alternatives(offer)
                    } else {
                        Spacer(minLength: 8)
                    }
                    Button {
                        if onAct(offer, nil) { announce("Suggestion dismissed.") }
                    } label: {
                        LucideIcon("x").font(Theme.Text.micro.weight(.bold)).foregroundStyle(Theme.muted)
                            .frame(width: 44, height: 44).contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Dismiss")
                    .accessibilityIdentifier("replies.dismiss")
                    menu
                }
                .accessibilityElement(children: .contain)
                .accessibilityLabel("Suggested replies")
                .padding(.leading, 16).padding(.trailing, 8)
                if failed {
                    Text("Could not change suggested replies. Try again.")
                        .font(Theme.Text.label).foregroundStyle(Theme.attention).padding(.horizontal, 16)
                }
            }
        }
        .task(id: [auth.user?.id, chat.teamId, chat.free ? chat.channelId : nil]) {
            guard chat.free, let account = auth.user?.id, let token = auth.token else { return }
            await ReplySwitches.shared.load(account: account, token: token, teamId: chat.teamId)
        }
        .task(id: Moment(chat: chat, scope: ready)) { await ask() }
    }

    private func alternatives(_ offer: ReplyOffer) -> some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 4) {
                ForEach(Array(offer.options.enumerated().dropFirst()), id: \.offset) { index, text in
                    Button {
                        _ = onAct(offer, text)
                    } label: {
                        Text(verbatim: text).font(Theme.Text.label).foregroundStyle(Theme.muted)
                            .lineLimit(1).fixedSize(horizontal: true, vertical: false)
                            .padding(.horizontal, 8)
                            .frame(minWidth: 44, minHeight: 44)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Use suggestion: \(text)")
                    .accessibilityIdentifier("replies.option.\(index)")
                }
            }
        }
        .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
        .id(offer.messageId)
    }

    private func ask() async {
        guard let scope = ready else { return }
        asks.open(newest: chat.newest, scope: scope)
        guard let id = chat.newest, let token = auth.token, let wait = asks.wait(for: id) else { return }
        if wait > 0 { try? await Task.sleep(for: .seconds(wait)) }
        guard !Task.isCancelled, ready == scope else { return }
        let options = try? await ReplySuggestionsAPI.suggest(token: token, channelId: chat.channelId, messageId: id)
        // A request given up because the chat changed is asked again; the server keeps the first answer.
        guard !Task.isCancelled, ready == scope else { return }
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
            LucideIcon("sliders-horizontal").foregroundStyle(Theme.muted)
                .frame(width: 44, height: 44).contentShape(Rectangle())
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
    let teamId: String?
    let teamName: String?
    @Environment(AuthSession.self) private var auth
    @State private var saving = false
    @State private var failed = false

    var body: some View {
        Group {
            if let account = auth.user?.id, let teamId, let token = auth.token,
               let current = ReplySwitches.shared.of(account, teamId: teamId) {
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
                if let preferences = current.preferences {
                    Section {
                        ReplyPreferencesEditor(
                            account: account, teamId: teamId, token: token,
                            models: current.models ?? [], decisions: current.decisionOptions, preferences: preferences, saving: $saving
                        )
                        .disabled(saving || !current.enabled)
                    } header: {
                        HStack(spacing: 6) {
                            Text("Team")
                            if let teamName {
                                Text(verbatim: "·")
                                Text(verbatim: teamName)
                            }
                        }
                    }
                    .id([account, teamId])
                    .listRowBackground(Theme.surface)
                }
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
