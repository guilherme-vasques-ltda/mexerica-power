import SwiftUI

/// The rows of one saved key: its last four characters and state, the last test, test and remove,
/// and the field to paste, save or replace it. Shared by the voice keys and the transcription key.
struct VoiceKeyRows: View {
    let saved: VoiceKey?
    let tested: VoiceKeyTest?
    let testing: Bool
    let busy: Bool
    @Binding var draft: String
    let onTest: () -> Void
    let onRemove: () -> Void
    let onSave: (String) -> Void

    var body: some View {
        if let saved {
            Text(saved.working ? "Key ending in \(saved.last4)" : "Key ending in \(saved.last4) stopped working")
                .foregroundStyle(saved.working ? Theme.body : Theme.attention)
            if let tested {
                Text(tested.text).foregroundStyle(tested.ok ? Theme.success : Theme.attention)
            }
            HStack {
                Button(testing ? "Testing…" : "Test", action: onTest)
                    .disabled(busy)
                Spacer()
                Button("Remove", role: .destructive, action: onRemove)
                    .disabled(busy)
            }
            .buttonStyle(.borderless)
        } else {
            Text("No key").foregroundStyle(.secondary)
        }
        SecureField(saved == nil ? "Paste a key" : "Replace the key", text: $draft)
            #if os(iOS)
            .textInputAutocapitalization(.never)
            #endif
            .autocorrectionDisabled()
            .privacySensitive()
        Button("Save") {
            let key = draft.trimmingCharacters(in: .whitespacesAndNewlines)
            draft = ""
            onSave(key)
        }
        .disabled(busy || draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
    }
}
