import SwiftUI

/// The personal and the team Drive (MEP-1833), with the folders and actions of the computer.
struct MexericaDriveView: View {
    let token: String
    let teamId: String
    let userId: String
    let capabilities: StorageCapabilities
    let onClose: () -> Void

    private enum Shown: String, CaseIterable { case active, archived, trash }
    private struct Place: Hashable {
        var scope = DriveScope.personal
        var shown = Shown.active
        var folder = ""
    }

    @State private var place = Place()
    @State private var documents: [DriveEntry] = []
    @State private var listing: FileListing?
    /// The place what is on screen was read for; another one shows nothing of it.
    @State private var loaded: Place?
    @State private var incomplete = false
    @State private var failure: String?
    @State private var busy = false
    @State private var version = 0
    @State private var ask: BotFolderAsk?
    @State private var creating = false
    @State private var opened: String?
    @State private var running: [BotExport] = []
    @State private var ready: [BotExport] = []

    private var api: BotStorageAPI {
        BotStorageAPI(token: token, teamId: teamId, bot: "", base: NuphosAPI.baseURL(for: token), clientHeader: AgentChatAPI.clientVersion,
                      consentVersion: AccountAPI.aiConsentVersion, drive: place.scope)
    }
    private var canWrite: Bool { listing?.canWrite == true }
    private var holdsFolders: Bool {
        place.shown == .active && botCanHoldFolders(place.folder, canWrite: canWrite, capabilities: capabilities, drive: true)
    }
    private var rows: DriveRows {
        DriveRows(documents: documents, listing: listing, scope: place.scope, folder: place.folder, archived: place.shown == .archived)
    }

    var body: some View {
        NavigationStack {
            List {
                Section { choices }
                if incomplete {
                    HStack {
                        Text("Some items could not be loaded.").foregroundStyle(.red)
                        Spacer()
                        Button("Try again") { version += 1 }
                    }
                }
                if let failure { Text(failure).foregroundStyle(.red) }
                if loaded == place { content } else { ProgressView() }
            }
            .accessibilityIdentifier("mexerica-drive")
            .navigationTitle("Drive")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(action: onClose) { MexericaIcon("x", size: 17).foregroundStyle(Theme.heading).frame(width: 44, height: 44) }
                        .accessibilityLabel("Close")
                }
            }
            .task(id: "\(place.hashValue)-\(version)") { await load() }
            .refreshable { await load() }
            .navigationDestination(item: $opened) { id in
                MexericaDriveDocumentView(api: api, id: id) { version += 1 }
            }
            .sheet(item: $ask) { asked in
                MexericaFolderSheet(api: api, ask: asked, siblings: siblings(of: asked), known: knownFolders) { version += 1 }
            }
            .sheet(isPresented: $creating) {
                MexericaNewDocumentSheet(api: api, folder: place.folder) { id in
                    version += 1
                    opened = id
                }
            }
            .sheet(item: Binding(get: { ready.first }, set: { if $0 == nil, !ready.isEmpty { ready.removeFirst().discard() } })) { export in
                if let file = export.file { ShareFile(url: file).onDisappear { export.discard() } }
            }
        }
        .onDisappear {
            (running + ready).forEach { $0.discard() }
            running = []
            ready = []
        }
    }

    private var choices: some View {
        VStack(alignment: .leading, spacing: Theme.Space.small) {
            HStack(spacing: 8) {
                chip(Text("Personal"), "personal", place.scope == .personal) { go(Place(scope: .personal, shown: place.shown)) }
                chip(Text("Team"), "team", place.scope == .team) { go(Place(scope: .team, shown: place.shown)) }
            }
            HStack(spacing: 8) {
                chip(Text("Active"), "active", place.shown == .active) { go(Place(scope: place.scope, shown: .active)) }
                chip(Text("Archived"), "archived", place.shown == .archived) { go(Place(scope: place.scope, shown: .archived)) }
                chip(Text("Trash"), "trash", place.shown == .trash) { go(Place(scope: place.scope, shown: .trash)) }
            }
        }
        .listRowBackground(Color.clear)
        .listRowInsets(EdgeInsets())
    }

    private func chip(_ title: Text, _ id: String, _ selected: Bool, _ action: @escaping () -> Void) -> some View {
        MexericaChip(title: title, selected: selected, action: action).accessibilityIdentifier("mexerica-drive-\(id)")
    }

    private func go(_ next: Place) {
        failure = nil
        place = next
    }

    @ViewBuilder private var content: some View {
        let rows = rows
        let inTrash = place.shown == .trash
        if place.shown == .active, canWrite {
            Section {
                Button { creating = true } label: {
                    Label { Text("New document") } icon: { Image(systemName: "doc.badge.plus") }.frame(minHeight: 44)
                }
                .accessibilityIdentifier("mexerica-drive-new-document")
                if holdsFolders {
                    Button { ask = .create(inside: place.folder) } label: {
                        Label { Text("New folder") } icon: { Image(systemName: "folder.badge.plus") }.frame(minHeight: 44)
                    }
                    .accessibilityIdentifier("mexerica-folders-new")
                }
                MexericaUploadFile(api: api, folder: place.folder) { version += 1 }
            }
            .disabled(busy)
        }
        Section {
            if inTrash {
                Text("Files in the trash still take up space. Restore them or delete them for good.").font(.caption).foregroundStyle(.secondary)
            }
            if !place.folder.isEmpty {
                Button { go(Place(scope: place.scope, shown: place.shown, folder: botPathParent(place.folder))) } label: {
                    Label { Text("Back") } icon: { Image(systemName: "chevron.backward") }
                }
                .accessibilityIdentifier("mexerica-drive-up")
                Text(driveFolderPath(place.folder)).font(.caption)
            }
            ForEach(rows.folders, id: \.self) { name in
                let path = botPathIn(place.folder, name)
                MexericaFolderRow(path: path, onOpen: { go(Place(scope: place.scope, shown: place.shown, folder: path)) },
                                  onAsk: holdsFolders ? { ask = $0 } : nil)
            }
            ForEach(rows.documents) { document in documentRow(document) }
            ForEach(rows.files) { file in
                MexericaFileRow(file: file, inTrash: inTrash, canWrite: canWrite, path: driveFolderPath, onDownload: { download(file) },
                                onTrash: { ask = .trashFile(file) }, onAsk: { ask = $0 }, onRestore: { change { try await $0.restore(file.id) } })
            }
            if rows.isEmpty, !incomplete {
                Text(inTrash ? LocalizedStringKey("The trash is empty") : LocalizedStringKey("Nothing in this folder")).foregroundStyle(.secondary)
                    .accessibilityIdentifier("mexerica-drive-empty")
            }
        }
    }

    /// A document in its folder, with only what this person may do to it.
    private func documentRow(_ document: DriveEntry) -> some View {
        let shared = document.shared(with: userId)
        let writes = document.canEdit && !document.archived
        return HStack {
            Button { opened = document.id } label: {
                Label {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(document.title).lineLimit(1)
                        Text((shared ? [String(localized: "Shared with me")] : []).appending(BotFilesFormat.date(document.updatedAt)).joined(separator: " · "))
                            .font(.caption).foregroundStyle(.secondary)
                    }
                } icon: { Image(systemName: "doc.text") }
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .buttonStyle(.borderless)
            .accessibilityIdentifier("mexerica-drive-document")
            if writes || document.canManage {
                Menu {
                    if writes { Button("Rename") { ask = .renameDocument(document) } }
                    if writes, !shared { Button("Move") { ask = .moveDocument(document) } }
                    if document.canManage {
                        if document.archived {
                            Button("Restore") { change { try await $0.setArchived(document.id, false) } }
                        } else {
                            Button("Archive") { ask = .archiveDocument(document) }
                        }
                    }
                } label: {
                    Image(systemName: "ellipsis").frame(minWidth: 44, minHeight: 44)
                }
                .accessibilityLabel(Text("Actions for \(document.title)"))
                .disabled(busy)
            }
        }
    }

    /// The folders beside the one being named; a file or a document may share a folder's name.
    private func siblings(of asked: BotFolderAsk) -> [String] {
        switch asked {
        case .create, .renameFolder: rows.folders
        default: []
        }
    }

    private var knownFolders: [String] {
        documents.filter { $0.scope == place.scope.rawValue && !$0.archived && !$0.shared(with: userId) }.map(\.folder)
    }

    /// Reads the documents and the files apart: what arrived shows even when the other failed.
    private func load() async {
        let (here, api) = (place, api)
        async let documents: [DriveEntry]? = here.shown == .trash ? [] : try? await api.documents()
        async let listing: FileListing? = {
            switch here.shown {
            case .active: try? await api.list(here.folder)
            case .trash: try? await api.trashList()
            case .archived: FileListing.empty
            }
        }()
        let (read, files) = await (documents, listing)
        guard !Task.isCancelled, here == place else { return }
        self.documents = read ?? []
        self.listing = files
        incomplete = read == nil || files == nil
        loaded = here
    }

    private func change(_ action: @escaping (BotStorageAPI) async throws -> Void) {
        guard !busy else { return }
        busy = true
        failure = nil
        Task { [api] in
            do {
                try await action(api)
            } catch {
                failure = botFolderProblem(error, otherwise: String(localized: "Could not save the change. Try again."))
            }
            busy = false
            version += 1
        }
    }

    private func download(_ file: StoredFile) {
        let export = BotExport()
        running.append(export)
        failure = nil
        export.start({ [api] folder in try await api.download(file.id, name: file.name, into: folder) }) { shared in
            running.removeAll { $0 === export }
            if shared {
                ready.append(export)
            } else if (export.error as? BotStorageAPI.Failed)?.deviceOff == true {
                failure = String(localized: "The computer that keeps this document is off. Try again when it is on.")
            } else {
                failure = String(localized: "Could not download the file")
            }
        }
    }
}

private extension [String] {
    func appending(_ text: String) -> [String] { text.isEmpty ? self : self + [text] }
}

/// The title of a new document. When the server asks which computer keeps it, the choice shows and the title stays.
private struct MexericaNewDocumentSheet: View {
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
