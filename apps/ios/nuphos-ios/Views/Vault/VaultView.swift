// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import SwiftUI

/// Account → Vault: the devices that hold this person's secrets, and the items shared with them.
/// Matches Desktop's Vault page, for one person's own vault.
struct VaultView: View {
    @State private var store: VaultStore
    @State private var approving: VaultAPI.Device?
    @State private var removing: VaultAPI.Device?
    @State private var confirming: VaultAPI.Device?
    @State private var deleting: VaultAPI.Summary?
    @State private var adding = false
    @State private var busy = false
    // Mexerica: devices and password fold until opened, or until something there waits.
    @State private var securityToggled: Bool?
    @State private var securityWaited = false
    @State private var actionError: String?

    // Mexerica: typed Vault entries (MEP-561).
    @State private var entries: VaultEntriesModel?
    // Mexerica: starting the Vault again (MEP-731).
    @State private var restart = VaultRestartModel()
    // Mexerica: the Vault password (MEP-1017).
    @State private var password = VaultPasswordModel()
    private let token: String
    private let userId: String

    init(token: String, userId: String) {
        _store = State(initialValue: VaultStore(token: token, userId: userId))
        self.token = token
        self.userId = userId
    }

    var body: some View {
        List {
            switch store.phase {
            case .loading:
                Section { ProgressView().frame(maxWidth: .infinity) }.listRowBackground(Theme.surface)
            case .failed(let message):
                Section {
                    Text("Couldn’t load your Vault. \(message)").foregroundStyle(Theme.body)
                    Button("Retry") { Task { await store.load() } }
                }
                .listRowBackground(Theme.surface)
            case .loaded:
                thisDeviceSection
                // What people come for first; what keeps the Vault safe comes after.
                if store.canOpenItems {
                    itemsSection
                    VaultSecurityRow(open: securityOpen, waiting: securityWaits) { securityToggled = !securityOpen }
                        .onChange(of: securityWaits, initial: true) { if securityWaits { securityWaited = true } }
                }
                if securityOpen {
                    VaultPasswordSection(model: password, store: store)
                    devicesSection
                }
                VaultRestartSection(model: restart, store: store, token: token, userId: userId)
            }
            if let actionError {
                Section { Text(actionError).foregroundStyle(.red) }.listRowBackground(Theme.surface)
            }
        }
        .scrollContentBackground(.hidden)
        .background(Theme.canvas)
        .navigationTitle("Vault")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if store.canOpenItems {
                ToolbarItem(placement: .primaryAction) {
                    Button { adding = true } label: { LucideIcon("plus") }.accessibilityLabel("Add")
                        .disabled(entries?.asked != true)
                }
            }
        }
        .task { await store.load() }
        // Made once per device key, before the section shows; started again when the devices change.
        .task(id: store.canOpenItems ? [store.mine?.deviceId ?? ""] + store.devices.map(\.id) : []) {
            guard store.canOpenItems, let deviceId = store.mine?.deviceId else { return }
            let model = entries?.client.deviceId == deviceId ? entries! : entriesModel(deviceId)
            entries = model
            await model.start()
        }
        .refreshable { await store.load() }
        .sheet(isPresented: $adding) {
            if let entries, entries.available {
                VaultAddSheet(model: entries, store: store)
            } else {
                VaultItemEditor(store: store, name: nil, value: "", seen: nil, sharedWith: nil)
            }
        }
        .alert(approveTitle, isPresented: shown($approving), presenting: approving) { device in
            Button("Approve") { run { try await store.approve(device, confirmed: store.fingerprint(of: device)) } }
            Button("Cancel", role: .cancel) {}
        } message: { device in
            Text("Approve only if this code is the one shown on that device.\n\n\(store.fingerprint(of: device))")
        }
        .alert(confirmTitle, isPresented: shown($confirming), presenting: confirming) { device in
            Button("They match") { run { try await store.confirm(device, entries: entries?.client) } }
            Button("Cancel", role: .cancel) {}
        } message: { device in
            Text("Open the Vault on \(device.name) and check that it shows this same code:\n\n\(store.fingerprint(of: device))\n\nConfirm only if they match: from then on, what you save here can be opened there too.")
        }
        .confirmationDialog("Remove this device?", isPresented: shown($removing), titleVisibility: .visible, presenting: removing) { device in
            Button("Remove", role: .destructive) { run { actionError = try await store.remove(device) } }
            Button("Cancel", role: .cancel) {}
        } message: { _ in
            Text("It can no longer read items that are shared with it from now on.") + Text(verbatim: "\n\n")
                + Text("Your other devices stop trusting it when they open the Vault. If it was lost or stolen, also end its sessions.")
        }
        .confirmationDialog("Delete this item?", isPresented: shown($deleting), titleVisibility: .visible, presenting: deleting) { item in
            Button("Delete", role: .destructive) { run { try await store.delete(item.name) } }
            Button("Cancel", role: .cancel) {}
        }
        .vaultRestart(restart, store: store, token: token, userId: userId)
        .vaultPassword(password, store: store, token: token, userId: userId)
        .vaultPrivacyCover()
    }

    /// The entries model for this iPhone's device key.
    private func entriesModel(_ deviceId: String) -> VaultEntriesModel {
        let store = store
        let userId = userId
        let model = VaultEntriesModel(client: EntryClient(
            api: EntryAPI(token: token), userId: userId, deviceId: deviceId,
            privateKey: { try VaultDeviceKey.load(for: userId, reason: String(localized: "Unlock your Vault to read this item.")) },
            devices: { await MainActor.run { store.devices } },
            confirmed: { listed, ref in
                try await MainActor.run {
                    guard let mine = store.mine else { return [] }
                    return try store.trust.confirmed(listed, me: mine, ref: ref)
                }
            }
        ))
        return model
    }

    private var confirmTitle: String {
        String(localized: "Confirm \(confirming?.name ?? "")")
    }

    private var approveTitle: String {
        approving.map { String(localized: "Approve \($0.name)?") } ?? ""
    }

    private var thisDeviceSection: some View {
        Section {
            if store.thisDevice == nil {
                Button("Add this iPhone to your Vault") { run { try await store.enroll() } }
                    .disabled(busy)
            } else if store.thisDevice?.state == .pending {
                VaultPasswordJoin(model: password, store: store) {
                    Text("Waiting for approval from a device already in your Vault.").foregroundStyle(Theme.body)
                }
            }
        } footer: {
            Text("Secrets are encrypted on your devices. Mexerica stores only ciphertext and can never read them.")
        }
        .listRowBackground(Theme.surface)
    }

    private var devicesSection: some View {
        Section("Devices") {
            ForEach(store.devices) { device in
                VStack(alignment: .leading, spacing: 3) {
                    HStack(spacing: 6) {
                        Text(device.name).font(.body.weight(.medium)).foregroundStyle(Theme.heading).lineLimit(1)
                        if device.id == store.mine?.deviceId { badge("This device") }
                        if device.state == .pending { badge("Waiting for approval") }
                    }
                    Text(store.fingerprint(of: device)).font(.footnote.monospaced()).foregroundStyle(Theme.muted)
                    if device.state == .pending && device.id != store.mine?.deviceId && store.canOpenItems {
                        Button("Approve…") { approving = device }.buttonStyle(.bordered).controlSize(.small).disabled(busy)
                    }
                    if store.canOpenItems, device.state == .enrolled, let mine = store.mine, !store.trust.isConfirmed(device, me: mine) {
                        ConfirmVaultDeviceRow { confirming = device }.disabled(busy)
                    }
                }
                .padding(.vertical, 2)
                .swipeActions {
                    Button("Remove", role: .destructive) { removing = device }
                }
            }
        }
        .listRowBackground(Theme.surface)
    }

    private var securityWaits: Bool {
        (password.status.available && password.status.set && !password.status.unlockedHere) || store.devices.contains { device in
            guard let mine = store.mine, device.id != mine.deviceId else { return false }
            return device.state == .pending || !store.trust.isConfirmed(device, me: mine)
        }
    }

    private var securityOpen: Bool { !store.canOpenItems || (securityToggled ?? securityWaited) }

    @ViewBuilder
    private var itemsSection: some View {
        let lines = (entries?.entries ?? []).map { VaultLine($0) } + store.items.map { VaultLine($0) }
        let loading = entries?.asked != true || (entries?.available == true && entries?.entries == nil && entries?.failure == nil)
        if loading || lines.isEmpty || entries?.failure != nil {
            Section {
                if let failure = entries?.failure {
                    Text(failure).foregroundStyle(.red)
                } else if loading {
                    ProgressView().frame(maxWidth: .infinity)
                } else {
                    Text("Your Vault is empty.").foregroundStyle(Theme.muted)
                }
            }
            .listRowBackground(Theme.surface)
        }
        if !lines.isEmpty {
            VaultListSections(lines: lines, onDelete: { deleting = $0 }) { line in
                switch line.source {
                case .entry(let entry): if let entries { VaultEntryView(model: entries, summary: entry) }
                case .item(let item): VaultItemView(store: store, name: item.name)
                }
            }
        }
    }

    private func badge(_ title: LocalizedStringKey) -> some View {
        Text(title)
            .font(.caption2.weight(.medium))
            .foregroundStyle(Theme.brandText)
            .padding(.horizontal, 6).padding(.vertical, 2)
            .background(Theme.brand.opacity(0.12), in: RoundedRectangle(cornerRadius: 4))
            .fixedSize()
    }

    private func shown<T>(_ value: Binding<T?>) -> Binding<Bool> {
        Binding { value.wrappedValue != nil } set: { if !$0 { value.wrappedValue = nil } }
    }

    private func run(_ work: @escaping () async throws -> Void) {
        busy = true
        actionError = nil
        Task {
            defer { busy = false }
            do { try await work() } catch VaultDeviceKey.Failure.cancelled {} catch { actionError = error.localizedDescription }
        }
    }
}
