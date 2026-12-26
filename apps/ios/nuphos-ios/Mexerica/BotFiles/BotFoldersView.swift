import SwiftUI

/// The sentence for a refused change, or [otherwise].
func botFolderProblem(_ error: Error, otherwise: String = String(localized: "Could not change the file")) -> String {
    switch (error as? BotStorageAPI.Failed)?.code {
    case "storage_folder_exists": String(localized: "A folder with this name already exists here.")
    case "drive_forbidden", "storage_read_only": String(localized: "You do not have permission to change everything in here.")
    case "drive_version_conflict": String(localized: "Someone changed this at the same time. Try again.")
    case "drive_no_place": String(localized: "Connect your own storage or open Mexerica on a computer to keep documents.")
    case "drive_host_offline": String(localized: "The computer that keeps this document is off. Try again when it is on.")
    case "drive_host_outdated": String(localized: "Update Mexerica on the computer that keeps the documents.")
    case "drive_choose_host": String(localized: "Choose which of your computers keeps your documents.")
    default: otherwise
    }
}

/// An inner folder of a Bot. The server keeps every one of them as it is, so it only opens (MEP-2204).
struct MexericaFolderRow: View {
    let path: String
    let onOpen: () -> Void

    var body: some View {
        Button(action: onOpen) {
            HStack {
                Label { Text(botPathName(path)) } icon: { Image(systemName: "folder") }
                    .frame(maxWidth: .infinity, alignment: .leading)
                Image(systemName: "lock.fill").font(.caption).foregroundStyle(.secondary).accessibilityLabel("Locked folder")
            }
            .frame(minHeight: 44)
        }
        .buttonStyle(.borderless)
        .accessibilityIdentifier("mexerica-folders-row")
    }
}

/// Names, moves or deletes what was asked. It stays open with the reason when the server refuses.
struct MexericaFolderSheet: View {
    let api: BotStorageAPI
    let ask: BotFolderAsk
    let siblings: [String]
    /// Folders only documents are in, which the list of files does not name.
    var known: [String] = []
    /// Takes the chosen folder instead of moving here, for a move of several items.
    var onPick: ((String) -> Void)?
    let onDone: () -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var typed = ""
    @State private var here: String?
    @State private var folders: [String]?
    @State private var problem: String?
    @State private var busy = false

    private var moves: Bool {
        switch ask {
        case .moveFile, .moveFolder, .moveDocument, .moveMany: true
        default: false
        }
    }
    private var drive: Bool { api.drive != nil }
    private var top: String? {
        if drive { return "" }
        if case .moveFolder = ask { return botFolderRoot }
        return nil
    }
    private var name: String? { if case .renameDocument = ask { driveValidTitle(typed) } else { botValidName(typed) } }
    private var taken: Bool { name.map { $0 != ask.name && siblings.contains($0) } ?? false }

    var body: some View {
        NavigationStack {
            Form {
                switch ask {
                case .deleteFolder:
                    Section { Text("Its files go to the trash and its documents are archived. You can restore both. Pages published from it leave the Wiki.") }
                case .trashFile: Section { Text("You can restore it from the trash until it is deleted for good.") }
                case .archiveDocument(let document): Section { Text(document.title); Text("Editing will be disabled until you restore the document.") }
                case .moveFile, .moveFolder, .moveDocument, .moveMany: destinations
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
        case .renameFolder, .renameFile, .renameDocument: Text("Rename")
        case .moveFolder, .moveFile, .moveDocument, .moveMany: Text("Move \(ask.name)")
        case .trashFile: Text("Move “\(ask.name)” to the trash?")
        case .archiveDocument: Text("Archive document?")
        case .deleteFolder: Text("Delete the folder “\(ask.name)”?")
        }
    }

    @ViewBuilder private var confirm: some View {
        switch ask {
        case .deleteFolder: Button("Delete", role: .destructive) { run() }
        case .trashFile: Button("Move to trash", role: .destructive) { run() }
        case .archiveDocument: Button("Archive") { run() }
        case .moveFile, .moveFolder, .moveDocument, .moveMany: Button("Move here") { run() }.disabled(!ask.canMove(to: here, drive: drive))
        case .create: Button("Create") { run() }.disabled(name == nil || taken)
        default: Button("Save") { if name == ask.name { dismiss() } else { run() } }.disabled(name == nil || taken)
        }
    }

    private var destinations: some View {
        Section {
            if let here {
                Text(drive ? driveFolderPath(here) : BotFilesFormat.path(here)).font(.caption)
                if here != top {
                    Button { let up = botPathParent(here); self.here = up.isEmpty ? top : up } label: {
                        Label { Text("Back") } icon: { Image(systemName: "chevron.left") }
                    }
                }
            }
            if let folders {
                ForEach(folders.filter { !moving($0) }, id: \.self) { path in
                    Button { here = path } label: {
                        Label { Text(drive || path.contains("/") ? botPathName(path) : BotFilesFormat.folder(path)) } icon: { Image(systemName: "folder") }
                    }
                }
            } else {
                ProgressView()
            }
        }
    }

    /// A folder being moved is no destination.
    private func moving(_ path: String) -> Bool {
        if case .moveMany(let asks) = ask { return asks.contains(.moveFolder(path)) }
        return ask == .moveFolder(path)
    }

    private func load() async {
        guard let at = here ?? top else { folders = botFolders; return }
        folders = nil
        do {
            let inside = try await api.list(at).folders
            let found = (inside + driveFolders(in: known, at: at).filter { !inside.contains($0) }).map { botPathIn(at, $0) }
            if !Task.isCancelled { folders = found }
        } catch {
            guard !Task.isCancelled else { return }
            folders = []
            problem = String(localized: "Could not load the files")
        }
    }

    private func run() {
        guard !busy else { return }
        if let onPick {
            onPick(here ?? "")
            dismiss()
            return
        }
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
