import SwiftUI

/// The person's pick for dictation, saved per account so a paid provider one person picked is never used for another.
enum VoiceToText {
    private static let savedKey = "mexerica.voice.voiceToText"

    static func chosen(for userID: String?) -> String {
        guard let userID, !userID.isEmpty else { return VoiceToTextChoice.server }
        return UserDefaults.standard.string(forKey: "\(savedKey).\(userID)") ?? VoiceToTextChoice.server
    }

    static func choose(_ provider: String, for userID: String?) {
        guard let userID, !userID.isEmpty else { return }
        UserDefaults.standard.set(provider, forKey: "\(savedKey).\(userID)")
    }

    /// The text from the chosen provider, or nil to keep the server's own dictation.
    /// The recording is sent once and never kept.
    static func transcribe(_ file: URL, token: String, prompt: String) async throws -> String? {
        guard let provider = await VoiceOffer.shared.dictationProvider(for: token) else { return nil }
        return try await VoiceAPI.transcribe(try Data(contentsOf: file), provider: provider, prompt: prompt, token: token)
    }
}

struct VoiceToTextPicker: View {
    let voice: VoiceCapabilities
    let keys: [VoiceKey]
    let userID: String?
    @State private var saved: String?

    var body: some View {
        let usable = voice.stt.filter { provider in keys.contains { $0.provider == provider && $0.working } }
        let current = saved ?? VoiceToText.chosen(for: userID)
        let shown = usable.contains(current) ? current : VoiceToTextChoice.server
        Section {
            Picker("Voice to text", selection: Binding(get: { shown }, set: { value in
                VoiceToText.choose(value, for: userID)
                saved = value
            })) {
                Text("Standard dictation").tag(VoiceToTextChoice.server)
                ForEach(usable, id: \.self) { provider in
                    Text(VoiceKey.names[provider] ?? provider).tag(provider)
                }
            }
        } footer: {
            Text("Used by the microphone in the message box. A provider is billed to your key and gets the recording through this server, which keeps nothing.")
        }
    }
}
