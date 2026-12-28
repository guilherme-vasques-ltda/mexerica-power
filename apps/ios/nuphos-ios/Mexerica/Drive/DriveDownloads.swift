import SwiftUI

/// The files being downloaded from the Drive and, when one is ready, the sheet that saves or shares it.
struct DriveDownloads: ViewModifier {
    let api: BotStorageAPI
    /// The file to download; set back to nil once taken.
    @Binding var wanted: StoredFile?
    @Binding var failure: String?
    @State private var running: [BotExport] = []
    @State private var ready: [BotExport] = []

    func body(content: Content) -> some View {
        content
            .onChange(of: wanted, initial: true) { _, file in
                guard let file else { return }
                wanted = nil
                download(file)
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
