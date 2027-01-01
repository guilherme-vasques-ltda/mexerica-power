import SwiftUI

/// Over the composer of a chat shown from this device while it cannot be read: what is missing there.
struct KeptChatNote: View {
    let shown: Bool

    var body: some View {
        if shown {
            Text("Steps, images and files appear when Mexerica connects.")
                .font(Theme.Text.micro)
                .foregroundStyle(Theme.muted)
                .multilineTextAlignment(.center)
                .frame(maxWidth: .infinity)
                .padding(.horizontal, 16)
                .padding(.bottom, 6)
                .accessibilityIdentifier("chat.kept.note")
        }
    }
}
