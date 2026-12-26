import SwiftUI

/// The first option is already visible inside the empty editor.
struct AcceptSuggestionButton: View {
    let text: String
    var onUse: () -> Void

    var body: some View {
        Button(action: onUse) {
            Text("Use")
                .font(Theme.Text.label.weight(.medium)).foregroundStyle(Theme.body)
                .padding(.horizontal, 12).padding(.vertical, 8)
                .background(Theme.sunken, in: Capsule())
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Use suggestion: \(text)")
    }
}

/// The suggested next message above the composer: Use, Dismiss and the options menu. Hiding is per device;
/// generation changes only after the server confirms, and only for whoever manages it.
struct NextPromptBar: View {
    let offer: NextPromptOffer?
    let capability: NextPromptCapability?
    let idle: Bool
    let account: String?
    var onAct: (NextPromptOffer, Bool) -> Bool
    var setGeneration: ((Bool) async throws -> Bool)?
    @State private var saving = false
    @State private var failed = false

    private var manages: Bool { capability?.mayChangeGeneration == true && setGeneration != nil }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            if let offer {
                HStack(spacing: 0) {
                    AcceptSuggestionButton(text: offer.text) { _ = onAct(offer, true) }
                        .padding(.leading, 16)
                    Spacer(minLength: 8)
                    Button {
                        if onAct(offer, false) { announce("Suggestion dismissed.") }
                    } label: {
                        LucideIcon("x").font(Theme.Text.micro.weight(.bold)).foregroundStyle(Theme.muted)
                            .frame(width: 44, height: 44).contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Dismiss")
                    menu.padding(.trailing, 8)
                }
            } else if manages, capability?.generationEnabled == false, idle {
                HStack {
                    Text("Next-message suggestions are off in this Task.").font(Theme.Text.label).foregroundStyle(Theme.muted)
                    Spacer(minLength: 8)
                    Button(LocalizedStringKey(saving ? "Saving…" : "Turn on")) { generate(true) }.disabled(saving)
                }
                .padding(.horizontal, 16).padding(.bottom, 6)
            }
            if failed {
                Text("Could not change suggestions for this Task. Try again.")
                    .font(Theme.Text.label).foregroundStyle(.red)
                    .padding(.horizontal, 16).padding(.bottom, 6)
            }
        }
    }

    private var menu: some View {
        Menu {
            Toggle("Show on this device", isOn: Binding(get: { true }, set: { show in
                guard !show, let account else { return }
                NextPromptPreference.shared.setShows(false, account: account)
                announce("Suggestions hidden on this device. You can show them again in Settings.")
            }))
            if manages {
                Toggle(LocalizedStringKey(saving ? "Saving…" : "Generate in this Task"), isOn: Binding(
                    get: { capability?.generationEnabled == true }, set: { generate($0) }
                ))
                .disabled(saving)
            }
            Section {
                Text("Hiding only affects you on this device. It does not change what others see or reduce AI use.")
                if manages { Text("Turning off generation stops new suggestions for everyone in this Task.") }
            }
        } label: {
            LucideIcon("slider.horizontal.3").font(Theme.Text.label).foregroundStyle(Theme.muted)
                .frame(width: 44, height: 44).contentShape(Rectangle())
        }
        .accessibilityLabel("Suggestion options")
    }

    private func generate(_ enabled: Bool) {
        guard !saving, let setGeneration else { return }
        saving = true
        failed = false
        Task {
            let done = (try? await setGeneration(enabled)) ?? false
            saving = false
            failed = !done
            if done { announce(enabled ? "Suggestions turned on for this Task." : "Suggestions turned off for this Task.") }
        }
    }

    private func announce(_ key: String.LocalizationValue) {
        AccessibilityNotification.Announcement(String(localized: key)).post()
    }
}

/// Settings -> Conversations: show or hide the suggestion on this device, for the signed-in account.
struct NextPromptSetting: View {
    let account: String?

    var body: some View {
        if let account {
            Section {
                Toggle("Show the suggested next message in Tasks on this device.", isOn: Binding(
                    get: { NextPromptPreference.shared.shows(account: account) },
                    set: { NextPromptPreference.shared.setShows($0, account: account) }
                ))
            } header: {
                Text("Suggested next message")
            } footer: {
                VStack(alignment: .leading, spacing: 6) {
                    Text("Press Space to accept a suggestion in the empty message box.")
                    Text("Hiding only affects you on this device. It does not change what others see or reduce AI use.")
                }
            }
            .listRowBackground(Theme.surface)
        }
    }
}
