import SwiftUI

/// What the bot does with its number, and the two transcription switches when the server has them.
/// Only values both this app and the server know are offered.
struct MexericaWhatsappSettingsSection: View {
    let model: MexericaWhatsappModel
    let number: MexericaWhatsapp.Number
    private typealias T = MexericaWhatsappText
    private static let intervals = [15, 30, 60, 120, 240, 720, 1440]

    var body: some View {
        if let offer = model.capabilities {
            let settings = number.settings
            Section(T.settingsTitle) {
                picker(T.wakeLabel, settings.wake, MexericaWhatsapp.offered(offer.wake, known: ["on-demand", "each-message", "interval"]),
                       label: T.wake) { ["wake": $0] }
                if settings.wake == "interval" {
                    let options = Self.intervals.filter(offer.intervalMinutes.contains)
                    Picker(T.wakeLabel, selection: binding(settings.intervalMinutes) { ["intervalMinutes": $0] }) {
                        ForEach(options.contains(settings.intervalMinutes) ? options : options + [settings.intervalMinutes], id: \.self) {
                            Text(T.every($0)).tag($0)
                        }
                    }.labelsHidden()
                }
                picker(T.powerLabel, settings.power, MexericaWhatsapp.offered(offer.power, known: ["view", "reply-direct", "reply-groups"]),
                       label: T.power) { ["power": $0] }
                if settings.power != "view" {
                    picker(T.sendLabel, settings.sendMode, MexericaWhatsapp.offered(offer.sendModes, known: ["ask", "auto"]),
                           label: T.send) { ["sendMode": $0] }
                }
                if let days = settings.retentionDays, !offer.retentionDays.isEmpty {
                    Picker(T.retentionLabel, selection: binding(days) { ["retentionDays": $0] }) {
                        ForEach(offer.retentionDays, id: \.self) { Text(T.days($0)).tag($0) }
                    }
                }
            }
            .listRowBackground(Theme.surface)
        }
        if let transcription = model.transcription {
            Section {
                Toggle(T.transcribeAudio, isOn: Binding(get: { transcription.audio }, set: { on in
                    Task { await model.setTranscription(audio: on, video: transcription.video) }
                })).accessibilityIdentifier("whatsapp-transcribe-audio")
                Toggle(T.transcribeVideo, isOn: Binding(get: { transcription.video }, set: { on in
                    Task { await model.setTranscription(audio: transcription.audio, video: on) }
                })).accessibilityIdentifier("whatsapp-transcribe-video")
                if !transcription.ready && (transcription.audio || transcription.video) {
                    Text(T.transcriptionNotReady).font(Theme.Text.caption).foregroundStyle(Theme.muted)
                }
            } header: { Text(T.transcriptionTitle) } footer: { Text(T.transcriptionFooter) }
            .listRowBackground(Theme.surface)
        }
    }

    private func picker(_ title: String, _ value: String, _ options: [String], label: @escaping (String) -> String,
                        patch: @escaping (String) -> [String: Any]) -> some View {
        Picker(title, selection: binding(value, patch)) {
            ForEach(options, id: \.self) { Text(label($0)).tag($0) }
        }
    }

    private func binding<V: Equatable>(_ value: V, _ patch: @escaping (V) -> [String: Any]) -> Binding<V> {
        Binding(get: { value }, set: { new in
            guard new != value else { return }
            Task { await model.save(patch(new)) }
        })
    }
}
