import SwiftUI

/// Account -> "Action approval": how new conversations on this device start (MEP-1429).
struct ActionApprovalSettingsSection: View {
    let model: ApprovalDefaultModel

    var body: some View {
        Section {
            Picker("Action approval", selection: Binding(get: { model.mode }, set: { model.pick($0) })) {
                choice("Approve automatically", help: "Bots act without asking. Dangerous commands still ask for confirmation.")
                    .tag(PermissionMode.bypass)
                choice("Ask first", help: "Bots ask before actions that change something.")
                    .tag(PermissionMode.auto)
            }
            .pickerStyle(.inline)
            .labelsHidden()
            .accessibilityIdentifier("mexerica.actionApproval")
        } header: {
            Text("Action approval")
        } footer: {
            Text("How new conversations on this device start. Each conversation can still change it in its composer.")
        }
        .listRowBackground(Theme.surface)
    }

    private func choice(_ title: LocalizedStringKey, help: LocalizedStringKey) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title)
            Text(help).font(.footnote).foregroundStyle(.secondary)
        }
    }
}

extension View {
    /// Once, for someone who never picked, on a server that checks destructive commands.
    func mexericaApprovalNotice(_ model: ApprovalDefaultModel?, openAccount: @escaping () -> Void) -> some View {
        let account = Text("Account")
        return alert(
            "Actions are now approved automatically",
            isPresented: Binding(get: { model?.noticeDue == true }, set: { if !$0 { model?.noticeDue = false } })
        ) {
            Button("OK", role: .cancel) {}
            Button("Open \(account)", action: openAccount)
        } message: {
            Text("Dangerous commands still ask for confirmation. You can change this in \(account).")
        }
    }
}
