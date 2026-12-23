import SwiftUI

/// Account sheet: "Do not disturb", with an end. Hidden while the server does not offer it.
struct NoticeSilenceSection: View {
    let model: NoticeSilenceModel
    let send: NoticeSilenceModel.Send

    var body: some View {
        if model.silence != nil || model.failure == .load {
            Section {
                if let silence = model.silence {
                    if silence == .off { pause } else { paused(silence) }
                    if model.failure == .save {
                        Text("Could not save the setting").foregroundStyle(.red)
                    }
                } else {
                    Text("Could not load this setting.").foregroundStyle(Theme.muted)
                    Button("Try again") { Task { await model.load(send: send) } }
                }
            } header: {
                Text("Do not disturb")
            } footer: {
                Text("You still hear when a Bot needs your answer and about your account security. Nothing is erased.")
            }
            .listRowBackground(Theme.surface)
        }
    }

    private var pause: some View {
        Menu {
            Button("1 hour") { choose(.oneHour) }
            Button("2 hours") { choose(.twoHours) }
            if let morning = NoticeSilence.morning(after: .now, calendar: ClockPreference.shared.deviceCalendar) {
                Button("Until \(Snooze.returnTime(morning))") { choose(.morning) }
            }
            Divider()
            Button("Until I turn it off") { choose(.manual) }
        } label: {
            // A menu answers only on its label, so the label fills the row.
            Text("Pause alerts")
                .frame(maxWidth: .infinity, minHeight: 52, alignment: .leading)
                .contentShape(Rectangle())
        }
        .listRowInsets(EdgeInsets(top: 0, leading: 20, bottom: 0, trailing: 20))
        .disabled(model.saving)
        .accessibilityIdentifier("notices.pause")
    }

    @ViewBuilder
    private func paused(_ silence: NoticeSilence) -> some View {
        Text(verbatim: Self.status(silence))
            .accessibilityIdentifier("notices.paused")
            .task(id: silence) {
                guard case .until(let end) = silence else { return }
                try? await Task.sleep(for: .seconds(max(0, end.timeIntervalSinceNow) + 0.05))
                if !Task.isCancelled { model.refresh() }
            }
        Button("Resume alerts now") { choose(.off) }
            .disabled(model.saving)
            .accessibilityIdentifier("notices.resume")
    }

    private func choose(_ choice: NoticeSilence.Choice) {
        Task {
            guard let saved = await model.choose(choice, send: send) else {
                if model.failure == .save {
                    AccessibilityNotification.Announcement(String(localized: "Could not save the setting")).post()
                }
                return
            }
            AccessibilityNotification.Announcement(Self.status(saved)).post()
        }
    }

    private static func status(_ silence: NoticeSilence) -> String {
        switch silence {
        case .off: String(localized: "Alerts are back on.")
        case .byHand: String(localized: "Paused until you turn alerts back on.")
        case .until(let end): String(localized: "Paused until \(Snooze.returnTime(end)).")
        }
    }
}
