import SwiftUI

/// The bot's WhatsApp, as Desktop's screen has it: the risk notice, linking, the number's state, what
/// the bot does with it, transcription, the contacts that wake it, why the last turn did not run, and disconnecting.
struct MexericaWhatsappScreen: View {
    @Bindable var model: MexericaWhatsappModel
    let contacts: MexericaWhatsappContacts?
    @State private var confirmDisconnect = false
    private typealias T = MexericaWhatsappText

    var body: some View {
        List {
            if model.phase == .failed {
                Section {
                    Button(String(localized: "Try again")) { Task { await model.load() } }
                }.listRowBackground(Theme.surface)
            }
            if let number = model.number {
                if let refusal = number.turnRefusal {
                    Section {
                        Label { VStack(alignment: .leading, spacing: 4) {
                            Text(T.refusalTitle).font(.system(.subheadline, weight: .semibold))
                            Text(T.refusal(refusal.reason)).font(.subheadline)
                        } } icon: { LucideIcon("triangle-alert", size: 16) }
                        .foregroundStyle(Theme.attention)
                        .accessibilityIdentifier("whatsapp-turn-refusal")
                    }.listRowBackground(Theme.surface)
                }
                status(number)
                if !number.riskAccepted { risk } else {
                    if !number.linked { MexericaWhatsappPairing(model: model) }
                    MexericaWhatsappSettingsSection(model: model, number: number)
                    if showsContacts, let contacts {
                        MexericaWhatsappContactsSection(contacts: contacts)
                    }
                }
                if number.state != "off" { disconnect }
            }
            if model.error != nil || model.notice != nil {
                Section {
                    if let error = model.error { Text(error).foregroundStyle(Theme.attention) }
                    if let notice = model.notice { Text(notice).foregroundStyle(Theme.muted) }
                }.listRowBackground(Theme.surface)
            }
        }
        .scrollContentBackground(.hidden)
        .background(Theme.canvas)
        .navigationTitle(T.title)
        .disabled(model.busy)
        .task(id: showsContacts) { if showsContacts { await contacts?.load() } }
        .task {
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(60))
                await model.refresh()
            }
        }
        .onAppear { model.follow() }
        .onDisappear { model.stop() }
    }

    private var showsContacts: Bool {
        model.number?.riskAccepted == true && model.capabilities?.inbox == true
    }

    private func status(_ number: MexericaWhatsapp.Number) -> some View {
        Section {
            LabeledContent(T.state(number.state)) {
                if let masked = number.maskedNumber { Text(masked).monospacedDigit() }
            }
            if let at = number.pairedAt, number.linked {
                Text(T.pairedSince(at.formatted(date: .abbreviated, time: .omitted))).foregroundStyle(Theme.muted)
            }
        } footer: { Text(T.unofficial) }
        .listRowBackground(Theme.surface)
    }

    private var risk: some View {
        Section {
            Text(T.riskTitle).font(.headline)
            Text(T.riskBody).font(.subheadline)
            if model.noticeReadable {
                Button(T.riskAccept) { Task { await model.acceptRisk() } }
                    .accessibilityIdentifier("whatsapp-accept-risk")
            } else {
                Text(T.riskNewer).foregroundStyle(Theme.attention)
            }
        }
        .listRowBackground(Theme.surface)
    }

    private var disconnect: some View {
        Section {
            Button(T.disconnect, role: .destructive) { confirmDisconnect = true }
                .accessibilityIdentifier("whatsapp-disconnect")
                .confirmationDialog(T.disconnectConfirm, isPresented: $confirmDisconnect, titleVisibility: .visible) {
                    Button(T.disconnect, role: .destructive) { Task { await model.disconnect() } }
                } message: { Text(T.disconnectBody) }
            if model.canForget {
                Button(T.forget, role: .destructive) { Task { await model.disconnect(local: true) } }
                Text(T.forgetHint).font(Theme.Text.caption).foregroundStyle(Theme.muted)
            }
        }
        .listRowBackground(Theme.surface)
    }
}
