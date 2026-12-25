import SwiftUI

/// Native Personal Notes screen connected to `/teams/:teamId/personal-notes/v1`.
struct MexericaNotesView: View {
    let token: String
    let teamId: String
    let userId: String
    let onClose: () -> Void

    @State private var store: MexericaNotesStore
    @State private var editingNew = false
    @State private var openedNote: MexericaNote?
    @State private var loadingNoteId: String?

    init(token: String, teamId: String, userId: String, onClose: @escaping () -> Void) {
        self.token = token
        self.teamId = teamId
        self.userId = userId
        self.onClose = onClose
        _store = State(initialValue: MexericaNotesStore(token: token, teamId: teamId, userId: userId))
    }

    var body: some View {
        NavigationStack {
            Group {
                switch store.phase {
                case .loading:
                    VStack(spacing: 12) {
                        ProgressView()
                        Text("Loading notes…")
                            .font(.subheadline)
                            .foregroundStyle(Theme.muted)
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(Theme.canvas)

                case .unavailable:
                    VStack(spacing: 14) {
                        MexericaIcon("notes", size: 36)
                            .foregroundStyle(Theme.muted)
                        Text("Notes not available yet")
                            .font(.headline)
                            .foregroundStyle(Theme.heading)
                        Text("This workspace doesn't have Personal Notes turned on yet.")
                            .font(.subheadline)
                            .foregroundStyle(Theme.body)
                            .multilineTextAlignment(.center)
                    }
                    .padding(28)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(Theme.canvas)

                case .error(let message):
                    VStack(spacing: 14) {
                        Text(message)
                            .font(.subheadline)
                            .foregroundStyle(Theme.body)
                            .multilineTextAlignment(.center)
                        Button("Try again") { Task { await store.load() } }
                            .prominentButton()
                    }
                    .padding(28)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(Theme.canvas)

                case .ready:
                    readyContent
                }
            }
            .navigationTitle("Notes")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(action: onClose) {
                        MexericaIcon("x", size: 17)
                            .foregroundStyle(Theme.heading)
                            .frame(width: 44, height: 44)
                    }
                    .accessibilityLabel("Close")
                }
                if store.phase == .ready {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button { editingNew = true } label: {
                            MexericaIcon("plus", size: 18)
                                .foregroundStyle(Theme.heading)
                                .frame(width: 44, height: 44)
                        }
                        .accessibilityLabel("New note")
                    }
                }
            }
            .task { await store.load() }
            .sheet(isPresented: $editingNew) {
                MexericaNoteEditorSheet(store: store, existing: nil) { editingNew = false }
            }
            .sheet(item: $openedNote) { note in
                MexericaNoteEditorSheet(store: store, existing: note) { openedNote = nil }
            }
        }
    }

    private var readyContent: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                if let notice = store.notice {
                    Text(notice)
                        .font(.footnote)
                        .foregroundStyle(Theme.attention)
                        .padding(.horizontal, 16)
                }

                if !store.categories.isEmpty {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            MexericaChip(title: Text("All"), selected: store.selectedCategory == nil) {
                                store.selectedCategory = nil
                            }
                            ForEach(store.categories, id: \.self) { category in
                                MexericaChip(title: Text(verbatim: category), selected: store.selectedCategory == category) {
                                    store.selectedCategory = store.selectedCategory == category ? nil : category
                                }
                            }
                        }
                        .padding(.horizontal, 16)
                    }
                }

                if store.visibleNotes.isEmpty {
                    VStack(spacing: 12) {
                        MexericaIcon("notes", size: 36)
                            .foregroundStyle(Theme.muted)
                        Text(store.query.isEmpty ? LocalizedStringKey("No notes yet") : LocalizedStringKey("No matching notes"))
                            .font(.headline)
                            .foregroundStyle(Theme.heading)
                        Text("Save ideas, decisions and meeting notes for you and your Bots.")
                            .font(.subheadline)
                            .foregroundStyle(Theme.body)
                            .multilineTextAlignment(.center)
                        if store.query.isEmpty {
                            Button("New note") { editingNew = true }
                                .prominentButton()
                                .padding(.top, 4)
                        }
                    }
                    .padding(32)
                    .frame(maxWidth: .infinity)
                } else {
                    LazyVStack(spacing: 10) {
                        ForEach(store.visibleNotes) { note in
                            Button { openNote(note) } label: {
                                noteRow(note)
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .padding(.horizontal, 16)
                }
            }
            .padding(.vertical, 12)
        }
        .background(Theme.canvas)
        .searchable(text: $store.query, prompt: Text("Search notes"))
        .onChange(of: store.query) { _, _ in
            Task { await store.runSearch() }
        }
        .refreshable { await store.load() }
    }

    private func noteRow(_ note: MexericaNoteSummary) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 6) {
                Text(note.title.isEmpty ? String(localized: "Untitled") : note.title)
                    .font(.body.weight(.semibold))
                    .foregroundStyle(Theme.heading)
                    .lineLimit(1)
                Spacer(minLength: 4)
                if loadingNoteId == note.id {
                    ProgressView().controlSize(.small)
                } else if note.pinned {
                    Image(systemName: "pin.fill")
                        .font(.caption2)
                        .foregroundStyle(Theme.actionPrimary)
                        .accessibilityLabel("Pinned")
                }
            }
            if !note.preview.isEmpty {
                Text(note.preview)
                    .font(.subheadline)
                    .foregroundStyle(Theme.body)
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)
            }
            HStack(spacing: 8) {
                if !note.category.isEmpty {
                    Text(verbatim: note.category)
                        .font(.caption.weight(.medium))
                        .foregroundStyle(Theme.muted)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 3)
                        .background(Theme.sunken, in: Capsule())
                }
                Spacer()
                if !note.updatedAt.isEmpty {
                    Text(formattedDate(note.updatedAt))
                        .font(.caption)
                        .foregroundStyle(Theme.muted)
                }
            }
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .raisedCard(cornerRadius: 14)
    }

    private func openNote(_ summary: MexericaNoteSummary) {
        loadingNoteId = summary.id
        Task {
            defer { loadingNoteId = nil }
            do {
                openedNote = try await store.read(id: summary.id)
            } catch {
                store.notice = String(localized: "Couldn't open this note. Try again.")
            }
        }
    }

    private func formattedDate(_ iso: String) -> String {
        let parser = ISO8601DateFormatter()
        parser.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let date = parser.date(from: iso) ?? ISO8601DateFormatter().date(from: iso)
        guard let date else { return "" }
        return date.formatted(date: .abbreviated, time: .shortened)
    }
}

private struct MexericaNoteEditorSheet: View {
    let store: MexericaNotesStore
    let onDismiss: () -> Void

    @State private var currentNote: MexericaNote?
    @State private var draftId: String
    @State private var draftOpId: String
    @State private var title: String
    @State private var category: String
    @State private var bodyText: String
    @State private var pinned: Bool
    @State private var editorError: String?
    @State private var conflictLatest: MexericaNote?
    @State private var noteGone = false
    @State private var confirmDelete = false
    @State private var leaving = false

    init(store: MexericaNotesStore, existing: MexericaNote?, onDismiss: @escaping () -> Void) {
        self.store = store
        self.onDismiss = onDismiss
        _currentNote = State(initialValue: existing)
        _draftId = State(initialValue: existing?.id ?? UUID().uuidString.lowercased())
        _draftOpId = State(initialValue: MexericaNotesAPI.newOpId())
        _title = State(initialValue: existing?.title ?? "")
        _category = State(initialValue: existing?.category ?? "")
        _bodyText = State(initialValue: existing?.body ?? "")
        _pinned = State(initialValue: existing?.pinned ?? false)
    }

    /// A note removed elsewhere now exists only here.
    private var changed: Bool {
        noteGone || title.differsTrimmed(from: currentNote?.title) || category.differsTrimmed(from: currentNote?.category)
            || bodyText != (currentNote?.body ?? "") || pinned != (currentNote?.pinned ?? false)
    }

    private var validationProblem: MexericaNotesLimits.Problem? {
        MexericaNotesLimits.validate(title: title, body: bodyText, category: category)
    }

    var body: some View {
        NavigationStack {
            Form {
                if let editorError {
                    Section {
                        VStack(alignment: .leading, spacing: 10) {
                            Text(editorError)
                                .font(.footnote)
                                .foregroundStyle(Theme.attention)
                            if let latest = conflictLatest {
                                VStack(alignment: .leading, spacing: 8) {
                                    Button("Load latest version") {
                                        currentNote = latest
                                        title = latest.title
                                        category = latest.category
                                        bodyText = latest.body
                                        pinned = latest.pinned
                                        draftOpId = MexericaNotesAPI.newOpId()
                                        conflictLatest = nil
                                        self.editorError = nil
                                    }
                                    .font(.footnote.weight(.medium))
                                    .foregroundStyle(Theme.link)

                                    Button("Save my version") {
                                        currentNote = latest
                                        draftOpId = MexericaNotesAPI.newOpId()
                                        conflictLatest = nil
                                        self.editorError = nil
                                        Task { await performSave() }
                                    }
                                    .font(.footnote.weight(.semibold))
                                    .foregroundStyle(Theme.actionPrimary)
                                    .disabled(validationProblem != nil)
                                }
                            } else if noteGone {
                                Button("Save as new note") {
                                    currentNote = nil
                                    draftId = UUID().uuidString.lowercased()
                                    draftOpId = MexericaNotesAPI.newOpId()
                                    noteGone = false
                                    self.editorError = nil
                                    Task { await performSave() }
                                }
                                .font(.footnote.weight(.semibold))
                                .foregroundStyle(Theme.actionPrimary)
                                .disabled(validationProblem != nil)
                            }
                        }
                    }
                }

                Section {
                    TextField("Title", text: $title)
                        .font(.headline)
                    if title.trimmingCharacters(in: .whitespacesAndNewlines).utf16.count > MexericaNotesLimits.maxTitle {
                        Text(MexericaNotesStore.validationMessage(for: .titleTooLong(title.trimmingCharacters(in: .whitespacesAndNewlines).utf16.count)))
                            .font(.caption)
                            .foregroundStyle(Theme.danger)
                    }
                    TextField("Category", text: $category)
                        .font(.subheadline)
                    if category.trimmingCharacters(in: .whitespacesAndNewlines).utf16.count > MexericaNotesLimits.maxCategory {
                        Text(MexericaNotesStore.validationMessage(for: .categoryTooLong(category.trimmingCharacters(in: .whitespacesAndNewlines).utf16.count)))
                            .font(.caption)
                            .foregroundStyle(Theme.danger)
                    }
                    if store.capabilities?.extras == true {
                        Toggle("Pin note", isOn: $pinned)
                    }
                }

                Section("Content") {
                    TextEditor(text: $bodyText)
                        .frame(minHeight: 220)
                    if bodyText.utf16.count > MexericaNotesLimits.maxBody {
                        Text(MexericaNotesStore.validationMessage(for: .bodyTooLong(bodyText.utf16.count)))
                            .font(.caption)
                            .foregroundStyle(Theme.danger)
                    }
                }

                if currentNote != nil {
                    Section {
                        Button("Delete note", role: .destructive) { confirmDelete = true }
                            .disabled(store.busy)
                    }
                }
            }
            .disabled(store.busy)
            .navigationTitle(currentNote == nil ? "New note" : "Edit note")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { if changed { leaving = true } else { onDismiss() } }.disabled(store.busy)
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") {
                        Task { await performSave() }
                    }
                    .disabled(store.busy || validationProblem != nil)
                }
            }
            .confirmationDialog("Delete this note?", isPresented: $confirmDelete, titleVisibility: .visible) {
                Button("Delete note", role: .destructive) {
                    guard let currentNote else { return }
                    Task {
                        let outcome = await store.delete(currentNote, opId: MexericaNotesAPI.newOpId())
                        handle(outcome)
                    }
                }
            }
        }
        .asksBeforeDiscarding(changed, busy: store.busy, leaving: $leaving, discard: onDismiss)
    }

    private func performSave() async {
        guard !store.busy, validationProblem == nil else { return }
        editorError = nil
        let outcome = await store.save(
            existing: currentNote,
            draftId: draftId,
            draftOpId: draftOpId,
            title: title,
            body: bodyText,
            category: category,
            pinned: pinned,
            archived: currentNote?.archived ?? false
        )
        handle(outcome)
    }

    private func handle(_ outcome: MexericaNotesStore.WriteOutcome) {
        switch outcome {
        case .saved:
            onDismiss()
        case .validationError(let message):
            editorError = message
        case .conflict(let latest):
            conflictLatest = latest
            noteGone = false
            editorError = String(localized: "This note changed elsewhere. Your draft is preserved — choose how to continue.")
        case .gone:
            conflictLatest = nil
            noteGone = true
            editorError = String(localized: "This note was removed elsewhere. Your draft is still here.")
        case .failed(let message):
            editorError = message
        }
    }
}
