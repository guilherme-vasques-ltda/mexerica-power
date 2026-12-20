import SwiftUI

/// While this iPhone waits to join: the Vault password first, approval by another device folded under
/// "Other ways" (MEP-1017). Without the password on the server, only the other way shows, as before.
struct VaultPasswordJoin<Others: View>: View {
    let model: VaultPasswordModel
    let store: VaultStore
    @ViewBuilder let others: Others
    @State private var secret = ""
    @State private var showOthers = false

    var body: some View {
        if model.status.available && model.status.set {
            Text("Type your Vault password to use the Vault on this iPhone.").foregroundStyle(Theme.body)
            SecureField("Vault password", text: $secret).textContentType(.password)
            Button(model.busy ? String(localized: "Checking…") : String(localized: "Open Vault")) {
                Task {
                    if await model.unlock(secret) { secret = ""; await store.load() }
                }
            }
            .disabled(secret.isEmpty || model.busy)
            if let failure = model.failure { Text(failure).foregroundStyle(.red) }
            DisclosureGroup("Other ways", isExpanded: $showOthers) { others }
        } else {
            others
            if model.status.available {
                Text("Your Vault has no password yet. Create one on a device already in your Vault to join with it next time.")
                    .font(.system(size: 13)).foregroundStyle(Theme.muted)
            }
        }
    }
}

/// On an iPhone in the Vault: create the Vault password, type it once here, or change it (MEP-1017).
struct VaultPasswordSection: View {
    let model: VaultPasswordModel
    let store: VaultStore
    @State private var editing = false
    @State private var secret = ""

    var body: some View {
        if store.canOpenItems && model.status.available {
            Section {
                if !model.status.set {
                    Text("Create a Vault password").foregroundStyle(Theme.heading)
                    Text("With it, you open your Vault on a new device just by typing the password, without approving it here.")
                        .font(.system(size: 13)).foregroundStyle(Theme.muted)
                    Button("Create password") { editing = true }
                } else if !model.status.unlockedHere {
                    Text("Type the Vault password once on this iPhone.").foregroundStyle(Theme.heading)
                    Text("This confirms the password is yours, so this iPhone keeps your new devices up to date.")
                        .font(.system(size: 13)).foregroundStyle(Theme.muted)
                    SecureField("Vault password", text: $secret).textContentType(.password)
                    Button(model.busy ? String(localized: "Checking…") : String(localized: "Confirm")) {
                        Task { if await model.unlock(secret) { secret = "" } }
                    }
                    .disabled(secret.isEmpty || model.busy)
                } else {
                    Text("Vault password is on.").foregroundStyle(Theme.heading)
                    Text("On a new device, type it to open your Vault. It opens everything in your Vault.")
                        .font(.system(size: 13)).foregroundStyle(Theme.muted)
                    Button("Change password") { editing = true }
                }
                if !editing, let failure = model.failure { Text(failure).foregroundStyle(.red) }
            } header: {
                Text("Vault password")
            }
            .listRowBackground(Theme.surface)
            .sheet(isPresented: $editing) {
                VaultPasswordForm(model: model, changing: model.status.set) { editing = false }
            }
        }
    }
}

/// Creating or changing the Vault password. The person's own password comes first, with a meter and an
/// example; a key the app makes, stronger, is the other way. The password opens the whole Vault, and
/// forgetting it with no device left loses what is in it: both are said here.
struct VaultPasswordForm: View {
    let model: VaultPasswordModel
    let changing: Bool
    let done: () -> Void
    @State private var kind = VaultPasswordCrypto.Kind.password
    @State private var password = ""
    @State private var again = ""
    @State private var generated = ""
    @State private var kept = false
    @State private var fresh = false

    private var ready: Bool {
        kind == .password ? VaultPasswordStrength.strongEnough(password) && password == again : !generated.isEmpty && kept
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Text("The Vault password opens everything in your Vault. Keep it safe: if you forget it and lose all your devices, what is in the Vault cannot be recovered.")
                        .font(.system(size: 13)).foregroundStyle(Theme.muted)
                }
                if kind == .password {
                    Section {
                        SecureField("Vault password", text: $password).textContentType(.newPassword)
                        VaultPasswordMeter(score: VaultPasswordStrength.score(password))
                        Text("Use at least \(VaultPasswordCrypto.minPasswordLength) characters. A phrase is easy to remember, for example: \(String(localized: "coffee on the porch at seven"))")
                            .font(.system(size: 13)).foregroundStyle(Theme.muted)
                        SecureField("Type it again", text: $again).textContentType(.newPassword)
                        Button("Use a generated key instead (more secure)") {
                            generated = model.newRecoveryKey()
                            kept = false
                            kind = .generated
                        }
                    }
                } else {
                    Section {
                        Text("Your Vault key. Save it in a password manager or write it down:")
                        Text(verbatim: generated).font(.system(size: 17, design: .monospaced)).textSelection(.enabled)
                        Toggle("I saved this key", isOn: $kept)
                        Button("Create my own password instead") { kind = .password }
                    }
                }
                if changing {
                    Section {
                        Toggle("Someone may have seen my old password", isOn: $fresh)
                    }
                }
                if let failure = model.failure {
                    Section { Text(failure).foregroundStyle(.red) }
                }
            }
            .navigationTitle(changing ? String(localized: "Change the Vault password") : String(localized: "Create a Vault password"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel", action: done).disabled(model.busy)
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(model.busy ? String(localized: "Saving…") : changing ? String(localized: "Change password") : String(localized: "Create password")) {
                        Task {
                            if await model.create(kind, secret: kind == .password ? password : generated, fresh: fresh) { done() }
                        }
                    }
                    .disabled(!ready || model.busy)
                }
            }
        }
        .interactiveDismissDisabled(model.busy)
    }
}

private struct VaultPasswordMeter: View {
    let score: Int

    private var label: String {
        [String(localized: "Too short"), String(localized: "Weak"), String(localized: "Fair"), String(localized: "Good"),
         String(localized: "Strong")][score]
    }

    private var color: Color { score >= 3 ? .green : score == 2 ? .orange : .red }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 4) {
                ForEach(1...4, id: \.self) { step in
                    RoundedRectangle(cornerRadius: 2).fill(score >= step ? color : Theme.muted.opacity(0.25)).frame(height: 4)
                }
            }
            Text(label).font(.system(size: 12)).foregroundStyle(Theme.muted)
        }
        .accessibilityElement(children: .combine)
    }
}

extension View {
    /// Reads whether the server offers the Vault password, and keeps the Vault key's reach whole on open.
    func vaultPassword(_ model: VaultPasswordModel, store: VaultStore, token: String, userId: String) -> some View {
        task(id: store.thisDevice.map { "\($0.id):\($0.state)" }) {
            model.attach(.live(token: token, userId: userId, trust: store.trust))
            await model.load()
            if store.canOpenItems { await model.syncOnOpen() }
        }
    }
}
