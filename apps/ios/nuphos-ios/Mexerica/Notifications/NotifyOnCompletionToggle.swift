import SwiftUI

/// Account sheet switch for "Notify when a reply is ready", shown once the server supports it.
/// When supported it owns the Notifications section and leaves Computer notifications below it;
/// without support it keeps the original Computer notifications section with its header.
struct NotifyOnCompletionToggle<ComputerNotifications: View>: View {
    @AppStorage(NotifyOnCompletion.enabledKey) private var enabled = true
    @AppStorage(NotifyOnCompletion.supportsKey) private var supported = false
    private let computerNotifications: () -> ComputerNotifications

    init(@ViewBuilder computerNotifications: @escaping () -> ComputerNotifications) {
        self.computerNotifications = computerNotifications
    }

    var body: some View {
        if supported {
            Section {
                Toggle("Notify when a reply is ready", isOn: $enabled)
                    .accessibilityIdentifier("push.notifyOnCompletion")
                    .onChange(of: enabled) { _, _ in PushNotifications.shared.notifyOnCompletionChanged() }
            } header: {
                Text("Notifications")
            } footer: {
                Text("Turn off to get alerts only when a conversation needs you: approvals, questions, plans and errors.")
            }
            .listRowBackground(Theme.surface)
            Section {
                computerNotifications()
            } footer: {
                Text("Off by default. Choose which computers you want to hear about.")
            }
            .listRowBackground(Theme.surface)
        } else {
            Section {
                computerNotifications()
            } header: {
                Text("Notifications")
            } footer: {
                Text("Off by default. Choose which computers you want to hear about.")
            }
            .listRowBackground(Theme.surface)
        }
    }
}
