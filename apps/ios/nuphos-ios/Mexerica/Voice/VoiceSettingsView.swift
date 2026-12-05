import SwiftUI

/// Settings -> Voice, listed only when the server offers voice.
struct VoiceSettingsLink: View {
    @Environment(AuthSession.self) private var session
    @State private var voice: VoiceCapabilities?

    var body: some View {
        Group {
            if let voice {
                NavigationLink {
                    VoiceSettingsView(voice: voice)
                } label: {
                    Label { Text("Voice") } icon: { Image(systemName: "waveform") }
                }
            }
        }
        .task(id: "\(session.token ?? "")|\(session.aiConsentAccepted)") {
            guard let token = session.token, session.aiConsentAccepted else { voice = nil; return }
            voice = try? await VoiceAPI.capabilities(token: token)
        }
    }
}

struct VoiceSettingsView: View {
    let voice: VoiceCapabilities

    var body: some View {
        List {
            Section {
                Text("Calls end after \(max(1, voice.maxCallSeconds / 60)) min, or after \(voice.silenceSeconds) s of silence.")
                    .foregroundStyle(.secondary)
            } footer: {
                Text("Talk with your Bots and hear their replies. Audio goes straight from this device to the voice provider and is never stored by Mexerica; only the text joins the conversation.")
            }
            .listRowBackground(Theme.surface)
        }
        .scrollContentBackground(.hidden)
        .background(Theme.canvas)
        .navigationTitle("Voice")
    }
}
