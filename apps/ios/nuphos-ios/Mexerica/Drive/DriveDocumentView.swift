import SwiftUI

/// One document: read by whoever sees it, written by whoever may edit it. A save never covers someone else's.
struct MexericaDriveDocumentView: View {
    /// What is being written over `base`, which stays the version it started from even when the page reads a newer one.
    private struct Draft {
        let base: DriveDocument
        var title: String
        var content: String

        init(_ base: DriveDocument) {
            self.base = base
            title = base.entry.title
            content = base.content
        }

        var changed: Bool { title != base.entry.title || content != base.content }
        var valid: Bool { driveValidTitle(title) != nil && driveValidContent(content) }
    }

    let api: BotStorageAPI
    let id: String
    let onChanged: () -> Void
    @Environment(\.openURL) private var openURL
    @State private var document: DriveDocument?
    @State private var draft: Draft?
    /// The newer version a save ran into, while the person decides between it and the draft.
    @State private var newer: DriveDocument?
    @State private var problem: String?
    @State private var busy = false
    @State private var leaving = false

    var body: some View {
        Group {
            if let document {
                if draft != nil { editor } else { reader(document) }
            } else if let problem {
                VStack(spacing: Theme.Space.small) {
                    Text(problem).foregroundStyle(.red).multilineTextAlignment(.center)
                    Button("Try again") { Task { await load() } }
                }
                .padding()
            } else {
                ProgressView()
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Theme.canvas)
        .navigationTitle(document?.entry.title ?? "")
        .navigationBarTitleDisplayMode(.inline)
        .navigationBarBackButtonHidden(draft != nil)
        .interactiveDismissDisabled(busy || draft?.changed == true)
        .toolbar {
            if let draft {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { if draft.changed { leaving = true } else { stop() } }.disabled(busy)
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") { save(over: draft.base) }
                        .disabled(busy || !draft.changed || !draft.valid || newer != nil)
                        .accessibilityIdentifier("mexerica-drive-save")
                }
            } else if let document, document.entry.canEdit, !document.entry.archived {
                ToolbarItem(placement: .primaryAction) {
                    Button("Edit") { problem = nil; draft = Draft(document) }.accessibilityIdentifier("mexerica-drive-edit")
                }
            }
        }
        .alert("Discard changes?", isPresented: $leaving) {
            Button("Discard", role: .destructive) { stop() }
            Button("Keep editing", role: .cancel) {}
        }
        .task { await load() }
    }

    private func reader(_ document: DriveDocument) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Space.small) {
                if let problem { Text(problem).font(.caption).foregroundStyle(.red) }
                AssistantMarkdown(text: document.content, onLink: { openURL($0) }).frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding()
        }
        .accessibilityIdentifier("mexerica-drive-content")
    }

    private var editor: some View {
        Form {
            if let problem { Section { Text(problem).font(.caption).foregroundStyle(.red) } }
            if let newer {
                Section("Current version") {
                    Text(newer.entry.title).font(.headline)
                    AssistantMarkdown(text: newer.content).frame(maxWidth: .infinity, alignment: .leading)
                    Button("Save my version") { save(over: newer) }.accessibilityIdentifier("mexerica-drive-save-mine")
                    Button("Discard", role: .destructive) { document = newer; stop() }
                }
                .disabled(busy)
            }
            Section("Title") {
                TextField("Title", text: Binding(get: { draft?.title ?? "" }, set: { draft?.title = $0 }))
                    .accessibilityIdentifier("mexerica-drive-write-title")
            }
            .disabled(busy)
            Section("Content") {
                TextField("Write in Markdown…", text: Binding(get: { draft?.content ?? "" }, set: { draft?.content = $0 }), axis: .vertical)
                    .lineLimit(12...)
                    .accessibilityIdentifier("mexerica-drive-write-content")
            }
            .disabled(busy)
        }
    }

    private func stop() {
        draft = nil
        newer = nil
        problem = nil
    }

    private func load() async {
        problem = nil
        do {
            document = try await api.document(id)
        } catch {
            problem = botFolderProblem(error, otherwise: String(localized: "Could not open this document."))
        }
    }

    private func save(over base: DriveDocument) {
        guard !busy, let draft, draft.valid, let title = driveValidTitle(draft.title) else { return }
        busy = true
        problem = nil
        Task {
            do {
                try await api.edit(base, title: title, content: draft.content)
                var saved = base
                saved.entry.title = title
                saved.content = draft.content
                document = saved
                stop()
                onChanged()
                await load()
            } catch {
                if (error as? BotStorageAPI.Failed)?.code == "drive_version_conflict" {
                    newer = try? await api.document(id)
                    problem = String(localized: "The document has changed. Check the latest version.")
                } else {
                    problem = botFolderProblem(error, otherwise: String(localized: "Could not save the change. Try again."))
                }
            }
            busy = false
        }
    }
}
