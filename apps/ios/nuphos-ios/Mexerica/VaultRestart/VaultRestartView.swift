import LocalAuthentication
import SwiftUI

/// The row on the Vault screen when this iPhone is not in the Vault and the server offers starting again (MEP-731).
struct VaultRestartEntry: View {
    let open: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("This device is not in your Vault. If you lost your devices, or no device is left to approve this one, you can start the Vault again here.")
                .font(.system(size: 13)).foregroundStyle(Theme.muted)
            Button("Start the Vault again", action: open)
        }
    }
}

/// Starting the Vault again on this iPhone (MEP-731): what it means, the proof, the new key and what happened.
/// `close` gets true once the Vault was started again, so the Vault screen reads this iPhone's new key.
struct VaultRestartView: View {
    @State var flow: VaultRestartFlow
    let close: (Bool) -> Void

    @Environment(\.openURL) private var openURL
    @Environment(\.scenePhase) private var scenePhase
    @State private var accepted = false
    @State private var typed = ""
    @State private var busy = false
    @State private var error: String?
    @State private var inBrowser = false
    private let secure = LAContext().canEvaluatePolicy(.deviceOwnerAuthentication, error: nil)

    var body: some View {
        NavigationStack {
            Form {
                switch flow.stage {
                case .warning: warning
                case .method: methods
                case .proving(_, _, let url, let sent): proving(url: url, emailSent: sent)
                case .ready:
                    Section {
                        Text("Last step: this device makes its new Vault key and keeps it, opened only with your screen lock.")
                        Button("Start the Vault again") { run { try await flow.finish() } }.disabled(busy || !secure)
                    }
                case .keeping:
                    Section {
                        Text("Your Vault started again, but this device could not keep its new key yet. Unlock and try again.")
                        Button("Try again") { run { try flow.keep() } }.disabled(busy)
                    }
                case .done(let generation, let sessionsEnded): done(generation: generation, sessionsEnded: sessionsEnded)
                }
                if let error {
                    Section { Text(error).foregroundStyle(.red) }
                }
            }
            .navigationTitle("Start the Vault again")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    if !isDone { Button("Cancel") { close(false) }.disabled(busy) }
                }
            }
        }
        .interactiveDismissDisabled(busy)
        .task { if (try? await flow.reconcile()) == true { close(true) } }
        // Back from the browser: ask which steps are left.
        .onChange(of: scenePhase) { _, phase in
            if phase == .active, inBrowser {
                inBrowser = false
                run { try await flow.returnedFromBrowser() }
            }
        }
    }

    private var isDone: Bool {
        if case .done = flow.stage { return true }
        return false
    }

    private var warning: some View {
        Section {
            Text("Starting again makes a new, empty Vault with this device in it. Before you go on:")
            Label("Your items from before stay stored, but they no longer open.", systemImage: "lock")
            Label("Your computers and Boxes lose access to the Vault.", systemImage: "desktopcomputer")
            Label("Your other sessions will be ended, unless you untick the option below.", systemImage: "person.badge.minus")
            Label("Nothing comes back on its own: you add your items again.", systemImage: "arrow.uturn.backward")
            Toggle("End my other sessions", isOn: $flow.endOtherSessions)
            Toggle("I understand what this means", isOn: $accepted)
            if !secure {
                Text("Set a passcode on this iPhone to keep Vault keys on it.").foregroundStyle(.red)
            }
            Button("Continue") { flow.accept() }.disabled(!accepted || !secure)
        }
    }

    private var methods: some View {
        Section {
            ForEach(VaultRestartFlow.methods, id: \.self) { method in
                Button(methodTitle(method)) { run { try await flow.choose(method) } }.disabled(busy)
            }
        } header: {
            Text("Confirm it’s you")
        } footer: {
            Text("Choose how you sign in to this account. You sign in again: picking an account from a list is not enough.")
        }
    }

    private func methodTitle(_ method: String) -> LocalizedStringKey {
        switch method {
        case "password": "Password"
        case "google": "Sign in with Google"
        case "apple": "Sign in with Apple"
        default: "Company sign-in (SSO)"
        }
    }

    @ViewBuilder
    private func proving(url: String?, emailSent: Bool) -> some View {
        Section {
            switch flow.stage.step {
            case VaultRestartFlow.password:
                SecureField("Your account password", text: $typed).textContentType(.password)
                Button("Confirm") { answer(password: typed) }.disabled(typed.isEmpty || busy)
            case VaultRestartFlow.social:
                Text("Sign in again in your browser. When you are done, come back here.")
                if let url, let link = URL(string: url), link.scheme == "https" {
                    Button("Open the browser") {
                        inBrowser = true
                        openURL(link)
                    }.disabled(busy)
                }
                Button("I’m back") { run { try await flow.returnedFromBrowser() } }.disabled(busy)
            case VaultRestartFlow.emailCode:
                if emailSent { Text("Code sent. Check your email.") } else { Text("We send a code to your account’s email.") }
                Button("Send code") { run { try await flow.sendEmailCode() } }.disabled(busy)
                TextField("Code from the email", text: $typed).textContentType(.oneTimeCode).keyboardType(.asciiCapable)
                Button("Confirm") { answer(emailCode: typed.trimmingCharacters(in: .whitespaces)) }.disabled(typed.isEmpty || busy)
            default:
                TextField("Code from your authenticator app", text: $typed).textContentType(.oneTimeCode).keyboardType(.numberPad)
                Button("Confirm") { answer(mfaCode: typed.trimmingCharacters(in: .whitespaces)) }.disabled(typed.isEmpty || busy)
            }
            Button("Choose another way") {
                flow.chooseAgain()
                typed = ""
                error = nil
            }.disabled(busy)
        }
    }

    @ViewBuilder
    private func done(generation: Int, sessionsEnded: Int) -> some View {
        Section {
            Text("Your Vault started again").font(.headline)
            Text("This is generation \(generation) of your Vault, with this device in it.")
            if sessionsEnded == 0 {
                Text("No other session was ended.")
            } else {
                Text("Other sessions ended: \(sessionsEnded).")
            }
            Text("You are still signed in here, and the rest of your account is as it was. Add your Vault items again on this device.")
            Button("Done") { close(true) }
        }
    }

    private func answer(password: String? = nil, mfaCode: String? = nil, emailCode: String? = nil) {
        run {
            try await flow.answer(password: password, mfaCode: mfaCode, emailCode: emailCode)
            typed = ""
        }
    }

    private func run(_ work: @escaping () async throws -> Void) {
        busy = true
        error = nil
        Task {
            defer { busy = false }
            do { try await work() } catch VaultDeviceKey.Failure.cancelled {} catch { self.error = error.localizedDescription }
        }
    }
}
