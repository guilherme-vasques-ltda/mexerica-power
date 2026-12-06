import SwiftUI

/// How the composer starts a live call; set only on a chat that can take one.
struct LiveCallEntry {
    let start: () -> Void
}

extension EnvironmentValues {
    @Entry var mexericaLiveCall: LiveCallEntry?
}

extension View {
    /// Offers a live call with this chat's Bot when the server announces its relay and the person has a working
    /// key; the call screen covers the chat and the call ends when it closes.
    func mexericaLiveCall(_ chat: ChatSession) -> some View { modifier(LiveCallHost(chat: chat)) }
}

private struct LiveCallHost: ViewModifier {
    @Environment(AuthSession.self) private var auth
    let chat: ChatSession
    @State private var call: LiveCall?

    func body(content: Content) -> some View {
        #if os(iOS) && !NUPHOS_SHARE_EXTENSION
        let offer = VoiceOffer.shared.capabilities(for: auth.token, consent: auth.aiConsentAccepted)
        let providers = LiveCallModel.providers(offer: offer, keys: VoiceOffer.shared.keys(for: auth.token, consent: auth.aiConsentAccepted))
        let canWrite = chat.loaded && !chat.readOnly && !chat.fromDevice && chat.loadError == nil
        let userID = auth.user?.id
        content
            .environment(\.mexericaLiveCall, providers.isEmpty || !canWrite ? nil : LiveCallEntry {
                guard call == nil, let token = auth.token,
                      let provider = LiveCallChoice.provider(for: userID, offered: providers) else { return }
                let silence = LiveCallModel.silence(saved: LiveCallChoice.silence(for: userID), offer: offer?.relay)
                call = LiveCall(chat: chat, token: token, provider: provider, userID: userID, silenceSeconds: silence)
            })
            .task(id: "\(auth.token ?? "")|\(auth.aiConsentAccepted)") {
                await VoiceOffer.shared.refresh(token: auth.token, consent: auth.aiConsentAccepted)
            }
            .fullScreenCover(item: $call) { call in
                LiveCallScreen(call: call)
            }
        #else
        content
        #endif
    }
}

/// The phone button beside the microphone, only where a live call is offered.
struct LiveCallComposerButton: View {
    @Environment(\.mexericaLiveCall) private var entry

    var body: some View {
        if let entry {
            Button(action: entry.start) {
                Image(systemName: "phone")
                    .font(.system(size: 16, weight: .medium))
                    .frame(width: 34, height: 34)
                    .foregroundStyle(Theme.body)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Call the Bot")
        }
    }
}

#if os(iOS) && !NUPHOS_SHARE_EXTENSION
struct LiveCallScreen: View {
    let call: LiveCall
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        VStack(spacing: 20) {
            Spacer()
            AgentAvatar(agentId: call.chat.sessionId, runtime: call.chat.agentRuntime, size: 112, showBadge: false)
            Text(call.chat.title)
                .font(.title2.weight(.semibold))
                .foregroundStyle(Theme.heading)
                .multilineTextAlignment(.center)
                .lineLimit(2)
            Text(status)
                .font(.body)
                .foregroundStyle(call.failure == nil ? Theme.body : Theme.attention)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 32)
                .accessibilityAddTraits(.updatesFrequently)
            if let ending = call.state.ending {
                Text(ending)
                    .font(.footnote.weight(.medium))
                    .foregroundStyle(Theme.attention)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 32)
            }
            if call.allowByVoice {
                Text("Say \"allow\" to let the Bot do it once, or approve it in the chat.")
                    .font(.footnote)
                    .foregroundStyle(Theme.muted)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 32)
            }
            Spacer()
            HStack(spacing: 48) {
                if call.shown != .ended {
                    Button(action: call.toggleMute) {
                        Image(systemName: call.muted ? "mic.slash.fill" : "mic.fill")
                            .font(.system(size: 24, weight: .medium))
                            .frame(width: 72, height: 72)
                            .foregroundStyle(call.muted ? Theme.canvas : Theme.heading)
                            .background(call.muted ? Theme.heading : Theme.sunken, in: Circle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(call.muted ? Text("Unmute") : Text("Mute"))
                }
                Button {
                    call.hangUp()
                    dismiss()
                } label: {
                    Image(systemName: "phone.down.fill")
                        .font(.system(size: 26, weight: .semibold))
                        .frame(width: 72, height: 72)
                        .foregroundStyle(.white)
                        .background(Color.red, in: Circle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(call.shown == .ended ? Text("Close") : Text("Hang up"))
            }
            .padding(.bottom, 48)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Theme.canvas)
        .sheet(isPresented: Binding(get: { call.needsTerms }, set: { _ in })) {
            GeminiTermsSheet(accept: call.acceptTerms, decline: { call.hangUp(); dismiss() })
                .interactiveDismissDisabled()
        }
        .onAppear {
            call.start()
            UIApplication.shared.isIdleTimerDisabled = true
        }
        .onDisappear {
            call.hangUp()
            UIApplication.shared.isIdleTimerDisabled = false
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .background { call.hangUp() }
        }
        .onChange(of: call.shown) { _, shown in
            if shown == .ended, call.failure == nil { dismiss() }
        }
    }

    private var status: String {
        switch call.shown {
        case .connecting: String(localized: "Connecting…")
        case .listening: call.muted ? String(localized: "Muted") : String(localized: "Listening")
        case .speaking: String(localized: "Speaking")
        case .botWorking: String(localized: "The Bot is working")
        case .approvalWaiting: String(localized: "An approval is waiting")
        case .ended: call.failure ?? String(localized: "Call ended")
        }
    }
}
#endif

/// Google's terms for Gemini calls in plain words, asked before the first Gemini call and again when they change.
struct GeminiTermsSheet: View {
    let accept: () -> Void
    let decline: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("Calls with Gemini")
                .font(.title3.weight(.semibold))
                .foregroundStyle(Theme.heading)
            Text(LiveCallModel.geminiTermsText)
                .foregroundStyle(Theme.body)
            Spacer()
            Button(action: accept) {
                Text("Accept and continue").frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
            Button("Not now", action: decline)
                .frame(maxWidth: .infinity)
        }
        .padding(24)
        .presentationDetents([.medium])
    }
}
