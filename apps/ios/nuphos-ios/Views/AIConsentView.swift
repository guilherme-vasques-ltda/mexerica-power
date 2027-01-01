// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import SwiftUI

struct AIConsentView: View {
    @Environment(AuthSession.self) private var session
    let user: NuphosUser
    var embedded = false
    var onContinue: (() -> Void)? = nil
    var previewAgree: (() -> Void)? = nil
    @State private var showAccount = false
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        if embedded { content } else { NavigationStack { content } }
    }

    private var content: some View {
        // Fits one screen: compact legal text above, the choice pinned below it.
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                HStack(spacing: 12) {
                    Image("figurinha-berga-combinado").resizable().scaledToFit()
                        .frame(width: 56, height: 56)
                        .accessibilityHidden(true)
                    Text("Before you use AI agents", comment: "Legal text").font(.title3.weight(.semibold)).foregroundStyle(Theme.heading)
                }
                .padding(.bottom, 2)
                Text("Using an agent sends your prompts, conversation history, uploaded images and files, and relevant results from connected tools to the providers needed to carry out your request.", comment: "Legal text")
                Text("Who receives this data", comment: "Legal text").font(.footnote.weight(.semibold)).foregroundStyle(Theme.heading)
                    .padding(.top, 4)
                Text("Depending on the AI you choose, this includes Anthropic (Claude), OpenAI (Codex), xAI (Grok), Google (Antigravity), DeepSeek, Moonshot AI (Kimi), Z.ai (GLM), Maritaca AI, OpenRouter, Fireworks AI, Amazon Web Services or another provider you connect. The built-in AI uses OpenCode Zen when it is not connected to another one. OpenRouter passes your request on to the company behind the chosen model.", comment: "Legal text")
                Text("When you use a voice provider, the audio and the spoken text pass through Mexerica’s server and go to it: OpenAI, Google, xAI, Deepgram, ElevenLabs, Meta, OpenRouter or Vercel. Recordings you ask to transcribe go to Mamute Cloud or Deepgram.", comment: "Legal text")
                MexericaPluginsNotice()
                Text("When tracing is on, Mexerica stores records of the AI’s work, which can include conversations and tool results, for support and fixing failures.", comment: "Legal text")
                Text("Your choice", comment: "Legal text").font(.footnote.weight(.semibold)).foregroundStyle(Theme.heading)
                    .padding(.top, 4)
                Text("Only share information you are authorized to share. You can decline and still manage your account or request its deletion. You can withdraw permission in Account → AI data sharing. Withdrawal stops new AI use from this app; it does not undo completed transfers or stop work already running, including work started on other devices or by scheduled agents.", comment: "Legal text")
                Link("Read the privacy policy", destination: URL(string: "https://www.mexerica.app/privacy")!).foregroundStyle(Theme.link)
                if let error { Text(error).foregroundStyle(.red).accessibilityLabel(error) }
                if previewAgree == nil && session.aiConsentVersion == nil {
                    Button("Retry loading consent") { Task { await session.loadAIConsent() } }
                    if let message = session.aiConsentError { Text(message).foregroundStyle(.red) }
                }
            }
            .font(.footnote).foregroundStyle(Theme.body)
            .padding(.horizontal, 24).padding(.top, 4).padding(.bottom, 16)
            .frame(maxWidth: 620)
            .frame(maxWidth: .infinity)
        }
        .safeAreaInset(edge: .bottom) {
            VStack(spacing: 4) {
                if let onContinue, session.aiConsentAccepted {
                    Button(action: onContinue) { Text("Continue").frame(maxWidth: .infinity) }
                        .buttonStyle(DesignPrimaryButtonStyle())
                    Button("Manage AI data sharing") { showAccount = true }
                        .font(.subheadline.weight(.medium)).foregroundStyle(Theme.muted).frame(minHeight: 44)
                } else {
                    Button {
                        if let previewAgree {
                            previewAgree()
                            return
                        }
                        busy = true
                        Task {
                            do { try await session.setAIConsent(accepted: true) }
                            catch { self.error = error.localizedDescription }
                            busy = false
                        }
                    } label: {
                        Text("Agree and continue").frame(maxWidth: .infinity)
                    }
                    .buttonStyle(DesignPrimaryButtonStyle())
                    .disabled(busy || (previewAgree == nil && session.aiConsentVersion == nil))
                    Button("Not now — manage my account") { showAccount = true }
                        .font(.subheadline.weight(.medium)).foregroundStyle(Theme.muted).frame(minHeight: 44)
                        .disabled(busy)
                }
            }
            .padding(.horizontal, 24).padding(.top, 8)
            .frame(maxWidth: 620)
            .frame(maxWidth: .infinity)
            .background(Theme.canvas)
        }
        .background(Theme.canvas)
        .sheet(isPresented: $showAccount) { ProfileSheet(user: user) }
    }
}
