import SwiftUI

/// Linking a number: on a phone the code is the usual way; the QR is there for linking from another phone.
/// The code and the QR stay on screen only, never in a log.
struct MexericaWhatsappPairing: View {
    let model: MexericaWhatsappModel
    @State private var phone = ""
    private typealias T = MexericaWhatsappText

    var body: some View {
        Section {
            if model.offersCode {
                TextField(T.phoneLabel, text: $phone)
                    .keyboardType(.phonePad)
                    .textContentType(.telephoneNumber)
                    .accessibilityIdentifier("whatsapp-phone")
                Button(T.getCode) { Task { await model.requestCode(phone: phone) } }
                    .disabled(MexericaWhatsapp.phoneDigits(phone) == nil)
                    .accessibilityIdentifier("whatsapp-get-code")
                if let code = model.code {
                    Text(code)
                        .font(.system(.title, design: .monospaced, weight: .semibold))
                        .textSelection(.enabled)
                        .frame(maxWidth: .infinity)
                        .accessibilityIdentifier("whatsapp-code")
                    Text(T.codeSteps).font(.subheadline).foregroundStyle(Theme.muted)
                }
            }
            if model.offersQR {
                if model.showingQR {
                    if let qr = model.qr, let image = TwoFactorView.qrCode(qr) {
                        Image(uiImage: image).interpolation(.none).resizable().scaledToFit()
                            .frame(maxWidth: 240).frame(maxWidth: .infinity)
                            .accessibilityIdentifier("whatsapp-qr")
                    } else {
                        HStack(spacing: 8) { ProgressView(); Text(T.waitingQR).foregroundStyle(Theme.muted) }
                    }
                    Text(T.qrSteps).font(.subheadline).foregroundStyle(Theme.muted)
                } else {
                    Button(T.showQR) { Task { await model.requestQR() } }
                }
            }
            if model.number?.state == "pairing" {
                Button(T.cancelLink, role: .destructive) { Task { await model.disconnect() } }
            }
        } header: { Text(T.linkTitle) } footer: {
            if model.offersCode { Text(T.phoneHint) }
        }
        .listRowBackground(Theme.surface)
    }
}
