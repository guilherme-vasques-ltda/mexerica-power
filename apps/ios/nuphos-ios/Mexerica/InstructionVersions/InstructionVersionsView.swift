import SwiftUI

/// The way into a Bot's earlier instructions, under their field; nothing on a server that does not keep them (MEP-1792).
struct InstructionVersionsEntry: View {
    @State private var model: InstructionVersionsModel
    /// The editor holds changes a restore would throw away.
    let unsaved: Bool
    let onRestored: (String) -> Void
    @State private var open = false

    init(server: InstructionVersionsServer, unsaved: Bool, onRestored: @escaping (String) -> Void) {
        _model = State(initialValue: InstructionVersionsModel(server: server))
        self.unsaved = unsaved
        self.onRestored = onRestored
    }

    var body: some View {
        // A stack, not a Group: a Group with nothing in it never appears, so it would never ask.
        VStack(spacing: 0) {
            if model.offered {
                Button { open = true } label: {
                    Label("Versions", systemImage: "clock.arrow.circlepath").font(.subheadline.weight(.medium))
                }
                .buttonStyle(.bordered)
                .accessibilityIdentifier("instruction-versions-open")
            }
        }
        .task { await model.askOffer() }
        .sheet(isPresented: $open) {
            InstructionVersionsSheet(model: model, unsaved: unsaved, onRestored: onRestored)
        }
    }
}

struct InstructionVersionsSheet: View {
    let model: InstructionVersionsModel
    let unsaved: Bool
    let onRestored: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var confirming = false
    @State private var deleting = false

    var body: some View {
        NavigationStack {
            Group {
                if let opened = model.opened { text(opened) } else { list }
            }
            .background(Theme.canvas)
            .navigationTitle(model.opened.map { Text(verbatim: "v\($0.version.revision)") } ?? Text("Instruction versions"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    if model.opened == nil { Button("Close") { dismiss() } } else { Button("Back") { model.back() } }
                }
            }
        }
        .interactiveDismissDisabled(model.busy)
        .task { await model.load() }
    }

    private var list: some View {
        List {
            Section {
                note(Text("Each change keeps the text it replaced. Only you see these versions."))
                problem
            }
            .listRowBackground(Color.clear)
            if let versions = model.versions {
                if versions.count < 2 {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("No earlier versions").foregroundStyle(Theme.heading)
                        note(Text("The next change to the instructions keeps the current text here."))
                    }
                    .listRowBackground(Theme.surface)
                } else {
                    Section { ForEach(versions) { row($0, current: $0 == versions.first) } }
                        .listRowBackground(Theme.surface)
                }
            } else if model.busy {
                ProgressView().tint(Theme.muted).frame(maxWidth: .infinity).listRowBackground(Color.clear)
            } else {
                Button("Try again") { Task { await model.load() } }.listRowBackground(Theme.surface)
            }
        }
        .scrollContentBackground(.hidden)
    }

    @ViewBuilder
    private func row(_ version: InstructionVersion, current: Bool) -> some View {
        if current {
            words(of: version, title: Text("Current version · v\(version.revision)")).accessibilityElement(children: .combine)
        } else {
            Button { Task { await model.open(version) } } label: {
                words(of: version, title: Text(verbatim: "v\(version.revision)")).contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .disabled(model.busy)
            .accessibilityIdentifier("instruction-version-\(version.revision)")
        }
    }

    private func words(of version: InstructionVersion, title: Text) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            title.foregroundStyle(Theme.heading)
            about(version)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func text(_ opened: InstructionVersionsModel.Opened) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                about(opened.version)
                problem
                Text(verbatim: opened.instructions)
                    .foregroundStyle(Theme.heading)
                    .textSelection(.enabled)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(14)
                    .background(Theme.muted.opacity(0.12), in: RoundedRectangle(cornerRadius: 12))
                    .accessibilityIdentifier("instruction-version-text")
            }
            .padding(20)
        }
        .safeAreaInset(edge: .bottom) {
            VStack(spacing: 10) {
                if unsaved {
                    note(Text("Save or undo your edits before restoring a version."))
                } else if opened.same {
                    note(Text("This version has the same text as the current one."))
                }
                Button { confirming = true } label: { Text("Restore version").frame(maxWidth: .infinity) }
                    .buttonStyle(DesignPrimaryButtonStyle(minimumHeight: 50))
                    .controlSize(.large)
                    .disabled(unsaved || opened.same || model.busy)
                    .accessibilityIdentifier("instruction-version-restore")
                if model.deletes {
                    Button("Delete version", role: .destructive) { deleting = true }
                        .buttonStyle(.borderless)
                        .frame(minHeight: 44)
                        .disabled(model.busy)
                        .accessibilityIdentifier("instruction-version-delete")
                }
            }
            .padding(20)
            .background(Theme.canvas)
        }
        .alert(Text("Delete version \(opened.version.revision)?"), isPresented: $deleting) {
            Button("Cancel", role: .cancel) {}
            Button("Delete version", role: .destructive) { Task { await model.delete() } }
        } message: {
            Text("Its text is erased for good. The current instructions stay as they are. If another version has the same text, delete it too.")
        }
        .alert(Text("Restore version \(opened.version.revision)?"), isPresented: $confirming) {
            Button("Cancel", role: .cancel) {}
            Button("Restore") {
                Task {
                    guard let restored = await model.restore() else { return }
                    onRestored(restored)
                    dismiss()
                }
            }
        } message: {
            Text("The Bot follows this text from its next message. The current text stays in the versions, and nothing else about the Bot changes.")
        }
    }

    @ViewBuilder
    private var problem: some View {
        if let problem = model.problem {
            Group {
                switch problem {
                case .load: Text("Could not load the history")
                case .restore: Text("Could not restore this version")
                case .delete: Text("Could not delete this version")
                case .changed: Text("The instructions changed elsewhere. Check the versions again.")
                }
            }
            .font(.footnote)
            .foregroundStyle(Theme.attention)
            .accessibilityIdentifier("instruction-versions-problem")
        }
    }

    private func note(_ text: Text) -> some View {
        text.font(.footnote).foregroundStyle(Theme.muted).frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder
    private func about(_ version: InstructionVersion) -> some View {
        let parts = [version.source.map(Self.words), version.createdAt?.formatted(date: .abbreviated, time: .shortened)].compactMap { $0 }
        if !parts.isEmpty { note(Text(verbatim: parts.joined(separator: " · "))) }
    }

    private static func words(_ source: InstructionSource) -> String {
        switch source {
        case .person: String(localized: "Edited by you")
        case .card: String(localized: "Asked by the Bot, approved by you")
        case .bot: String(localized: "Written by the Bot")
        case .imported: String(localized: "Imported")
        case .restore: String(localized: "Restored by you")
        case .earlier: String(localized: "From before the history")
        }
    }
}
