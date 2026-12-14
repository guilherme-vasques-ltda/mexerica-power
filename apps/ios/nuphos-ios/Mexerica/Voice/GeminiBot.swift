import SwiftUI

/// Before the first Gemini call: the person says whether it may reach their Bot. Neither answer is picked
/// beforehand; either one is kept and the call starts, and "Not now" keeps the call that only talks.
struct GeminiBotSheet: View {
    let answer: (Bool) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("Let your Bot join Gemini calls?")
                .font(.title3.weight(.semibold))
                .foregroundStyle(Theme.heading)
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    Text(LiveCallModel.geminiBotText)
                        .foregroundStyle(Theme.body)
                    Text("You can change this in Settings > Voice.")
                        .font(.footnote)
                        .foregroundStyle(Theme.muted)
                }
            }
            Button { answer(true) } label: {
                Text("Allow and call").frame(maxWidth: .infinity)
            }
            .buttonStyle(.bordered)
            Button { answer(false) } label: {
                Text("Not now").frame(maxWidth: .infinity)
            }
            .buttonStyle(.bordered)
        }
        .padding(24)
        .presentationDetents([.medium, .large])
    }
}

/// Settings -> Voice -> Live calls, under Google's terms: whether Gemini calls may reach the Bot, and the button
/// to change it. Shown only for the choice this app can show; a read that failed shows nothing.
struct GeminiBotRows: View {
    @Environment(AuthSession.self) private var session
    /// The choice as the settings read it; nil shows nothing.
    @Binding var choice: GeminiBotChoice?
    @State private var saving = false
    @State private var failure: String?

    var body: some View {
        if let choice, choice.version == LiveCallModel.geminiBotVersion {
            VStack(alignment: .leading, spacing: 6) {
                Text("Your Bot in Gemini calls")
                Text(LiveCallModel.geminiBotText).font(.footnote).foregroundStyle(.secondary)
                Text(choice.allowed ? "You allowed this." : "Not allowed: Gemini calls only talk.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
            Button(choice.allowed ? "Stop allowing" : "Allow") { choose(!choice.allowed) }
                .disabled(saving)
            if let failure { Text(failure).foregroundStyle(Theme.attention) }
        }
    }

    private func choose(_ allowed: Bool) {
        guard let token = session.token, !saving else { return }
        saving = true
        failure = nil
        Task {
            defer { saving = false }
            do {
                choice = try await LiveCallAPI.chooseGeminiBot(allowed: allowed, token: token)
            } catch {
                failure = String(localized: "Could not save your choice")
                if let kept = try? await LiveCallAPI.geminiBot(token: token) { choice = kept }
            }
        }
    }
}
