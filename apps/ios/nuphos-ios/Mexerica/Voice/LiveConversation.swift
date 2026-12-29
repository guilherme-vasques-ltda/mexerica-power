#if os(iOS) && !NUPHOS_SHARE_EXTENSION
import SwiftUI

struct LiveCallFace: View {
    let call: LiveCall
    let size: CGFloat
    @Environment(MexericaHome.self) private var home: MexericaHome?

    var body: some View {
        if home?.berga.chatId == call.chat.sessionId {
            Image("mexeriquinha-berga")
                .resizable().scaledToFit().frame(width: size, height: size)
                .accessibilityHidden(true)
        } else {
            AgentAvatar(agentId: call.chat.sessionId, runtime: call.chat.agentRuntime,
                        size: size, showBadge: false)
                .accessibilityHidden(true)
        }
    }
}

/// Keep audio-level updates local to the meter, away from chat layout and scrolling.
struct MicrophoneWave: View {
    let call: LiveCall
    var body: some View {
        SpeechWaveform(levels: call.muted ? [] : call.inputLevels)
            .frame(height: 24)
            .opacity(call.muted ? 0.4 : 1)
    }
}

struct LiveCallControls: View {
    let call: LiveCall
    let expanded: Bool
    let end: () -> Void
    @State private var adjusting = false

    var body: some View {
        HStack(spacing: expanded ? 12 : 4) {
            if expanded { microphone }
            if call.state.phase == .live {
                Button { adjusting = true } label: {
                    Image(systemName: "gearshape").font(.body.weight(.medium))
                        .frame(width: 44, height: 44).foregroundStyle(Theme.heading)
                        .background(Theme.sunken, in: Circle())
                }
                .accessibilityLabel("Voice and pace")
                .accessibilityIdentifier("call.voiceAndPace")
            }
            if expanded {
                Spacer()
            } else {
                microphone
            }
            Button(action: end) {
                Image(systemName: "phone.down.fill").font(.body)
                    .foregroundStyle(.white)
                    .frame(width: 44, height: 44)
                    .background(Theme.danger, in: Circle())
            }
            .accessibilityLabel("Hang up")
            .accessibilityIdentifier("call.end")
        }
        .buttonStyle(.plain)
        .sheet(isPresented: $adjusting) { LiveCallVoiceSheet(call: call) }
        .onChange(of: call.shown) { _, shown in
            if shown == .ended || shown == .approvalWaiting { adjusting = false }
        }
    }

    private var microphone: some View {
        Button(action: call.toggleMute) {
            Image(systemName: call.muted ? "mic.slash.fill" : "mic")
                .font(.body.weight(.medium))
                .frame(width: 44, height: 44)
                .foregroundStyle(call.muted ? Theme.textInverse : Theme.brandAccent)
                .background(call.muted ? Theme.brandAccent : Theme.sunken, in: Circle())
        }
        .accessibilityLabel(call.muted ? Text("Unmute") : Text("Mute"))
        .accessibilityIdentifier("call.mute")
    }
}

/// A second view of the existing call. Dismissing it leaves audio and the chat's draft alone.
struct LiveConversation: View {
    let call: LiveCall
    let since: Date?
    let status: String
    let end: () -> Void
    @Environment(\.dismiss) private var dismiss
    @Environment(\.verticalSizeClass) private var heightClass
    @State private var following = true

    var body: some View {
        VStack(spacing: 12) {
            header
            if let transcript = call.transcript, !transcript.lines.isEmpty {
                lines(transcript.lines)
            } else {
                Spacer()
                Text(status).font(.body).foregroundStyle(Theme.muted)
                    .accessibilityIdentifier(call.transcript == nil ? "call.transcript.unavailable" : "call.transcript.waiting")
                Spacer()
            }
            if let ending = call.state.ending {
                Text(ending).font(.footnote.weight(.medium)).foregroundStyle(Theme.brandAccent)
            }
            MicrophoneWave(call: call).frame(maxWidth: 260)
            LiveCallControls(call: call, expanded: true, end: end)
                .padding(.horizontal, 20)
        }
        .padding(.vertical, 14)
        .background(Theme.surface.ignoresSafeArea())
    }

    private var header: some View {
        let compact = heightClass == .compact
        return ZStack(alignment: .topLeading) {
            VStack(spacing: 4) {
                if !compact { LiveCallFace(call: call, size: 48) }
                Text(verbatim: call.chat.title)
                    .font(.title3.weight(.semibold)).foregroundStyle(Theme.heading).lineLimit(1)
                if let since {
                    Text(since, style: .timer).font(.subheadline.monospacedDigit()).foregroundStyle(Theme.muted)
                }
            }
            .padding(.horizontal, 56)
            .frame(maxWidth: .infinity)
            Button { dismiss() } label: {
                Image(systemName: "chevron.up").font(.body.weight(.medium))
                    .frame(width: 44, height: 44).foregroundStyle(Theme.heading)
                    .glass(in: Circle())
            }
            .accessibilityLabel("Back")
            .accessibilityIdentifier("call.collapse")
        }
        .padding(.horizontal, 16)
    }

    private func lines(_ entries: [LiveCallTranscript.Line]) -> some View {
        ScrollViewReader { proxy in
            ScrollView {
                // The transcript is capped at 256 lines. Measure them before deciding whether to scroll.
                VStack(spacing: 18) {
                    ForEach(entries) { line in
                        let own = line.speaker == .user
                        let speaker = own ? String(localized: "You") : call.chat.title
                        Text(verbatim: line.text)
                            .font(.body).lineSpacing(3)
                            .foregroundStyle(own ? Theme.muted : Theme.heading)
                            .multilineTextAlignment(own ? .trailing : .leading)
                            .fixedSize(horizontal: false, vertical: true)
                            .padding(own ? .leading : .trailing, 32)
                            .frame(maxWidth: .infinity, alignment: own ? .trailing : .leading)
                            .accessibilityElement(children: .ignore)
                            .accessibilityAddTraits(.isStaticText)
                            .accessibilityLabel(Text(verbatim: "\(speaker), \(line.text)"))
                            .accessibilityIdentifier("call.transcript.\(line.speaker.rawValue).\(line.id)")
                            .id(line.id)
                    }
                }
                .padding(.horizontal, 24)
                .padding(.vertical, 12)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .onScrollGeometryChange(for: CGFloat.self) { geometry in
                guard geometry.containerSize.height > 0 else { return 0 }
                return max(0, geometry.contentSize.height - geometry.containerSize.height)
            } action: { _, overflow in
                if overflow == 0 {
                    following = true
                } else if following, let last = entries.last {
                    proxy.scrollTo(last.id, anchor: .bottom)
                }
            }
            .onScrollPhaseChange { _, phase, context in
                let geometry = context.geometry
                following = phase == .idle && geometry.visibleRect.maxY >= geometry.contentSize.height - 44
            }
        }
    }
}
#endif
