import SwiftUI

/// "Confirm this device" (MEP-658), under another enrolled device this iPhone has not confirmed: until the
/// person compares the code on both screens, new items are not locked for it.
struct ConfirmVaultDeviceRow: View {
    let onConfirm: () -> Void

    var body: some View {
        HStack(spacing: 8) {
            Text("Not confirmed on this device").font(.system(size: 13)).foregroundStyle(Theme.brandText)
            Spacer(minLength: 0)
            Button("Confirm…", action: onConfirm).buttonStyle(.bordered).controlSize(.small)
                .accessibilityIdentifier("vault-confirm-device")
        }
    }
}
