import SwiftUI

/// The title of a new document. When the server asks which computer keeps it, the choice shows and the title stays.
struct MexericaNewDocumentSheet: View {
    let api: BotStorageAPI
    let folder: String
    let onCreated: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var typed = ""
    @State private var hosts: [DriveHost]?
    @State private var host: String?
    @State private var problem: String?
    @State private var busy = false

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("Title", text: $typed).disabled(busy).accessibilityIdentifier("mexerica-drive-name")
                    if let problem { Text(problem).font(.caption).foregroundStyle(.red) }
                }
                if let hosts {
                    Section("Computer that keeps your documents") {
                        ForEach(hosts) { choice in
                            Button { host = choice.id } label: {
                                HStack {
                                    Text(label(choice)).foregroundStyle(choice.state == "ready" ? Theme.heading : Theme.muted)
                                    Spacer()
                                    if host == choice.id { Image(systemName: "checkmark").accessibilityHidden(true) }
                                }
                            }
                            .disabled(choice.state != "ready" || busy)
                            .accessibilityAddTraits(host == choice.id ? .isSelected : [])
                        }
                    }
                }
            }
            .navigationTitle("New document")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() }.disabled(busy) }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Create") { create() }
                        .disabled(busy || driveValidTitle(typed) == nil || (hosts != nil && host == nil))
                        .accessibilityIdentifier("mexerica-drive-create")
                }
            }
        }
        .presentationDetents([.medium, .large])
        .interactiveDismissDisabled(busy)
    }

    private func label(_ host: DriveHost) -> String {
        switch host.state {
        case "ready": host.label
        case "outdated": String(localized: "\(host.label) · needs an update")
        default: String(localized: "\(host.label) · off")
        }
    }

    private func create() {
        guard !busy, let title = driveValidTitle(typed) else { return }
        busy = true
        problem = nil
        Task {
            do {
                let made = try await api.createDocument(in: folder, title: title, host: host)
                dismiss()
                onCreated(made.entry.id)
            } catch {
                problem = botFolderProblem(error, otherwise: String(localized: "Could not create the document. Check the folder and your access."))
                if (error as? BotStorageAPI.Failed)?.code == "drive_choose_host" {
                    host = nil
                    hosts = try? await api.documentHosts()
                }
            }
            busy = false
        }
    }
}
