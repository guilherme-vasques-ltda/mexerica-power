import SwiftUI

/// What the bot does with its number, and the two transcription switches when the server has them.
/// Only values both this app and the server know are offered.
struct MexericaWhatsappSettingsSection: View {
    let model: MexericaWhatsappModel
    let number: MexericaWhatsapp.Number
    private typealias T = MexericaWhatsappText

    var body: some View {
        if let offer = model.capabilities {
            let settings = number.settings
            Section(T.settingsTitle) {
                picker(T.wakeLabel, settings.wake, MexericaWhatsapp.offered(offer.wake, known: ["on-demand", "each-message", "interval"]),
                       label: T.wake) { ["wake": $0] }
                if settings.wake == "interval" {
                    IntervalField(model: model, minutes: settings.intervalMinutes)
                }
                picker(T.powerLabel, settings.power, MexericaWhatsapp.offered(offer.power, known: ["view", "reply-direct", "reply-groups"]),
                       label: T.power) { ["power": $0] }
                if settings.power != "view" {
                    picker(T.sendLabel, settings.sendMode, MexericaWhatsapp.offered(offer.sendModes, known: ["ask", "auto"]),
                           label: T.send) { ["sendMode": $0] }
                }
                if let days = settings.retentionDays, !offer.retentionDays.isEmpty {
                    Picker(T.retentionLabel, selection: binding(settings.retentionChosen ? days : 0) { ["retentionDays": $0] }) {
                        if !settings.retentionChosen { Text(T.retentionUnset).tag(0) }
                        ForEach(offer.retentionDays, id: \.self) { Text(T.days($0)).tag($0) }
                    }
                    if offer.host {
                        Text(settings.retentionChosen ? T.retentionHint : T.retentionUnsetHint).font(Theme.Text.caption).foregroundStyle(Theme.muted)
                    }
                }
            }
            .listRowBackground(Theme.surface)
        }
        if let transcription = model.transcription, let offer = model.transcriptionOffer {
            Section {
                if offer.media.contains("audio") {
                    toggle(T.transcribeAudio, T.transcribeAudioHint, transcription.audio, "audio", ready: transcription.ready)
                }
                if offer.media.contains("video") {
                    toggle(T.transcribeVideo, T.transcribeVideoHint, transcription.video, "video", ready: transcription.ready)
                }
                let contacts = MexericaWhatsapp.offered(offer.contacts, known: ["marked", "all"])
                if !contacts.isEmpty {
                    Picker(T.transcribeFrom, selection: binding(transcription.contacts) { ["contacts": $0] } save: { patch in
                        Task { await model.setTranscription(patch) }
                    }) { ForEach(contacts, id: \.self) { Text(T.contacts($0)).tag($0) } }
                    .disabled(!transcription.ready)
                }
                if !transcription.ready {
                    Text(T.transcriptionNotReady).font(Theme.Text.caption).foregroundStyle(Theme.attention)
                } else if transcription.pending {
                    Text(T.transcriptionPending).font(Theme.Text.caption).foregroundStyle(Theme.muted)
                }
            } header: { Text(T.transcriptionTitle) } footer: { Text(T.transcriptionPrivacy) }
            .listRowBackground(Theme.surface)
        } else if model.transcriptionFailed {
            Section {
                Text(T.transcriptionFailed).foregroundStyle(Theme.attention)
                Button(String(localized: "Try again")) { Task { await model.loadTranscription() } }
            } header: { Text(T.transcriptionTitle) }
            .listRowBackground(Theme.surface)
        }
    }

    private func toggle(_ title: String, _ hint: String, _ on: Bool, _ media: String, ready: Bool) -> some View {
        Toggle(isOn: Binding(get: { on }, set: { value in Task { await model.setTranscription([media: value]) } })) {
            VStack(alignment: .leading, spacing: 2) {
                Text(title)
                Text(hint).font(Theme.Text.caption).foregroundStyle(Theme.muted)
            }
        }
        .disabled(!ready && !on)
        .accessibilityIdentifier("whatsapp-transcribe-\(media)")
    }

    private func picker(_ title: String, _ value: String, _ options: [String], label: @escaping (String) -> String,
                        patch: @escaping (String) -> [String: Any]) -> some View {
        Picker(title, selection: binding(value, patch)) {
            ForEach(options, id: \.self) { Text(label($0)).tag($0) }
        }
    }

    private func binding<V: Equatable>(_ value: V, _ patch: @escaping (V) -> [String: Any],
                                       save: ((([String: Any]) -> Void))? = nil) -> Binding<V> {
        Binding(get: { value }, set: { new in
            guard new != value else { return }
            if let save { save(patch(new)) } else { Task { await model.save(patch(new)) } }
        })
    }
}

/// Any whole number of minutes in the server's range, like Desktop; saved when the field loses focus.
private struct IntervalField: View {
    let model: MexericaWhatsappModel
    let minutes: Int
    @State private var text = ""
    @FocusState private var focused: Bool

    var body: some View {
        LabeledContent(MexericaWhatsappText.intervalLabel) {
            TextField(MexericaWhatsappText.intervalLabel, text: $text)
                .keyboardType(.numberPad).multilineTextAlignment(.trailing).focused($focused)
                .accessibilityIdentifier("whatsapp-interval")
        }
        .onAppear { text = String(minutes) }
        .onChange(of: minutes) { text = String(minutes) }
        .onChange(of: focused) {
            guard !focused else { return }
            Task {
                await model.saveInterval(text)
                text = String(model.number?.settings.intervalMinutes ?? minutes)
            }
        }
        .toolbar { ToolbarItemGroup(placement: .keyboard) { Spacer(); Button(String(localized: "Done")) { focused = false } } }
    }
}
