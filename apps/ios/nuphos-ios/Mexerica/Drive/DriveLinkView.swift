import SwiftUI

/// What an internal link opens (MEP-2204). The account signed in asks the server, which alone decides what it may see.
struct MexericaDriveLinkView: View {
    let token: String
    let userId: String
    let page: DriveLinkPage
    let capabilities: StorageCapabilities
    let onClose: () -> Void
    @State private var file: StoredFile?
    @State private var missing = false
    @State private var attempt = 0
    @State private var wanted: StoredFile?
    @State private var failure: String?

    private var target: DriveLinkTarget { DriveLinkTarget.parse(page.filter, userId: userId) }
    private func api(_ scope: DriveScope) -> BotStorageAPI { .drive(scope, token: token, teamId: page.teamId) }

    var body: some View {
        switch target {
        case .document(let id):
            NavigationStack {
                MexericaDriveDocumentView(api: api(.personal), id: id) {}
                    .toolbar { close }
            }
        case .folder(let scope, let path):
            MexericaDriveView(token: token, teamId: page.teamId, userId: userId, capabilities: capabilities, scope: scope, folder: path, onClose: onClose)
        case .file(let scope, let folder, let id):
            linked(scope, folder: folder, id: id)
        case .unavailable:
            NavigationStack { unavailable(retry: false).toolbar { close } }
        }
    }

    private var close: some ToolbarContent {
        ToolbarItem(placement: .cancellationAction) { Button("Close", action: onClose) }
    }

    @ViewBuilder private func linked(_ scope: DriveScope, folder: String?, id: String) -> some View {
        Group {
            if let file {
                DriveDetailsView(item: .file(file), api: api(scope), userId: userId, documents: [],
                                 onPrimary: file.ready ? { wanted = file } : nil, onClose: onClose)
                    .modifier(DriveDownloads(api: api(scope), wanted: $wanted, failure: $failure))
                    .alert(failure ?? "", isPresented: Binding(get: { failure != nil }, set: { if !$0 { failure = nil } })) {}
            } else {
                NavigationStack {
                    Group { if missing { unavailable(retry: true) } else { ProgressView() } }.toolbar { close }
                }
            }
        }
        .task(id: attempt) { await find(api(scope), folder: folder, id: id) }
    }

    private func unavailable(retry: Bool) -> some View {
        VStack(spacing: Theme.Space.small) {
            Text("Not available").foregroundStyle(.secondary).accessibilityIdentifier("mexerica-drive-link-unavailable")
            if retry { Button("Retry") { missing = false; attempt += 1 } }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private func find(_ api: BotStorageAPI, folder: String?, id: String) async {
        do {
            let found: StoredFile? = if let folder { try await api.list(folder).files.first { $0.id == id } } else { try await api.file(id) }
            guard !Task.isCancelled else { return }
            file = found
            missing = found == nil
        } catch {
            if !Task.isCancelled { missing = true }
        }
    }
}
