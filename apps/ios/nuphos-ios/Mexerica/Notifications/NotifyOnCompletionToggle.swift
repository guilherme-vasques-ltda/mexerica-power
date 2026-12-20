import SwiftUI

/// Account sheet switch for "Notify when a reply is ready", shown once the server supports it.
struct NotifyOnCompletionToggle: View {
    @AppStorage(NotifyOnCompletion.enabledKey) private var enabled = true
    @AppStorage(NotifyOnCompletion.supportsKey) private var supported = false

    var body: some View {
        if supported {
            VStack(alignment: .leading, spacing: 4) {
                Toggle("Notify when a reply is ready", isOn: $enabled)
                    .accessibilityIdentifier("push.notifyOnCompletion")
                Text("Turn off to get notified only when a conversation needs you: approvals, questions, plans and errors.")
                    .font(.footnote)
                    .foregroundStyle(Theme.muted)
            }
            .onChange(of: enabled) { _, _ in PushNotifications.shared.notifyOnCompletionChanged() }
        }
    }
}
