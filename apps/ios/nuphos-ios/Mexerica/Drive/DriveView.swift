import SwiftUI

extension BotStorageAPI {
    static func drive(_ scope: DriveScope, token: String, teamId: String) -> BotStorageAPI {
        BotStorageAPI(token: token, teamId: teamId, bot: "", base: NuphosAPI.baseURL(for: token), clientHeader: AgentChatAPI.clientVersion,
                      consentVersion: AccountAPI.aiConsentVersion, drive: scope)
    }
}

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

    @State private var place: Place
    @State private var documents: [DriveEntry] = []
    @State private var listing: FileListing?
    /// The place what is on screen was read for; another one shows nothing of it.
    @State private var loaded: Place?
    @State private var incomplete = false
    @State private var failure: String?
    @State private var notice: String?
    @State private var busy = false
    @State private var version = 0
    @State private var ask: BotFolderAsk?
    @State private var creating = false
    @State private var opened: String?
    @State private var detailed: DriveItem?
    @State private var wanted: StoredFile?
    @State private var order = DriveOrder.name
    /// The ids of the items picked to move; nil outside a selection.
    @State private var picked: Set<String>?
    @State private var movingPicked: BotFolderAsk?
    @AppStorage("mexerica.drive.grid") private var grid = true

    init(token: String, teamId: String, userId: String, capabilities: StorageCapabilities, scope: DriveScope = .personal, folder: String = "",
         onClose: @escaping () -> Void) {
        self.token = token
        self.teamId = teamId
        self.userId = userId
        self.capabilities = capabilities
        self.onClose = onClose
        _place = State(initialValue: Place(scope: scope, folder: folder))
    }

    private var api: BotStorageAPI { .drive(place.scope, token: token, teamId: teamId) }
    private var canWrite: Bool { listing?.canWrite == true }
    private var holdsFolders: Bool {
        place.shown == .active && botCanHoldFolders(place.folder, canWrite: canWrite, capabilities: capabilities, drive: true)
    }
    private var rows: DriveRows {
        DriveRows(documents: documents, listing: listing, scope: place.scope, folder: place.folder, archived: place.shown == .archived)
    }
    private var items: [DriveItem] { loaded == place ? driveItems(rows, in: place.folder, order: order) : [] }

    var body: some View {
        NavigationStack {
            Group {
                if grid { gridContent } else { listContent }
            }
            .accessibilityIdentifier("mexerica-drive")
            .navigationTitle("Drive")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(action: onClose) { MexericaIcon("x", size: 17).foregroundStyle(Theme.heading).frame(width: 44, height: 44) }
                        .accessibilityLabel("Close")
                }
                if picked != nil {
                    ToolbarItem(placement: .primaryAction) { Button("Cancel") { picked = nil }.accessibilityIdentifier("mexerica-drive-select-cancel") }
                } else if items.contains(where: { move($0) != nil }) {
                    ToolbarItem(placement: .primaryAction) { Button("Select") { picked = [] }.accessibilityIdentifier("mexerica-drive-select") }
                }
            }
            .safeAreaInset(edge: .bottom, spacing: 0) { bottomBar }
            .task(id: "\(place.hashValue)-\(version)") { await load() }
            .refreshable { await load() }
            .navigationDestination(item: $opened) { id in
                MexericaDriveDocumentView(api: api, id: id) { version += 1 }
            }
            .sheet(item: $ask) { asked in
                MexericaFolderSheet(api: api, ask: asked, siblings: siblings(of: asked), known: knownFolders) { version += 1 }
            }
            .sheet(item: $movingPicked) { asked in
                MexericaFolderSheet(api: api, ask: asked, siblings: [], known: knownFolders, onPick: movePicked) {}
            }
            .sheet(item: $detailed) { item in
                DriveDetailsView(item: item, api: api, userId: userId, documents: documents, onPrimary: primary(item)) { detailed = nil }
            }
            .sheet(isPresented: $creating) {
                MexericaNewDocumentSheet(api: api, folder: place.folder) { id in
                    version += 1
                    opened = id
                }
            }
            .modifier(DriveDownloads(api: api, wanted: $wanted, failure: $failure))
        }
    }

    // MARK: Layout

    private var gridContent: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Space.small) {
                header
                if loaded == place {
                    writing
                    controls
                    path
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 104), spacing: 10, alignment: .top)], spacing: 10) {
                        ForEach(items) { cell($0) }
                    }
                    empty
                } else {
                    ProgressView().frame(maxWidth: .infinity)
                }
            }
            .padding()
        }
    }

    private var listContent: some View {
        List {
            Section { header }
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets(top: 8, leading: 16, bottom: 8, trailing: 16))
            if loaded == place {
                if place.shown == .active, canWrite, picked == nil { Section { writing } }
                Section {
                    controls
                    path
                    ForEach(items) { item in cell(item).swipeActions(edge: .trailing) { swipes(item) } }
                    empty
                }
            } else {
                ProgressView()
            }
        }
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: Theme.Space.small) {
            HStack(spacing: 8) {
                chip(Text("Personal"), "personal", place.scope == .personal) { go(Place(scope: .personal, shown: place.shown)) }
                chip(Text("Team"), "team", place.scope == .team) { go(Place(scope: .team, shown: place.shown)) }
            }
            HStack(spacing: 8) {
                chip(Text("drive.active"), "active", place.shown == .active) { go(Place(scope: place.scope, shown: .active)) }
                chip(Text("Archived"), "archived", place.shown == .archived) { go(Place(scope: place.scope, shown: .archived)) }
                chip(Text("Trash"), "trash", place.shown == .trash) { go(Place(scope: place.scope, shown: .trash)) }
            }
            if incomplete {
                HStack {
                    Text("Some items could not be loaded.").foregroundStyle(.red)
                    Spacer()
                    Button("Try again") { version += 1 }.buttonStyle(.borderless)
                }
            }
            if picked == nil { failureText }
        }
    }

    @ViewBuilder private var writing: some View {
        if place.shown == .active, canWrite, picked == nil {
            VStack(alignment: .leading, spacing: 0) {
                Button { creating = true } label: {
                    Label { Text("New document") } icon: { Image(systemName: "doc.badge.plus") }.frame(minHeight: 44)
                }
                .buttonStyle(.borderless)
                .accessibilityIdentifier("mexerica-drive-new-document")
                if holdsFolders {
                    Button { ask = .create(inside: place.folder) } label: {
                        Label { Text("New folder") } icon: { Image(systemName: "folder.badge.plus") }.frame(minHeight: 44)
                    }
                    .buttonStyle(.borderless)
                    .accessibilityIdentifier("mexerica-folders-new")
                }
                MexericaUploadFile(api: api, folder: place.folder) { version += 1 }
                    .buttonStyle(.borderless)
            }
            .disabled(busy)
        }
    }

    private var controls: some View {
        HStack {
            Menu {
                Picker("Sort", selection: $order) {
                    ForEach(driveOrders(items), id: \.self) { orderTitle($0).tag($0) }
                }
            } label: {
                Label { orderTitle(order) } icon: { Image(systemName: "arrow.up.arrow.down") }.frame(minHeight: 44)
            }
            .accessibilityLabel(Text("Sort"))
            .accessibilityIdentifier("mexerica-drive-sort")
            Spacer()
            view(Text("Grid"), "square.grid.2x2", "grid", selected: grid) { grid = true }
            view(Text("List"), "list.bullet", "list", selected: !grid) { grid = false }
        }
        .buttonStyle(.borderless)
    }

    private func view(_ title: Text, _ symbol: String, _ id: String, selected: Bool, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol)
                .foregroundStyle(selected ? Theme.actionPrimary : Theme.muted)
                .frame(minWidth: 44, minHeight: 44)
        }
        .accessibilityLabel(title)
        .accessibilityAddTraits(selected ? .isSelected : [])
        .accessibilityIdentifier("mexerica-drive-\(id)")
    }

    private func orderTitle(_ order: DriveOrder) -> Text {
        switch order {
        case .name: Text("Name (A–Z)")
        case .reverse: Text("Name (Z–A)")
        case .modified: Text("Last modified")
        case .size: Text("Size")
        }
    }

    @ViewBuilder private var path: some View {
        if !place.folder.isEmpty {
            Button { go(Place(scope: place.scope, shown: place.shown, folder: botPathParent(place.folder))) } label: {
                Label { Text("Back") } icon: { Image(systemName: "chevron.backward") }.frame(minHeight: 44)
            }
            .buttonStyle(.borderless)
            .accessibilityIdentifier("mexerica-drive-up")
            Text(driveFolderPath(place.folder)).font(.caption)
        }
    }

    @ViewBuilder private var empty: some View {
        if items.isEmpty, !incomplete {
            Text(place.shown == .trash ? LocalizedStringKey("The trash is empty") : LocalizedStringKey("Nothing in this folder"))
                .foregroundStyle(.secondary)
                .accessibilityIdentifier("mexerica-drive-empty")
        }
    }

    @ViewBuilder private var bottomBar: some View {
        if let picked {
            VStack(alignment: .leading, spacing: Theme.Space.small) {
                failureText
                HStack {
                    (picked.count == 1 ? Text("1 selected") : Text("\(picked.count) selected"))
                    Spacer()
                    Button("Move") {
                        let asks = items.filter { picked.contains($0.id) }.compactMap { move($0) }
                        if !asks.isEmpty { movingPicked = .moveMany(asks) }
                    }
                    .prominentButton()
                    .disabled(picked.isEmpty || busy)
                    .accessibilityIdentifier("mexerica-drive-move-selected")
                }
            }
            .padding()
            .background(.bar)
        } else if let notice {
            Text(notice)
                .padding(.horizontal, 16).padding(.vertical, 10)
                .background(.bar, in: Capsule())
                .padding(.bottom, 8)
                .accessibilityIdentifier("mexerica-drive-notice")
                .task(id: notice) {
                    try? await Task.sleep(for: .seconds(2))
                    if !Task.isCancelled { self.notice = nil }
                }
        }
    }

    @ViewBuilder private var failureText: some View {
        if let failure { Text(failure).foregroundStyle(.red).accessibilityIdentifier("mexerica-drive-failure") }
    }

    private func chip(_ title: Text, _ id: String, _ selected: Bool, _ action: @escaping () -> Void) -> some View {
        MexericaChip(title: title, selected: selected, action: action).accessibilityIdentifier("mexerica-drive-\(id)")
    }

    // MARK: Items

    private func cell(_ item: DriveItem) -> some View {
        let selectable = move(item) != nil
        let locked = if case .folder(let path) = item { driveLocked(path, lockedFolders: listing?.lockedFolders) } else { false }
        var hasActions = true
        if case .file = item, place.shown == .trash { hasActions = canWrite }
        return DriveItemCell(item: item, grid: grid, locked: locked, detail: detail(item), picked: picked.map { $0.contains(item.id) },
                             selectable: selectable, hasActions: hasActions, onTap: { tap(item) }) { actions(item) }
    }

    private func detail(_ item: DriveItem) -> String {
        switch item {
        case .folder: return ""
        case .document(let document):
            let shared = document.shared(with: userId) ? String(localized: "Shared with me") : ""
            return [shared, BotFilesFormat.date(document.updatedAt)].filter { !$0.isEmpty }.joined(separator: " · ")
        case .file(let file):
            var details = [BotFilesFormat.size(file.size)]
            if place.shown == .trash { details.append(driveFolderPath(file.folder)) }
            if place.shown == .trash, let purge = file.purgeAfter { details.append(String(localized: "Deleted for good on \(BotFilesFormat.date(purge))")) }
            if !file.ready { details.append(String(localized: "Not available")) }
            return details.joined(separator: " · ")
        }
    }

    private func tap(_ item: DriveItem) {
        if picked != nil {
            if picked?.remove(item.id) == nil { picked?.insert(item.id) }
            return
        }
        switch item {
        case .folder(let path): go(Place(scope: place.scope, shown: place.shown, folder: path))
        case .document(let document): opened = document.id
        case .file: if place.shown != .trash { detailed = item }
        }
    }

    /// What the details sheet does, after closing.
    private func primary(_ item: DriveItem) -> (() -> Void)? {
        if case .file(let file) = item, !file.ready { return nil }
        return {
            detailed = nil
            switch item {
            case .folder(let path): go(Place(scope: place.scope, shown: place.shown, folder: path))
            case .document(let document): opened = document.id
            case .file(let file): wanted = file
            }
        }
    }

    /// Only what this person may do to it: the server refuses the rest.
    @ViewBuilder private func actions(_ item: DriveItem) -> some View {
        switch item {
        case .folder(let path):
            Button("Open folder") { tap(item) }
            Button("Details") { detailed = item }
            copyLink(item)
            if holdsFolders, !driveLocked(path, lockedFolders: listing?.lockedFolders) {
                Button("Rename") { ask = .renameFolder(path) }
                Button("Move") { ask = .moveFolder(path) }
                Button("Delete", role: .destructive) { ask = .deleteFolder(path) }
            }
        case .document(let document):
            let shared = document.shared(with: userId)
            let writes = document.canEdit && !document.archived
            Button("Open") { opened = document.id }
            Button("Details") { detailed = item }
            copyLink(item)
            if writes { Button("Rename") { ask = .renameDocument(document) } }
            if writes, !shared { Button("Move") { ask = .moveDocument(document) } }
            if document.canManage {
                if document.archived {
                    Button("Restore") { change { try await $0.setArchived(document.id, false) } }
                } else {
                    Button("Archive") { ask = .archiveDocument(document) }
                }
            }
        case .file(let file):
            if place.shown == .trash {
                if canWrite { Button("Restore") { change { try await $0.restore(file.id) } } }
            } else {
                if file.ready { Button("Download") { wanted = file } }
                Button("Details") { detailed = item }
                copyLink(item)
                if canWrite {
                    Button("Rename") { ask = .renameFile(file) }
                    Button("Move") { ask = .moveFile(file) }
                    Button("Move to trash", role: .destructive) { ask = .trashFile(file) }
                }
            }
        }
    }

    @ViewBuilder private func swipes(_ item: DriveItem) -> some View {
        if case .file(let file) = item, picked == nil {
            if place.shown == .trash {
                if canWrite { Button("Restore") { change { try await $0.restore(file.id) } } }
            } else {
                if canWrite { Button("Move to trash", role: .destructive) { ask = .trashFile(file) } }
                if file.ready { Button("Download") { wanted = file }.tint(.blue) }
            }
        }
    }

    @ViewBuilder private func copyLink(_ item: DriveItem) -> some View {
        if let filter = driveLinkFilter(item, scope: place.scope, userId: userId, fileLinks: listing?.fileLinks == true),
           let url = DriveLinkPage(teamId: teamId, filter: filter).url {
            Button("Copy link") {
                UIPasteboard.general.string = url.absoluteString
                notice = String(localized: "Link copied")
            }
        }
    }

    // MARK: Changes

    private func move(_ item: DriveItem) -> BotFolderAsk? {
        driveMove(item, userId: userId, canWrite: place.shown == .active && canWrite, holdsFolders: holdsFolders, lockedFolders: listing?.lockedFolders)
    }

    private func movePicked(to folder: String) {
        guard !busy, case .moveMany(let asks) = movingPicked else { return }
        busy = true
        failure = nil
        let chosen = items.compactMap { item in move(item).map { (id: item.id, ask: $0) } }.filter { asks.contains($0.ask) }
        Task { [api] in
            let failed = await api.moveEach(chosen.map(\.ask), to: folder)
            if let first = failed.first {
                picked = Set(chosen.filter { item in failed.contains { $0.ask == item.ask } }.map(\.id))
                let reason = botFolderProblem(first.error, otherwise: String(localized: "Could not save the change. Try again."))
                failure = driveFailedNames(failed.map(\.ask.name)) + ": " + reason
            } else {
                picked = nil
                notice = String(localized: "Done")
            }
            busy = false
            version += 1
        }
    }

    private func go(_ next: Place) {
        failure = nil
        picked = nil
        place = next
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
}
