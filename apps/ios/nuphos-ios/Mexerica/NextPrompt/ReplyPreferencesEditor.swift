import SwiftUI

/// The selected connection and writing instructions belong to one team.
struct ReplyPreferencesEditor: View {
    let account: String
    let teamId: String
    let token: String
    let models: [ReplyModel]
    let preferences: ReplyPreferences
    @State private var draft: ReplyPreferences
    @Binding var saving: Bool
    @State private var failed = false

    init(
        account: String, teamId: String, token: String, models: [ReplyModel], preferences: ReplyPreferences,
        saving: Binding<Bool>
    ) {
        self.account = account
        self.teamId = teamId
        self.token = token
        self.models = models
        self.preferences = preferences
        _saving = saving
        _draft = State(initialValue: preferences)
    }

    private var missing: Bool {
        draft.selection != nil && !models.contains { $0.selection == draft.selection }
    }

    var body: some View {
        Group {
            Picker("Model", selection: $draft.selection) {
                Text("Automatic").tag(ReplySelection?.none)
                if missing { Text("Selected model unavailable").tag(draft.selection).disabled(true) }
                ForEach(models, id: \.selection) { model in
                    Text(verbatim: model.label).tag(Optional(model.selection))
                }
            }
            .accessibilityIdentifier("replies.model")
            VStack(alignment: .leading, spacing: 4) {
                Toggle("Match my writing style", isOn: $draft.personalize)
                    .accessibilityIdentifier("replies.personalize")
                Text("Use writing patterns from my other private Bot chats in this team without sharing their text.")
                    .font(Theme.Text.caption).foregroundStyle(Theme.muted)
            }
            VStack(alignment: .leading, spacing: 6) {
                TextField("Instructions", text: $draft.prompt, axis: .vertical)
                    .lineLimit(2...6)
                    .accessibilityIdentifier("replies.prompt")
                Text("Leave blank to use the default instructions.")
                    .font(Theme.Text.caption).foregroundStyle(Theme.muted)
                HStack {
                    Button { save() } label: { Text(LocalizedStringKey(saving ? "Saving…" : "Save")) }
                        .buttonStyle(.borderless)
                        .disabled(draft == preferences || missing || draft.prompt.utf16.count > ReplyPreferences.limit)
                        .accessibilityIdentifier("replies.save")
                    Spacer(minLength: 8)
                    Text(verbatim: "\(draft.prompt.utf16.count) / \(ReplyPreferences.limit)")
                        .font(Theme.Text.caption).monospacedDigit()
                        .foregroundStyle(draft.prompt.utf16.count > ReplyPreferences.limit ? Theme.attention : Theme.muted)
                }
                if failed {
                    Text("Could not change suggested replies. Try again.")
                        .font(Theme.Text.caption).foregroundStyle(Theme.attention)
                }
            }
        }
    }

    private func save() {
        guard !saving else { return }
        saving = true
        failed = false
        Task {
            let saved = await ReplySwitches.shared.customize(draft, account: account, token: token, teamId: teamId)
            failed = !saved
            saving = false
            if saved { AccessibilityNotification.Announcement(String(localized: "Saved")).post() }
        }
    }
}
