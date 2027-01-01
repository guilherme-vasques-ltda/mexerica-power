import SwiftUI

extension EnvironmentValues {
    /// A page reached by searching shows everything it holds.
    @Entry var settingsWhole = false
}

/// Settings starts in Simple. The mode only shows or hides: nothing changes place or value.
enum SettingsMode {
    static let key = "mexerica.settings.complete"
}

/// Settings most people never change. In Simple they wait behind one button at the end of the page.
struct MoreSettings<Content: View>: View {
    @AppStorage(SettingsMode.key) private var complete = false
    @Environment(\.settingsWhole) private var whole
    @State private var shown = false
    @ViewBuilder let content: Content

    var body: some View {
        if complete || whole || shown {
            content
        } else {
            Section {
                Button { shown = true } label: {
                    HStack(spacing: 8) {
                        Text("Show more options")
                        LucideIcon("chevron-down", size: 16)
                    }
                    .foregroundStyle(Theme.muted)
                    .frame(minHeight: 44)
                }
                .accessibilityIdentifier("settings.more")
            }
            .listRowBackground(Color.clear)
        }
    }
}

/// Simple or Complete, at the end of the list.
struct SettingsModePicker: View {
    @AppStorage(SettingsMode.key) private var complete = false

    var body: some View {
        Section {
            Picker("How much Settings shows", selection: $complete) {
                Text("settings.mode.simple").tag(false)
                Text("settings.mode.complete").tag(true)
            }
            .pickerStyle(.segmented)
            .listRowInsets(EdgeInsets())
            .accessibilityIdentifier("settings.mode")
        } footer: {
            Text(complete ? "Everything in view. Nothing changes place." : "Only what most people use.")
        }
        .listRowBackground(Color.clear)
    }
}
