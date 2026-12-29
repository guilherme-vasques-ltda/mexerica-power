// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import SwiftUI

/// How the composer starts a live call; set on a chat that can take one wherever voice is on.
struct LiveCallEntry {
    /// What keeps the call from starting now; nil calls.
    let blocker: LiveCallBlocker?
    let start: () -> Void
}

extension EnvironmentValues {
    @Entry var mexericaLiveCall: LiveCallEntry?
}

/// The live call of the open chat. The chat shows it in a strip under its header, and the composer
/// stays free to write while it goes on.
@MainActor @Observable
final class LiveCallCenter {
    static let shared = LiveCallCenter()
    private(set) var call: LiveCall?

    /// A call holds the microphone and the speaker, so nothing else records or plays.
    var active: Bool { call.map { $0.shown != .ended } ?? false }

    func begin(_ call: LiveCall) {
        guard !active else { return }
        self.call = call
    }

    func clear(_ call: LiveCall) {
        if self.call === call { self.call = nil }
    }
}

extension View {
    /// Offers a live call with this chat's Bot wherever voice is on; it calls once the server announces its relay
    /// and the person has a working key. `mexericaLiveCallStrip` shows it.
    func mexericaLiveCall(_ chat: ChatSession) -> some View { modifier(LiveCallHost(chat: chat)) }

    /// Shows this chat's live call over its messages; leaving the chat ends it.
    @ViewBuilder
    func mexericaLiveCallStrip(_ chat: ChatSession?) -> some View {
        #if os(iOS) && !NUPHOS_SHARE_EXTENSION
        // Above the messages, not a safe area inset: the UIKit transcript does not move for one added outside it.
        VStack(spacing: 0) {
            if let call = LiveCallCenter.shared.call, let chat, call.chat === chat {
                LiveCallStrip(call: call).id(call.id)
            }
            if let chat { VoiceRequestsControl(chat: chat) }
            self
        }
        #else
        self
        #endif
    }
}

private struct LiveCallHost: ViewModifier {
    @Environment(AuthSession.self) private var auth
    let chat: ChatSession
    /// Why a call with the person's own Bot did not start: its calls are off, or its settings could not be read.
    @State private var refusal: String?
    @State private var opening = false
    @State private var starting: Task<Void, Never>?

    func body(content: Content) -> some View {
        #if os(iOS) && !NUPHOS_SHARE_EXTENSION
        let offer = VoiceOffer.shared.capabilities(for: auth.token, consent: auth.aiConsentAccepted)
        let keys = VoiceOffer.shared.keysRead(for: auth.token, consent: auth.aiConsentAccepted)
        let providers = LiveCallModel.providers(offer: offer, keys: keys.keys ?? [])
        let canWrite = chat.loaded && !chat.readOnly && !chat.fromDevice && chat.loadError == nil
        let userID = auth.user?.id
        content
            .environment(\.mexericaLiveCall, offer == nil || !canWrite ? nil : LiveCallEntry(blocker: LiveCallModel.blocker(offer: offer, keys: keys)) {
                guard !LiveCallCenter.shared.active, !opening, let token = auth.token else { return }
                let silence = LiveCallModel.silence(saved: LiveCallChoice.silence(for: userID), offer: offer?.relay)
                let own = LiveCallChoice.provider(for: userID, offered: providers)
                guard chat.isBot, chat.ownsChat else {
                    guard let own else { return }
                    LiveCallCenter.shared.begin(LiveCall(chat: chat, token: token, provider: own, userID: userID, silenceSeconds: silence,
                                                         readsBot: LiveCallModel.readsGeminiBot(provider: own, offer: offer?.relay)))
                    return
                }
                opening = true
                starting = Task {
                    defer { opening = false }
                    await callOwnBot(token: token, own: own, silence: silence, offer: offer, userID: userID)
                }
            })
            .task(id: "\(auth.token ?? "")|\(auth.aiConsentAccepted)") {
                await VoiceOffer.shared.refresh(token: auth.token, consent: auth.aiConsentAccepted)
            }
            // A call still being prepared does not start once the person has left the chat.
            .onDisappear { starting?.cancel() }
            .alert("Could not start the call", isPresented: Binding(get: { refusal != nil }, set: { if !$0 { refusal = nil } })) {
                Button("OK", role: .cancel) {}
            } message: {
                Text(refusal ?? "")
            }
        #else
        content
        #endif
    }

    #if os(iOS) && !NUPHOS_SHARE_EXTENSION
    /// Where the server offers Bot voices, the person's own Bot calls with its live area: off is said, never called
    /// another way, and its saved voice is never swapped for another. Without the offer the call is as before.
    private func callOwnBot(token: String, own: String?, silence: Int?, offer: VoiceCapabilities?, userID: String?) async {
        let start = { (provider: String, silence: Int?, bot: BotLiveCall?) in
            LiveCallCenter.shared.begin(LiveCall(chat: chat, token: token, provider: provider, userID: userID, silenceSeconds: silence,
                                                 readsBot: LiveCallModel.readsGeminiBot(provider: provider, offer: offer?.relay), botSettings: bot))
        }
        let areas = await BotVoiceAreasStore.shared.load(token: token, teamId: chat.teamId, consent: auth.aiConsentAccepted)
        guard !Task.isCancelled else { return }
        switch areas {
        case .absent:
            if let own { start(own, silence, nil) }
        case .unknown:
            refusal = BotVoiceWords.refusal("unreachable")
        case .offered:
            let read: (views: [String: BotVoiceView], unreadable: Set<String>)
            do { read = try await BotVoiceAPI.views(.live, ids: [chat.sessionId], teamId: chat.teamId, token: token) } catch {
                guard !Task.isCancelled else { return }
                refusal = BotVoiceAPI.message(for: error)
                return
            }
            guard !Task.isCancelled, auth.token == token, !LiveCallCenter.shared.active else { return }
            guard let view = read.views[chat.sessionId], case .live(let live) = view.value else {
                refusal = BotVoiceWords.refusal(read.unreadable.contains(chat.sessionId) ? "upgrade" : "not_found")
                return
            }
            guard live.enabled else { refusal = BotVoiceWords.refusal("bot_live_off"); return }
            guard let provider = live.choice?.provider ?? own else {
                refusal = BotVoiceWords.refusal("voice_key_missing")
                return
            }
            start(provider, live.silenceSeconds ?? silence, BotLiveCall(model: live.choice?.model, voice: live.choice?.voice))
        }
    }
    #endif
}

/// Live voice sits outside the editor. A tap starts the call or explains what is missing.
struct LiveCallComposerButton: View {
    let entry: LiveCallEntry
    @Environment(AuthSession.self) private var auth
    @State private var note: String?

    var body: some View {
        Button(action: tap) {
            HStack(spacing: 2) {
                ForEach([7, 14, 21, 12, 8], id: \.self) { height in
                    Capsule().frame(width: 2.5, height: CGFloat(height))
                }
            }
            .foregroundStyle(Theme.brandAccent)
            .frame(width: 44, height: 44)
            .background(Theme.surface, in: Circle())
            .overlay(Circle().strokeBorder(Theme.outline))
            .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Call the Bot")
        .mexericaVoiceNote($note)
    }

    private func tap() {
        switch entry.blocker {
        case nil: entry.start()
        case .insecure: note = VoiceHoldText.insecure
        case .off: note = String(localized: "Live voice is not available on this server.")
        case .keysLoading: note = VoiceHoldText.keysLoading
        case .keysFailed:
            VoiceHoldText.retryKeys(auth)
            note = VoiceHoldText.keysFailed
        case .key: note = String(localized: "To talk live, save an OpenAI or Google key in Settings > Voice.")
        }
    }
}

#if os(iOS) && !NUPHOS_SHARE_EXTENSION
/// The call in the chat: who speaks, for how long, and the controls. A failure stays until it is closed.
struct LiveCallStrip: View {
    let call: LiveCall
    @State private var since: Date?
    @State private var expanded = false
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            if call.shown == .ended {
                HStack {
                    Text(status).font(.subheadline).foregroundStyle(Theme.attention)
                    Spacer()
                    Button("Close") { LiveCallCenter.shared.clear(call) }.frame(minHeight: 44)
                }
                .padding(.horizontal, 12)
            } else {
                let layout = typeSize.isAccessibilitySize
                    ? AnyLayout(VStackLayout(spacing: 4))
                    : AnyLayout(HStackLayout(spacing: 6))
                layout {
                    overview
                    LiveCallControls(call: call, expanded: false, end: end)
                }
                .padding(.leading, 12)
                .padding(.trailing, 6)
                .padding(.vertical, 5)
                .glass(in: RoundedRectangle(cornerRadius: 28))
            }
            if let ending = call.state.ending {
                Text(ending).font(.footnote.weight(.medium)).foregroundStyle(Theme.attention)
            }
            if call.allowByVoice {
                Text("Say \"allow\" to let the Bot do it once, or approve it in the chat.")
                    .font(.footnote)
                    .foregroundStyle(Theme.muted)
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 4)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("call.strip")
        .sheet(isPresented: Binding(get: { call.needsTerms }, set: { _ in })) {
            GeminiTermsSheet(accept: call.acceptTerms, decline: end)
                .interactiveDismissDisabled()
        }
        .sheet(isPresented: Binding(get: { call.asksBot }, set: { _ in })) {
            GeminiBotSheet(answer: call.answerBot)
                .interactiveDismissDisabled()
        }
        .sheet(isPresented: $expanded) {
            LiveConversation(call: call, since: since, status: status, end: end)
                .presentationDetents([.large])
                .presentationDragIndicator(.hidden)
        }
        .onAppear {
            call.start()
            UIApplication.shared.isIdleTimerDisabled = true
        }
        .onDisappear {
            end()
            UIApplication.shared.isIdleTimerDisabled = false
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .background { call.hangUp() }
        }
        .onChange(of: call.shown) { _, shown in
            // The end of the call, or an approval that waits, is what the person has to see.
            if shown == .ended || shown == .approvalWaiting { expanded = false }
            if since == nil, shown != .connecting, shown != .ended { since = .now }
            if shown == .ended, call.failure == nil { LiveCallCenter.shared.clear(call) }
        }
    }

    private var overview: some View {
        Button { expanded = true } label: {
            HStack(spacing: 8) {
                LiveCallFace(call: call, size: 30)
                VStack(spacing: 0) {
                    if let destination = call.destination {
                        Text(verbatim: destination).font(.caption.weight(.medium)).lineLimit(1)
                    }
                    MicrophoneWave(call: call)
                    HStack(spacing: 5) {
                        Text(status).lineLimit(typeSize.isAccessibilitySize ? nil : 1)
                        Spacer(minLength: 0)
                        if let since { Text(since, style: .timer).monospacedDigit().fixedSize() }
                    }
                    .font(.caption)
                    .foregroundStyle(Theme.muted)
                }
            }
            .frame(maxWidth: .infinity, minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(call.state.phase != .live || call.shown == .approvalWaiting)
        .accessibilityLabel("Live voice")
        .accessibilityValue(Text(verbatim: status))
        .accessibilityIdentifier("call.expand")
    }

    private func end() {
        call.hangUp()
        LiveCallCenter.shared.clear(call)
    }

    private var status: String {
        switch call.shown {
        case .connecting: String(localized: "Connecting…")
        case .listening: call.muted ? String(localized: "Your microphone is muted") : String(localized: "Listening to you")
        case .speaking: String(localized: "\(call.chat.title) is speaking")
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
            .prominentButton()
            Button("Not now", action: decline)
                .frame(maxWidth: .infinity)
        }
        .padding(24)
        .presentationDetents([.medium])
    }
}
