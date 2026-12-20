import SwiftUI

struct ComposerSendKeySettingsSection: View {
    @AppStorage(ComposerSendKeyMode.storageKey) private var modeRaw = ComposerSendKeyMode.enterToSend.rawValue

    var body: some View {
        Section {
            Toggle("Enter starts a new line", isOn: newlineBinding)
                .accessibilityIdentifier("composer.sendKey.newline")
        } header: {
            Text("Physical keyboard")
        } footer: {
            Text("Send with ⌘ Return. During a reply, the message waits its turn.")
        }
        .listRowBackground(Theme.surface)
    }

    private var newlineBinding: Binding<Bool> {
        Binding(
            get: { ComposerSendKeyMode.read(modeRaw) == .enterForNewline },
            set: { modeRaw = ($0 ? ComposerSendKeyMode.enterForNewline : .enterToSend).rawValue }
        )
    }
}
