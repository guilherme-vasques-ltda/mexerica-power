import SwiftUI

/// The sentence for a refused change of a folder or a file.
private func botFolderProblem(_ error: Error) -> String {
    switch (error as? BotStorageAPI.Failed)?.code {
    case "storage_folder_exists": String(localized: "A folder with this name already exists here.")
    case "drive_forbidden", "storage_read_only": String(localized: "You do not have permission to change everything in here.")
    default: String(localized: "Could not change the file")
    }
}

/// An inner folder, with what can be done to it when `onAsk` is there.
struct MexericaFolderRow: View {
    let path: String
    let onOpen: () -> Void
    let onAsk: ((BotFolderAsk) -> Void)?

    var body: some View {
        HStack {
            Button(action: onOpen) {
                Label { Text(botPathName(path)) } icon: { Image(systemName: "folder") }
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .buttonStyle(.borderless)
            if let onAsk {
                Menu {
                    Button("Rename") { onAsk(.renameFolder(path)) }
                    Button("Move") { onAsk(.moveFolder(path)) }
                    Button("Delete", role: .destructive) { onAsk(.deleteFolder(path)) }
                } label: {
                    Image(systemName: "ellipsis").frame(minWidth: 44, minHeight: 44)
                }
                .accessibilityLabel(Text("Actions for \(botPathName(path))"))
            }
        }
        .accessibilityIdentifier("mexerica-folders-row")
    }
}

/// Names, moves or deletes what was asked. It stays open with the reason when the server refuses.
struct MexericaFolderSheet: View {
    let api: BotStorageAPI
    let ask: BotFolderAsk
    let siblings: [String]
    let onDone: () -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var typed = ""
    @State private var here: String?
    @State private var folders: [String]?
    @State private var problem: String?
    @State private var busy = false

    private var moves: Bool {
        switch ask {
        case .moveFile, .moveFolder: true
        default: false
        }
    }
    private var top: String? { if case .moveFolder = ask { botFolderRoot } else { nil } }
    private var name: String? { botValidName(typed) }
    private var taken: Bool { name.map { $0 != ask.name && siblings.contains($0) } ?? false }

    var body: some View {
        NavigationStack {
            Form {
                switch ask {
                case .deleteFolder:
                    Section { Text("Its files go to the trash and its documents are archived. You can restore both. Pages published from it leave the Wiki.") }
                case .moveFile, .moveFolder: destinations
                default:
                    Section {
                        TextField("Name", text: $typed).accessibilityIdentifier("mexerica-folders-name")
                        if taken {
                            warning(String(localized: "A folder with this name already exists here."))
                        } else if name == nil, !typed.trimmingCharacters(in: .whitespaces).isEmpty {
                            warning(String(localized: "This name has a character that cannot be used."))
                        }
                    }
                }
                if let problem { Section { warning(problem) } }
            }
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { confirm.disabled(busy).accessibilityIdentifier("mexerica-folders-confirm") }
            }
        }
        .presentationDetents([.medium, .large])
        .interactiveDismissDisabled(busy)
        .onAppear { typed = ask.name; here = top }
        .task(id: here ?? "") { if moves { await load() } }
    }

    private func warning(_ text: String) -> some View { Text(text).font(.caption).foregroundStyle(.red) }

    private var title: Text {
        switch ask {
        case .create: Text("New folder")
        case .renameFolder, .renameFile: Text("Rename")
        case .moveFolder, .moveFile: Text("Move \(ask.name)")
        case .deleteFolder: Text("Delete the folder “\(ask.name)”?")
        }
    }

    @ViewBuilder private var confirm: some View {
        switch ask {
        case .deleteFolder: Button("Delete", role: .destructive) { run() }
        case .moveFile, .moveFolder: Button("Move here") { run() }.disabled(!ask.canMove(to: here))
        case .create: Button("Create") { run() }.disabled(name == nil || taken)
        default: Button("Save") { if name == ask.name { dismiss() } else { run() } }.disabled(name == nil || taken)
        }
    }

    private var destinations: some View {
        Section {
            if let here {
                Text(BotFilesFormat.path(here)).font(.caption)
                if here != top {
                    Button { let up = botPathParent(here); self.here = up.isEmpty ? nil : up } label: {
                        Label { Text("Back") } icon: { Image(systemName: "chevron.left") }
                    }
                }
            }
            if let folders {
                ForEach(folders.filter { ask != .moveFolder($0) }, id: \.self) { path in
                    Button { here = path } label: {
                        Label { Text(path.contains("/") ? botPathName(path) : BotFilesFormat.folder(path)) } icon: { Image(systemName: "folder") }
                    }
                }
            } else {
                ProgressView()
            }
        }
    }

    private func load() async {
        guard let at = here ?? top else { folders = botFolders; return }
        folders = nil
        do {
            let found = try await api.list(at).folders.map { "\(at)/\($0)" }
            if !Task.isCancelled { folders = found }
        } catch {
            guard !Task.isCancelled else { return }
            folders = []
            problem = String(localized: "Could not load the files")
        }
    }

    private func run() {
        guard !busy else { return }
        busy = true
        problem = nil
        Task {
            do {
                try await api.perform(ask, name: name ?? "", folder: here ?? "")
                onDone()
                dismiss()
            } catch {
                problem = botFolderProblem(error)
            }
            busy = false
        }
    }
}
