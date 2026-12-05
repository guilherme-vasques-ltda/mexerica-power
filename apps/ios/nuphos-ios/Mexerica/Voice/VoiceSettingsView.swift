import SwiftUI

/// Settings -> Voice, listed only when the server offers voice.
/// The offer is loaded by `mexericaVoiceOffer()` on the section that holds this link.
struct VoiceSettingsLink: View {
    @Environment(AuthSession.self) private var session

    var body: some View {
        if let voice = VoiceOffer.shared.capabilities(for: session.token, consent: session.aiConsentAccepted) {
            NavigationLink {
                VoiceSettingsView(voice: voice)
            } label: {
                Label { Text("Voice") } icon: { Image(systemName: "waveform") }
            }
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
