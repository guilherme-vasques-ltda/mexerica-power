import SwiftUI

/// Settings → Security → Hidden order check, only where the server offers it.
struct OutsideCheckLink: View {
    @Environment(AuthSession.self) private var session
    @State private var readsPerDay: Int?

    var body: some View {
        Group {
            if let readsPerDay {
                NavigationLink("Hidden order check") { OutsideCheckView(readsPerDay: readsPerDay) }
                    .accessibilityIdentifier("profile-outside-check")
            }
        }
        .task(id: "\(session.token ?? "")|\(session.aiConsentAccepted)") {
            readsPerDay = nil
            guard let token = session.token, session.aiConsentAccepted else { return }
            let offered = try? await OutsideCheckAPI.readsPerDay(token: token)
            if !Task.isCancelled { readsPerDay = offered }
        }
    }
}

/// Off until the person turns it on, on their own keys.
struct OutsideCheckView: View {
    @Environment(AuthSession.self) private var session
    let readsPerDay: Int
    @State private var state: OutsideCheckState?
    @State private var failed = false

    var body: some View {
        List {
            Section {} footer: {
                Text("A page, an e-mail or a connected service can hide an order for your Bot. Mexerica already looks for them, free and without sending the text to anyone; an AI finds more.")
            }
            if let token = session.token, let state {
                OutsideCheckSections(readsPerDay: readsPerDay, token: token, state: state) { next, keysChanged in
                    self.state = next
                    // Voice reads the same keys, so what changes here is read again there.
                    if keysChanged {
                        Task { await VoiceOffer.shared.refresh(token: token, consent: session.aiConsentAccepted, force: true) }
                    }
                }
            } else if failed {
                Section {
                    Text("Could not load the hidden order check.").foregroundStyle(Theme.attention)
                    Button("Try again") { Task { await load() } }
                }
                .listRowBackground(Theme.surface)
            } else {
                ProgressView().frame(maxWidth: .infinity).listRowBackground(Theme.surface)
            }
        }
        .scrollContentBackground(.hidden)
        .background(Theme.canvas)
        .navigationTitle("Hidden order check")
        .task(id: session.token) { await load() }
    }

    private func load() async {
        guard let token = session.token else { return }
        failed = false
        do { state = try await OutsideCheckAPI.state(token: token) } catch { failed = !Task.isCancelled }
    }
}

/// The switch with what it costs and does, then one section for each key.
struct OutsideCheckSections: View {
    /// Measured in MEP-1744 for 900 texts a month: Google alone, and with OpenAI on the doubtful ones. The same as Desktop.
    private static let monthlyTexts = 900
    private static let monthlyGoogle = 0.2
    private static let monthlyBoth = 0.6
    private static let toggle = "switch"

    let readsPerDay: Int
    let token: String
    let state: OutsideCheckState
    let onChange: (OutsideCheckState, _ keysChanged: Bool) -> Void
    /// The provider being changed, or the switch.
    @State private var busy: String?
    @State private var refused: (place: String, text: String)?
    @State private var tested: [String: VoiceKeyTest] = [:]
    @State private var drafts: [String: String] = [:]

    var body: some View {
        checkSection
        ForEach(OutsideCheckState.providers, id: \.self) { keySection($0) }
        Section {} footer: {
            Text("These are the same keys as in Voice: what you change here changes there too.")
        }
    }

    private var checkSection: some View {
        let ready = state.works(OutsideCheckState.google)
        return Section {
            VStack(alignment: .leading, spacing: 4) {
                Toggle("Look for hidden orders with AI", isOn: Binding(get: { state.enabled }, set: { on in
                    change(Self.toggle) { try await OutsideCheckAPI.turn(on, token: token) }
                }))
                .disabled(busy != nil || !(ready || state.enabled))
                .accessibilityIdentifier("outside-check-switch")
                Group {
                    if state.enabled, !state.problems.isEmpty {
                        Text("A key below has a problem, so the AI is not checking some texts.").foregroundStyle(Theme.attention)
                    } else {
                        Text("What your Bots read goes to Google and, when in doubt, to OpenAI. Passwords and keys we recognize are removed first.")
                            .foregroundStyle(.secondary)
                        if !ready { Text("To turn it on, save a Google key below.") }
                    }
                    refusal(Self.toggle)
                }
                .font(.footnote)
            }
            fact("Estimated cost", "\(Self.monthlyGoogle.formatted(Self.money)) to \(Self.monthlyBoth.formatted(Self.money)) a month for about \(Self.monthlyTexts.formatted()) texts, charged by Google and OpenAI to your accounts.")
            fact("When it finds an order", "You see a warning, and the Bot does not act on its own until that reply ends. A message from a webhook waits for you.")
            fact("Bots in groups and webhooks", "The choice and the keys of the Bot's owner count, even when someone else is talking to it.")
        } footer: {
            Text("Up to \(readsPerDay.formatted()) texts a day. Past that, or when an AI does not answer, the free check in Mexerica continues alone.")
        }
        .listRowBackground(Theme.surface)
    }

    private static let money = FloatingPointFormatStyle<Double>.Currency(code: "USD")

    private func fact(_ title: LocalizedStringKey, _ help: LocalizedStringKey) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title)
            Text(help).font(.footnote).foregroundStyle(.secondary)
        }
        .accessibilityElement(children: .combine)
    }

    private func keySection(_ provider: String) -> some View {
        let google = provider == OutsideCheckState.google
        let name = VoiceKey.names[provider] ?? provider
        return Section {
            VStack(alignment: .leading, spacing: 4) {
                Text(google ? "Checks every text. Use an account with billing on: on the free plan, Google may use the text to improve its products."
                            : "Decides the cases in doubt. Without it, Google decides alone. A ChatGPT plan does not include this key.")
                    .foregroundStyle(.secondary)
                switch state.problems[provider] {
                case .refused: Text("\(name) refused this key. Save another one.").foregroundStyle(Theme.attention)
                case .limit: Text("The \(name) account is out of credit or over its limit.").foregroundStyle(Theme.attention)
                case nil: EmptyView()
                }
                refusal(provider)
            }
            .font(.footnote)
            VoiceKeyRows(
                saved: state.key(provider), tested: tested[provider], testing: busy == provider, busy: busy != nil,
                draft: Binding(get: { drafts[provider] ?? "" }, set: { drafts[provider] = $0.isEmpty ? nil : $0 }),
                onTest: { change(provider, testing: true) { try await OutsideCheckAPI.testKey(provider: provider, token: token) } },
                onRemove: { change(provider) { try await OutsideCheckAPI.removeKey(provider: provider, token: token) } },
                onSave: { key in change(provider) { try await OutsideCheckAPI.saveKey(key, provider: provider, token: token) } })
            if let page = VoiceKey.keyPages[provider] {
                Link(google ? "Get a Google key" : "Get an OpenAI key", destination: page)
            }
        } header: {
            HStack(spacing: 6) {
                Text(verbatim: google ? "\(name) (Gemini)" : name)
                tag(provider)
            }
        }
        .listRowBackground(Theme.surface)
        .accessibilityIdentifier("outside-check-key-\(provider)")
    }

    private func tag(_ provider: String) -> VoiceTag {
        if state.problems[provider] != nil { return VoiceTag(text: "Needs attention", tone: Theme.attention) }
        if state.works(provider) { return VoiceTag(text: "Ready", tone: Theme.success) }
        return provider == OutsideCheckState.google
            ? VoiceTag(text: "Missing", tone: Theme.attention) : VoiceTag(text: "Optional", tone: Theme.muted)
    }

    @ViewBuilder
    private func refusal(_ place: String) -> some View {
        if let refused, refused.place == place { Text(refused.text).foregroundStyle(Theme.attention) }
    }

    private func change(_ place: String, testing: Bool = false, _ call: @escaping () async throws -> OutsideCheckState) {
        guard busy == nil else { return }
        busy = place
        refused = nil
        tested[place] = nil
        Task {
            defer { busy = nil }
            do {
                let next = try await call()
                if testing, next.works(place), let key = next.key(place) { tested[place] = VoiceKeyTest(key) }
                onChange(next, place != Self.toggle)
            } catch {
                refused = (place, OutsideCheckState.problem((error as? VoiceAPI.Refused)?.code))
            }
        }
    }
}
