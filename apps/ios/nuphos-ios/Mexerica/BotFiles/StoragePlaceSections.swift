import SwiftUI

/// Where the person's new files go in this team, and moving the ones they already have there (MEP-180 S6): the
/// progress, the files that did not move, stopping it, and the explicit yes that deletes the old copies.
struct MexericaStoragePlaceSection: View {
    let api: BotStorageAPI
    /// The server lets the person connect a bucket of her own from the app (MEP-1270).
    var canConnect = false
    @State private var connection: StorageConnection?
    @State private var move: StorageMove?
    @State private var loaded = false
    /// The server did not answer the moves: the section goes, as on a server without them.
    @State private var gone = false
    @State private var busy = false
    @State private var failure: String?
    @State private var confirming = false
    @State private var version = 0

    var body: some View {
        if !gone {
            Section("Where new files go") {
                VStack(alignment: .leading, spacing: 4) {
                    if loaded {
                        Text(destination).font(.callout)
                        if connection?.state == .reconnect {
                            Text("Your bucket needs to be connected again.").font(.caption).foregroundStyle(.orange)
                        }
                        if let move { Text(progress(move)) }
                        if let move, move.kept > 0 {
                            Text("\(BotFilesFormat.count(Int(move.kept))) moved. Their old copies are still kept.").font(.caption)
                        }
                    } else {
                        ProgressView()
                    }
                }
                .task(id: version) { await follow() }
                ForEach(move?.failures.prefix(10) ?? [], id: \.fileId) { failed in
                    let status = failed.retrying ? String(localized: "trying again") : String(localized: "could not be moved")
                    Text(verbatim: "• \(failed.name ?? String(localized: "A file")) · \(status)").font(.caption).lineLimit(1)
                }
                if let failure { Text(failure).font(.caption).foregroundStyle(.red) }
                if loaded, canConnect { connectLink }
                if loaded { actions }
            }
            .accessibilityIdentifier("mexerica-storage-place")
            .alert("Delete the old copies?", isPresented: $confirming) {
                Button("Delete old copies", role: .destructive) {
                    if let id = move?.id { change { try await api.confirmMove(id) } }
                }
                Button("Cancel", role: .cancel) {}
            } message: {
                Text("The \(BotFilesFormat.count(Int(move?.kept ?? 0))) already moved stay where new files go. Their old copies are deleted for good and this cannot be undone.")
            }
        }
    }

    /// "Connect my storage", or "Change" once a bucket is connected: a page of its own.
    private var connectLink: some View {
        NavigationLink {
            MexericaMyStorageView(api: api) { version += 1 }
        } label: {
            Label {
                Text(connection == nil || connection?.state == .retired ? LocalizedStringKey("Connect my storage") : LocalizedStringKey("Change my storage"))
            } icon: {
                LucideIcon("cloud", size: 16)
            }
        }
        .accessibilityIdentifier("mexerica-storage-connect")
    }

    @ViewBuilder private var actions: some View {
        if StorageMove.canStart(move) {
            Text("Moves the files you already have in this team to where new files go. The old copies stay until you say yes.")
                .font(.caption).foregroundStyle(.secondary)
            Button("Move my files here") { change { try await api.startMove() } }.disabled(busy)
        }
        if let move, move.state == .copying {
            Button("Stop") { change { try await api.cancelMove(move.id) } }.disabled(busy)
        }
        if let move, move.kept > 0 {
            Button("Delete old copies", role: .destructive) { confirming = true }.disabled(busy)
        }
    }

    private var destination: String {
        guard let connection, connection.state != .retired else { return String(localized: "Mexerica storage") }
        return String(localized: "Your bucket “\(connection.bucket)” (\(connection.label))")
    }

    private func progress(_ move: StorageMove) -> String {
        switch move.state {
        case .copying: String(localized: "Moving your files: \(move.copied) of \(move.total)")
        case .cleaning: String(localized: "Deleting the old copies…")
        case .done: String(localized: "Your files were moved.")
        case .cancelled where move.stoppedByChange: String(localized: "The move stopped because where new files go changed.")
        case .cancelled: String(localized: "The move was stopped.")
        case .copied: String(localized: "Your files were copied.")
        }
    }

    /// Reads where files go and the latest move, again every 3 seconds while one runs.
    private func follow() async {
        while !Task.isCancelled {
            guard let moves = try? await api.moves() else { gone = !loaded; return }
            do { connection = try await api.connection() } catch {}
            move = moves.first
            loaded = true
            guard move?.running == true else { return }
            try? await Task.sleep(for: .seconds(3))
        }
    }

    private func change(_ action: @escaping () async throws -> StorageMove?) {
        guard !busy else { return }
        busy = true
        failure = nil
        Task {
            do { _ = try await action() } catch { failure = String(localized: "Could not change where your files are") }
            busy = false
            version += 1
        }
    }
}

/// A copy of the Bot, or of its conversations, saved as a file in its own space (S10); the result is shown and its folder opened.
struct MexericaSaveCopiesSection: View {
    let api: BotStorageAPI
    let onOpen: (String) -> Void
    let onDeviceOff: () -> Void
    @State private var busy = false
    @State private var saved: (name: String, folder: String, left: Int64)?
    @State private var failure: String?

    var body: some View {
        Section {
            HStack {
                Button("Back up this Bot") { save("backups") { try await api.backup() } }
                Spacer()
                Button("Export conversations") { save("conversas") { try await api.exportConversations() } }
            }
            .buttonStyle(.bordered)
            .disabled(busy)
            if busy { Text("Saving the copy…").font(.caption).foregroundStyle(.secondary) }
            if let saved, !busy {
                Text("Saved “\(saved.name)” in \(BotFilesFormat.folder(saved.folder)).").font(.caption)
                if saved.left > 0 { Text("Some items did not fit and were left out.").font(.caption) }
            }
            if let failure { Text(failure).font(.caption).foregroundStyle(.red) }
        }
        .accessibilityIdentifier("mexerica-save-copies")
    }

    private func save(_ folder: String, _ action: @escaping () async throws -> SavedCopy?) {
        guard !busy else { return }
        busy = true
        failure = nil
        Task {
            do {
                if let copy = try await action() {
                    saved = (copy.file.name, folder, copy.left)
                    onOpen(folder)
                }
            } catch let failed as BotStorageAPI.Failed where failed.deviceOff {
                onDeviceOff()
            } catch {
                failure = String(localized: "Could not save the copy")
            }
            busy = false
        }
    }
}

/// A file kept on the person's computer while that computer is off (S11): said plainly, never as a failure.
struct MexericaDeviceOffNote: View {
    var body: some View {
        Label {
            VStack(alignment: .leading, spacing: 2) {
                Text("This file is on your computer").font(.headline)
                Text("Turn on Mexerica on your computer to open it here.").font(.caption)
            }
        } icon: {
            Image(systemName: "desktopcomputer")
        }
        .accessibilityIdentifier("mexerica-files-device-off")
    }
}
