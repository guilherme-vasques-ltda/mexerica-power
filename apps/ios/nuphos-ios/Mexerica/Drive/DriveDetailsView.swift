import SwiftUI

/// What is known about one item, without opening the document or downloading the file (MEP-2204).
struct DriveDetailsView: View {
    let item: DriveItem
    let api: BotStorageAPI
    let userId: String
    let documents: [DriveEntry]
    /// Opens the folder or the document, or downloads the file; nil when there is nothing to do.
    var onPrimary: (() -> Void)?
    var onClose: () -> Void
    @State private var inside: [DriveItem]?
    @State private var failed = false
    @State private var attempt = 0

    var body: some View {
        NavigationStack {
            List {
                Section {
                    VStack(spacing: 8) {
                        DriveItemIcon(item: item, locked: false, size: 64)
                        Text(item.name).font(.headline).multilineTextAlignment(.center)
                    }
                    .frame(maxWidth: .infinity)
                }
                if let onPrimary {
                    Section {
                        Button(action: onPrimary) { primaryTitle.frame(maxWidth: .infinity, minHeight: 32) }
                            .accessibilityIdentifier("mexerica-drive-details-action")
                    }
                }
                Section {
                    let fields = fields
                    ForEach(fields.indices, id: \.self) { index in
                        LabeledContent { Text(fields[index].value) } label: { fields[index].name }
                    }
                }
                if case .folder = item { preview }
            }
            .navigationTitle("Details")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close", action: onClose) } }
            .task(id: attempt) { await load() }
        }
        .presentationDetents([.medium, .large])
        .accessibilityIdentifier("mexerica-drive-details")
    }

    private var primaryTitle: Text {
        switch item {
        case .folder: Text("Open folder")
        case .document: Text("Open")
        case .file: Text("Download")
        }
    }

    private var fields: [(name: Text, value: String)] {
        var fields: [(name: Text, value: String)] = []
        func add(_ name: Text, _ value: String?) { if let value, !value.isEmpty { fields.append((name, value)) } }
        switch item {
        case .folder(let path):
            add(Text("Type"), String(localized: "Folder"))
            add(Text("Location"), driveFolderPath(botPathParent(path)))
        case .document(let document):
            add(Text("Type"), String(localized: "Document"))
            add(Text("Location"), document.shared(with: userId) ? String(localized: "Shared with me") : driveFolderPath(document.folder))
            add(Text("Owner"), document.ownerId == userId ? String(localized: "You") : nil)
            add(Text("Version"), String(document.version))
            add(Text("Access"), document.canEdit ? String(localized: "Editor") : String(localized: "Read only"))
        case .file(let file):
            let ext = driveExtension(file.name)
            add(Text("Type"), ext.isEmpty || ext.count > 10 ? String(localized: "File") : ext.uppercased())
            add(Text("Location"), driveFolderPath(file.folder))
            add(Text("Size"), BotFilesFormat.size(file.size))
            add(Text("Created"), BotFilesFormat.date(file.createdAt))
            add(Text("Status"), file.ready ? nil : String(localized: "Not available"))
        }
        add(Text("Last modified"), item.updatedAt.map(BotFilesFormat.date))
        return fields
    }

    @ViewBuilder private var preview: some View {
        Section("Content") {
            if failed {
                Text("Some items could not be loaded.").foregroundStyle(.red)
                Button("Try again") { attempt += 1 }
            } else if let inside {
                if inside.isEmpty { Text("Nothing in this folder").foregroundStyle(.secondary) }
                ForEach(inside.prefix(4)) { child in
                    Label { Text(child.name).lineLimit(1) } icon: { DriveItemIcon(item: child, locked: false, size: 22) }
                }
                if inside.count > 4 { Text("and \(inside.count - 4) more").foregroundStyle(.secondary) }
            } else {
                ProgressView()
            }
        }
    }

    private func load() async {
        guard case .folder(let path) = item, let scope = api.drive else { return }
        failed = false
        do {
            let listing = try await api.list(path)
            let rows = DriveRows(documents: documents, listing: listing, scope: scope, folder: path, archived: false)
            inside = driveItems(rows, in: path, order: .name)
        } catch {
            if !Task.isCancelled { failed = true }
        }
    }
}
