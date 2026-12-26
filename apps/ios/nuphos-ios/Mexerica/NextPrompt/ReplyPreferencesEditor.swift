import SwiftUI

/// Model and style save immediately. Only Save sends the instructions being edited.
struct ReplyPreferencesEditor: View {
    let account: String
    let teamId: String
    let token: String
    let models: [ReplyModel]
    let preferences: ReplyPreferences
    @Binding var saving: Bool
    @State private var pending: ReplyPreferences?
    @State private var editedPrompt: String?
    @State private var rejectedPrompt: String?
    @State private var failed = false

    private var current: ReplyPreferences { pending ?? preferences }
    private var prompt: String { editedPrompt ?? preferences.prompt }
    private var invalidPrompt: Bool { rejectedPrompt == prompt }
    private var missing: Bool {
        current.selection != nil && !models.contains { $0.selection == current.selection }
    }

    var body: some View {
        Group {
            Picker("Model", selection: Binding(get: { current.selection }, set: { save(.model($0)) })) {
                Text("Automatic").tag(ReplySelection?.none)
                if missing { Text("Selected model unavailable").tag(current.selection).disabled(true) }
                ForEach(models, id: \.selection) { model in
                    Text(verbatim: model.label).tag(Optional(model.selection))
                }
            }
            .accessibilityIdentifier("replies.model")
            VStack(alignment: .leading, spacing: 4) {
                Toggle("Match my writing style", isOn: Binding(
                    get: { current.personalize }, set: { save(.style($0)) }
                ))
                .accessibilityIdentifier("replies.personalize")
                Text("Use writing patterns from my other private Bot chats in this team without sharing their text.")
                    .font(Theme.Text.caption).foregroundStyle(Theme.muted)
            }
            VStack(alignment: .leading, spacing: 6) {
                TextField("Instructions", text: Binding(get: { prompt }, set: { value in
                    // SwiftUI can write back the same text when the keyboard loses focus.
                    guard value != prompt else { return }
                    editedPrompt = value == preferences.prompt ? nil : value
                    rejectedPrompt = nil
                    failed = false
                }), axis: .vertical)
                .lineLimit(2...6)
                .accessibilityIdentifier("replies.prompt")
                if invalidPrompt {
                    Text("Remove passwords, keys and email addresses from your instructions.")
                        .font(Theme.Text.caption).foregroundStyle(Theme.attention)
                        .accessibilityIdentifier("replies.invalidPrompt")
                } else {
                    Text("Leave blank to use the default instructions.")
                        .font(Theme.Text.caption).foregroundStyle(Theme.muted)
                }
                actions
                if failed {
                    Text("Could not change suggested replies. Try again.")
                        .font(Theme.Text.caption).foregroundStyle(Theme.attention)
                }
            }
        }
    }

    private var actions: some View {
        HStack {
            Button { save(.instructions(prompt)) } label: {
                Text(LocalizedStringKey(current.prompt != preferences.prompt ? "Saving…" : "Save"))
                    .frame(minWidth: 44, minHeight: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.borderless)
            .disabled(prompt == preferences.prompt || prompt.utf16.count > ReplyPreferences.limit || invalidPrompt)
            .accessibilityIdentifier("replies.save")
            if editedPrompt != nil {
                Button {
                    editedPrompt = nil
                    rejectedPrompt = nil
                    failed = false
                } label: {
                    Text("Cancel").frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
                }
                .buttonStyle(.borderless)
                .accessibilityIdentifier("replies.cancel")
            }
            Spacer(minLength: 8)
            Text(verbatim: "\(prompt.utf16.count) / \(ReplyPreferences.limit)")
                .font(Theme.Text.caption).monospacedDigit()
                .foregroundStyle(prompt.utf16.count > ReplyPreferences.limit ? Theme.attention : Theme.muted)
        }
    }

    private func save(_ change: ReplyPreferences.Change) {
        let next = preferences.changing(change)
        guard !saving, next != preferences else { return }
        saving = true
        pending = next
        failed = false
        Task {
            defer {
                pending = nil
                saving = false
            }
            do {
                try await ReplySwitches.shared.customize(next, account: account, token: token, teamId: teamId)
                if case .instructions(let value) = change, editedPrompt == value {
                    editedPrompt = nil
                    rejectedPrompt = nil
                }
                AccessibilityNotification.Announcement(String(localized: "Saved")).post()
            } catch AgentChatAPI.Conflict.other(let code, _, 400) where code == "invalid_reply_instructions" {
                if case .instructions(let value) = change, editedPrompt == value {
                    rejectedPrompt = value
                } else {
                    failed = true
                }
            } catch {
                failed = true
            }
        }
    }
}
