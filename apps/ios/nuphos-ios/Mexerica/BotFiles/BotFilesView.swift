import PhotosUI
import SwiftUI
import UIKit
import UniformTypeIdentifiers

/// The "Files" entry of a Bot's details (MEP-180). Shown only when the server announces bot files and
/// the Bot's own space answers: an old server, or a Bot that is not the person's, shows nothing.
struct MexericaBotFilesEntry: View {
    let token: String
    let teamId: String
    let bot: String
    @State private var shown: (capabilities: StorageCapabilities, usage: SpaceUsage)?
    @State private var pending = 0
    @State private var open = false

    private var api: BotStorageAPI {
        BotStorageAPI(token: token, teamId: teamId, bot: bot, base: NuphosAPI.baseURL(for: token), clientHeader: AgentChatAPI.clientVersion,
                     consentVersion: AccountAPI.aiConsentVersion)
    }

    var body: some View {
        VStack(spacing: 0) {
            if let shown {
                SummaryCard("Files") {
                    Button { open = true } label: {
                        HStack {
                            LucideIcon("folder-open", size: 14)
                            Text("Files and media").foregroundStyle(Theme.heading)
                            Spacer()
                            Text(BotFilesFormat.size(shown.usage.bytes)).font(.caption)
                        }
                    }
                    .accessibilityIdentifier("mexerica-files-entry")
                    if pending > 0 {
                        Button { open = true } label: {
                            Label { Text("The Bot asks to delete files for good") } icon: { Image(systemName: "exclamationmark.triangle") }
                                .foregroundStyle(.orange)
                        }
                    }
                }
                .sheet(isPresented: $open, onDismiss: { Task { await load() } }) {
                    NavigationStack {
                        MexericaBotFilesView(api: api, token: token, capabilities: shown.capabilities)
                    }
                }
            }
        }
        .task(id: bot) { await load() }
    }

    private func load() async {
        let capabilities = await BotStorageAPI.capabilities(token: token, base: NuphosAPI.baseURL(for: token), consentVersion: AccountAPI.aiConsentVersion)
        guard capabilities.botStorage, let usage = try? await api.usage() else { shown = nil; return }
        shown = (capabilities, usage)
        pending = (try? await api.deletions().count) ?? 0
    }
}

enum BotFilesFormat {
    static func size(_ bytes: Int64) -> String { ByteCountFormatter.string(fromByteCount: bytes, countStyle: .file) }

    static func count(_ count: Int) -> String {
        count == 1 ? String(localized: "1 file") : String(localized: "\(count) files")
    }

    static func folder(_ folder: String?) -> String {
        switch folder {
        case nil: String(localized: "Trash")
        case "recebidos": String(localized: "Received")
        case "gerados": String(localized: "Generated")
        case "whatsapp": "WhatsApp"
        case "conversas": String(localized: "Conversations")
        case "backups": String(localized: "Backups")
        case "exportacoes": String(localized: "Exports")
        case let other?: other
        }
    }

    static func path(_ folder: String) -> String {
        let parts = folder.split(separator: "/").map(String.init)
        return ([self.folder(parts.first ?? "")] + parts.dropFirst()).joined(separator: " / ")
    }

    private static let isoFractional: ISO8601DateFormatter = {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter
    }()
    private static let isoPlain = ISO8601DateFormatter()

    static func date(_ iso: String) -> String {
        guard let date = isoFractional.date(from: iso) ?? isoPlain.date(from: iso) else { return "" }
        return date.formatted(date: .abbreviated, time: .omitted)
    }
}

/// The whole "Files" screen of one Bot: usage, the Bot's requests, what takes the most, folders, files and trash.
struct MexericaBotFilesView: View {
    let api: BotStorageAPI
    let token: String
    let capabilities: StorageCapabilities
    @Environment(\.dismiss) private var dismiss
    /// A folder of the Bot, or nil for the trash.
    @State private var place: String? = botFolders[0]
    @State private var usage: SpaceUsage?
    @State private var quota: StorageQuota?
    @State private var deletions: [DeletionRequest] = []
    @State private var known: [StoredFile] = []
    @State private var listing: FileListing?
    @State private var failure: String?
    @State private var deviceOff = false
    @State private var busy = false
    @State private var version = 0
    @State private var ask: BotFilesAsk?
    @State private var folderAsk: BotFolderAsk?
    @State private var running: [BotExport] = []
    @State private var ready: [BotExport] = []

    var body: some View {
        List {
            if let failure {
                Section {
                    HStack {
                        Text(failure).foregroundStyle(.red)
                        Spacer()
                        Button("Try again") { version += 1 }
                    }
                }
            }
            if deviceOff { Section { MexericaDeviceOffNote() } }
            if let usage {
                Section { usageBar(usage).accessibilityIdentifier("mexerica-files-usage") }
                if capabilities.move { MexericaStoragePlaceSection(api: api, canConnect: capabilities.s3) }
                if capabilities.backup {
                    MexericaSaveCopiesSection(api: api, onOpen: { place = $0 }, onDeviceOff: { deviceOff = true })
                }
                ForEach(deletions) { request in Section { deletionCard(request) } }
                biggestSection(usage)
                Section { folderTabs(usage) }
                filesSection
            } else if failure == nil {
                ProgressView()
            }
        }
        .navigationTitle("Files")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        .task(id: "\(place ?? "trash")-\(version)") { await load() }
        .refreshable { await load() }
        .alert(item: $ask) { asked in alert(asked) }
        .sheet(item: $folderAsk) { asked in
            MexericaFolderSheet(api: api, ask: asked, siblings: siblings(of: asked)) { version += 1 }
        }
        .sheet(item: Binding(get: { ready.first }, set: { if $0 == nil, !ready.isEmpty { ready.removeFirst().discard() } })) { export in
            if let file = export.file { ShareFile(url: file).onDisappear { export.discard() } }
        }
        .onDisappear {
            (running + ready).forEach { $0.discard() }
            running = []
            ready = []
        }
    }

    private func load() async {
        failure = nil
        do {
            async let usage = api.usage()
            async let quota = BotStorageAPI.quota(token: token, base: api.base, capabilities: capabilities, consentVersion: api.consentVersion)
            async let deletions = api.deletions()
            let here = place
            async let listing: FileListing = { if let here { try await api.list(here) } else { try await api.trashList() } }()
            var known: [StoredFile] = []
            for folder in botFolders { known += (try? await api.list(folder).files) ?? [] }
            known += (try? await api.trashList().files) ?? []
            (self.usage, self.quota, self.deletions, self.listing) = try await (usage, quota, deletions, listing)
            self.known = known
        } catch {
            failure = String(localized: "Could not load the files")
        }
    }

    private func change(_ action: @escaping () async throws -> Void) {
        guard !busy else { return }
        busy = true
        deviceOff = false
        Task {
            do {
                try await action()
            } catch let failed as BotStorageAPI.Failed where failed.deviceOff {
                deviceOff = true
            } catch {
                failure = String(localized: "Could not change the file")
            }
            busy = false
            version += 1
        }
    }

    @ViewBuilder private func usageBar(_ usage: SpaceUsage) -> some View {
        let shownQuota = capabilities.quota ? quota : nil
        if shownQuota?.limitBytes == 0 {
            Label { Text("No space for files on this account. The Bot cannot keep new files.") } icon: { Image(systemName: "exclamationmark.triangle") }
                .foregroundStyle(.red)
        } else if let quota = shownQuota, let meter = quota.meter(), let limit = quota.limitBytes {
            VStack(alignment: .leading, spacing: 6) {
                Text("\(meter.percent)% used · \(BotFilesFormat.size(quota.bytes)) of \(BotFilesFormat.size(limit)) · \(BotFilesFormat.size(quota.freeBytes ?? 0)) free")
                ProgressView(value: Double(meter.percent), total: 100)
                    .tint(meter.level == .ok ? Theme.heading : meter.level == .near ? .orange : .red)
                if meter.level == .near {
                    Text("Almost out of space. Delete files or empty the trash to free some up.").font(.caption).foregroundStyle(.orange)
                } else if meter.level == .full {
                    Text("No space left. The Bot cannot keep new files until you free some up.").font(.caption).foregroundStyle(.red)
                }
            }
        } else {
            Text("Takes up \(BotFilesFormat.size(usage.bytes))")
        }
    }

    @ViewBuilder private func biggestSection(_ usage: SpaceUsage) -> some View {
        let folders = Array(usage.biggest().prefix(3))
        let files = Array(known.filter { $0.size > 0 }.sorted { $0.size > $1.size }.prefix(3))
        if !folders.isEmpty || !files.isEmpty {
            Section("Taking up the most space") {
                ForEach(folders, id: \.folder) { item in
                    HStack { Text(BotFilesFormat.folder(item.folder)); Spacer(); Text(BotFilesFormat.size(item.bytes)).foregroundStyle(.secondary) }
                }
                ForEach(files) { file in
                    HStack { Text(file.name).lineLimit(1); Spacer(); Text(BotFilesFormat.size(file.size)).foregroundStyle(.secondary) }
                }
            }
        }
    }

    private func folderTabs(_ usage: SpaceUsage) -> some View {
        let root = place?.split(separator: "/").first.map(String.init)
        return ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 6) {
                ForEach(botFolders.map { Optional($0) } + [nil], id: \.self) { folder in
                    let bytes = folder.map { usage.folders[$0]?.bytes ?? 0 } ?? usage.trash.bytes
                    Button { place = folder } label: {
                        Text("\(BotFilesFormat.folder(folder)) · \(BotFilesFormat.size(bytes))").font(.caption)
                    }
                    .buttonStyle(.bordered)
                    .tint(root == folder ? Theme.heading : .secondary)
                    .accessibilityIdentifier("mexerica-files-folder-\(folder ?? "trash")")
                }
            }
        }
    }

    @ViewBuilder private var filesSection: some View {
        let inTrash = place == nil
        Section {
            if inTrash {
                Text("Files in the trash still take up space. Restore them or delete them for good.").font(.caption).foregroundStyle(.secondary)
                if let files = listing?.files, !files.isEmpty {
                    Button("Empty trash", role: .destructive) {
                        if let snapshot = listing?.trashSnapshot { ask = .trash(snapshot) }
                    }
                    .disabled(busy)
                    .accessibilityIdentifier("mexerica-files-empty-trash")
                }
            }
            if let here = place, listing?.canWrite == true, botUploadFolderAllowed(here) {
                MexericaUploadFile(api: api, folder: here) { version += 1 }
            }
            if let here = place, holdsFolders {
                Button { folderAsk = .create(inside: here) } label: {
                    Label { Text("New folder") } icon: { Image(systemName: "folder.badge.plus") }.frame(minHeight: 44)
                }
                .disabled(busy)
                .accessibilityIdentifier("mexerica-folders-new")
            }
            if let here = place, here.contains("/") {
                Button { place = String(here[..<here.lastIndex(of: "/")!]) } label: {
                    Label { Text("Back") } icon: { Image(systemName: "chevron.left") }
                }
                Text(BotFilesFormat.path(here)).font(.caption)
            }
            if let here = place {
                ForEach(listing?.folders ?? [], id: \.self) { name in
                    MexericaFolderRow(path: "\(here)/\(name)", onOpen: { place = "\(here)/\(name)" },
                                      onAsk: holdsFolders ? { folderAsk = $0 } : nil)
                }
            }
            ForEach(listing?.files ?? []) { file in fileRow(file, inTrash: inTrash) }
            if let listing, listing.files.isEmpty, listing.folders.isEmpty {
                Text(inTrash ? LocalizedStringKey("The trash is empty") : LocalizedStringKey("Nothing in this folder")).foregroundStyle(.secondary)
            }
        }
    }

    private var holdsFolders: Bool { botCanHoldFolders(place, canWrite: listing?.canWrite == true, capabilities: capabilities) }

    /// The folders beside the one being named; a file may share a folder's name.
    private func siblings(of asked: BotFolderAsk) -> [String] {
        if case .renameFile = asked { [] } else { listing?.folders ?? [] }
    }

    private func fileRow(_ file: StoredFile, inTrash: Bool) -> some View {
        MexericaFileRow(file: file, inTrash: inTrash, canWrite: listing?.canWrite == true, path: BotFilesFormat.path,
                        onDownload: { download(file) }, onTrash: { change { try await api.trash(file.id) } }, onAsk: { folderAsk = $0 },
                        onRestore: { change { try await api.restore(file.id) } }, onDelete: { ask = .file(file) })
    }

    private func download(_ file: StoredFile) {
        let export = BotExport()
        running.append(export)
        export.start({ [api] folder in try await api.download(file.id, name: file.name, into: folder) }) { shared in
            running.removeAll { $0 === export }
            if shared {
                ready.append(export)
            } else if (export.error as? BotStorageAPI.Failed)?.deviceOff == true {
                deviceOff = true
            } else {
                failure = String(localized: "Could not download the file")
            }
        }
    }

    /// A Bot's request to delete files for good. A request already confirmed can only be finished.
    private func deletionCard(_ request: DeletionRequest) -> some View {
        let (found, unknown) = request.files(in: known)
        let more = max(0, found.count - 10) + unknown
        let card = BotFilesAsk.deletionCard(request, count: BotFilesFormat.count, size: BotFilesFormat.size)
        return VStack(alignment: .leading, spacing: 8) {
            Label { Text("The Bot asks to delete files for good").font(.headline) } icon: { Image(systemName: "exclamationmark.triangle") }
                .foregroundStyle(.orange)
                .accessibilityIdentifier("mexerica-files-deletion")
            if !request.reason.isEmpty { Text("“\(request.reason)”").font(.caption) }
            Text(card.lost)
            Text(card.note).font(.caption)
            ForEach(found.prefix(10)) { file in
                Text("• \(file.name) · \(BotFilesFormat.size(file.size))").font(.caption).lineLimit(1)
            }
            if more > 0 { Text("and \(more) more").font(.caption) }
            if request.confirmed { Text("You already confirmed. The deletion stopped before it finished.").font(.caption) }
            HStack {
                Spacer()
                if !request.confirmed {
                    Button("Decline") { change { try await api.dismissDeletion(request.id) } }.buttonStyle(.bordered).disabled(busy)
                }
                Button(role: .destructive) { ask = .deletion(request) } label: {
                    Text(request.confirmed ? LocalizedStringKey("Finish deleting") : LocalizedStringKey("Confirm")).foregroundStyle(.white)
                }
                .buttonStyle(.borderedProminent).tint(.red).disabled(busy)
            }
        }
    }

    private func alert(_ asked: BotFilesAsk) -> Alert {
        let (title, message) = asked.words(count: BotFilesFormat.count, size: BotFilesFormat.size)
        let action: () async throws -> Void
        switch asked {
        case .file(let file): action = { try await api.delete(file.id) }
        case .deletion(let request): action = { try await api.confirmDeletion(request.id) }
        case .trash(let snapshot): action = { try await api.emptyTrash(snapshot) }
        }
        return Alert(title: Text(title), message: Text(message),
                     primaryButton: .destructive(Text("Delete for good")) { change(action) },
                     secondaryButton: .cancel())
    }
}

/// One file of a Bot's files or of the Drive, with what the person may do to it on a swipe and in its menus.
struct MexericaFileRow: View {
    let file: StoredFile
    let inTrash: Bool
    let canWrite: Bool
    let path: (String) -> String
    let onDownload: () -> Void
    let onTrash: () -> Void
    let onAsk: (BotFolderAsk) -> Void
    let onRestore: () -> Void
    /// Absent where nothing is deleted for good by hand.
    var onDelete: (() -> Void)?

    private var details: String {
        var details = [BotFilesFormat.size(file.size)]
        if inTrash { details.append(path(file.folder)) }
        if inTrash, let purge = file.purgeAfter { details.append(String(localized: "Deleted for good on \(BotFilesFormat.date(purge))")) }
        if !file.ready { details.append(String(localized: "Not available")) }
        return details.joined(separator: " · ")
    }

    private var hasActions: Bool { inTrash ? canWrite || onDelete != nil : canWrite || file.ready }

    var body: some View {
        HStack {
            Label {
                VStack(alignment: .leading, spacing: 4) {
                    Text(file.name).lineLimit(1)
                    Text(details).font(.caption).foregroundStyle(.secondary)
                }
            } icon: { Image(systemName: "doc") }
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityIdentifier("mexerica-files-row")
            if hasActions {
                Menu { actions } label: { Image(systemName: "ellipsis").frame(minWidth: 44, minHeight: 44) }
                    .accessibilityLabel(Text("Actions for \(file.name)"))
                    .accessibilityIdentifier("mexerica-files-menu")
            }
        }
        .swipeActions(edge: .trailing) {
            if inTrash {
                if let onDelete { Button("Delete for good", role: .destructive, action: onDelete) }
                if canWrite { Button("Restore", action: onRestore) }
            } else {
                if canWrite { Button("Move to trash", role: .destructive, action: onTrash) }
                if file.ready { Button("Download", action: onDownload).tint(.blue) }
            }
        }
        .contextMenu { actions }
    }

    @ViewBuilder private var actions: some View {
        if inTrash {
            if canWrite { Button("Restore", action: onRestore) }
            if let onDelete { Button("Delete for good", role: .destructive, action: onDelete) }
        } else {
            if file.ready { Button("Download", action: onDownload) }
            if canWrite {
                Button("Rename") { onAsk(.renameFile(file)) }
                Button("Move") { onAsk(.moveFile(file)) }
                Button("Move to trash", role: .destructive, action: onTrash)
            }
        }
    }
}

/// "Upload file" in an open folder (MEP-1270): a file from the Files app or a photo or video, streamed from disk
/// to the short link the server gives, never read whole into memory.
struct MexericaUploadFile: View {
    enum Status: Equatable {
        case running(String)
        case done(String)
        case failed(String?)
    }

    let api: BotStorageAPI
    let folder: String
    let onUploaded: () -> Void
    @State private var importing = false
    @State private var picking = false
    @State private var photo: PhotosPickerItem?
    @State private var status: Status?

    private var running: Bool { if case .running = status { true } else { false } }

    var body: some View {
        Menu {
            Button { importing = true } label: { Label("Files", systemImage: "folder") }
            Button { picking = true } label: { Label("Photos", systemImage: "photo") }
        } label: {
            Label { Text("Upload file") } icon: { LucideIcon("arrow-up", size: 16) }
                .frame(minHeight: 44)
        }
        .disabled(running)
        .accessibilityIdentifier("mexerica-files-upload")
        .fileImporter(isPresented: $importing, allowedContentTypes: [.item]) { result in
            guard case .success(let url) = result else { return }
            send(url, name: url.lastPathComponent, scoped: true, cleanup: nil)
        }
        .photosPicker(isPresented: $picking, selection: $photo, matching: .any(of: [.images, .videos]))
        .onChange(of: photo) { _, item in
            guard let item else { return }
            photo = nil
            Task {
                guard let picked = try? await item.loadTransferable(type: PickedMedia.self) else {
                    status = .failed(nil)
                    return
                }
                send(picked.url, name: picked.url.lastPathComponent, scoped: false, cleanup: picked.url.deletingLastPathComponent())
            }
        }
        if let status { statusRow(status) }
    }

    @ViewBuilder private func statusRow(_ status: Status) -> some View {
        switch status {
        case .running(let name):
            HStack(spacing: Theme.Space.small) {
                ProgressView()
                Text("Uploading “\(name)”…").font(Theme.Text.secondary).foregroundStyle(Theme.body).lineLimit(2)
            }
            .accessibilityElement(children: .combine)
        case .done(let name):
            Label { Text("“\(name)” was uploaded").lineLimit(2) } icon: { LucideIcon("circle-check", size: 16) }
                .font(Theme.Text.secondary).foregroundStyle(Theme.success)
        case .failed(let message):
            Label {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Could not upload the file").foregroundStyle(Theme.attention)
                    if let message { Text(message).foregroundStyle(Theme.body) }
                }
            } icon: {
                LucideIcon("triangle-alert", size: 16).foregroundStyle(Theme.attention)
            }
            .font(Theme.Text.secondary)
            .accessibilityElement(children: .combine)
        }
    }

    private func send(_ url: URL, name: String, scoped: Bool, cleanup: URL?) {
        guard !running else { return }
        status = .running(name)
        Task {
            let access = scoped && url.startAccessingSecurityScopedResource()
            defer {
                if access { url.stopAccessingSecurityScopedResource() }
                if let cleanup { try? FileManager.default.removeItem(at: cleanup) }
            }
            do {
                let type = UTType(filenameExtension: url.pathExtension)?.preferredMIMEType
                let file = try await api.upload(url, name: name, folder: folder, contentType: type)
                status = .done(file.name)
                onUploaded()
            } catch {
                status = .failed(BotStorageAPI.message(error))
            }
        }
    }
}

/// A photo or video from the library, copied to its own temporary folder so it is sent from disk.
private struct PickedMedia: Transferable {
    let url: URL

    static var transferRepresentation: some TransferRepresentation {
        FileRepresentation(importedContentType: .movie) { try copy($0.file) }
        FileRepresentation(importedContentType: .image) { try copy($0.file) }
    }

    private static func copy(_ file: URL) throws -> PickedMedia { PickedMedia(url: try botUploadCopy(file)) }
}

/// The system share sheet for a downloaded file: the person saves it to Files or sends it on.
struct ShareFile: UIViewControllerRepresentable {
    let url: URL

    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: [url], applicationActivities: nil)
    }

    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}
