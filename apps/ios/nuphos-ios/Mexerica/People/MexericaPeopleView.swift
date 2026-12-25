import SwiftUI

/// Native Personal People screen connected to `/teams/:teamId/personal-people/v1`.
struct MexericaPeopleView: View {
    let token: String
    let teamId: String
    let userId: String
    let openConversation: (String) -> Void
    let onClose: () -> Void

    @State private var store: MexericaPeopleStore
    @State private var creatingNew = false

    init(
        token: String,
        teamId: String,
        userId: String,
        openConversation: @escaping (String) -> Void,
        onClose: @escaping () -> Void
    ) {
        self.token = token
        self.teamId = teamId
        self.userId = userId
        self.openConversation = openConversation
        self.onClose = onClose
        _store = State(initialValue: MexericaPeopleStore(token: token, teamId: teamId, userId: userId))
    }

    var body: some View {
        NavigationStack {
            Group {
                switch store.phase {
                case .loading:
                    VStack(spacing: 12) {
                        ProgressView()
                        Text("Loading people…")
                            .font(.subheadline)
                            .foregroundStyle(Theme.muted)
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(Theme.canvas)

                case .unavailable:
                    VStack(spacing: 14) {
                        MexericaIcon("people", size: 36)
                            .foregroundStyle(Theme.muted)
                        Text("People not available yet")
                            .font(.headline)
                            .foregroundStyle(Theme.heading)
                        Text("This workspace doesn't have People turned on yet.")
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
            .navigationTitle("People")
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
                        Button { creatingNew = true } label: {
                            MexericaIcon("plus", size: 18)
                                .foregroundStyle(Theme.heading)
                                .frame(width: 44, height: 44)
                        }
                        .accessibilityLabel("New contact")
                    }
                }
            }
            .task { await store.load() }
            .sheet(isPresented: $creatingNew) {
                MexericaPersonEditorSheet(store: store, existing: nil) { creatingNew = false }
            }
        }
    }

    private var readyContent: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                if let notice = store.notice {
                    Text(notice)
                        .font(.footnote)
                        .foregroundStyle(Theme.attention)
                        .padding(.horizontal, 16)
                }

                if store.filteredPeople.isEmpty {
                    VStack(spacing: 12) {
                        MexericaIcon("people", size: 36)
                            .foregroundStyle(Theme.muted)
                        Text(store.query.isEmpty ? LocalizedStringKey("No people yet") : LocalizedStringKey("No matching people"))
                            .font(.headline)
                            .foregroundStyle(Theme.heading)
                        Text("Keep contacts, key dates and conversation history in one place.")
                            .font(.subheadline)
                            .foregroundStyle(Theme.body)
                            .multilineTextAlignment(.center)
                        if store.query.isEmpty {
                            Button("New contact") { creatingNew = true }
                                .prominentButton()
                                .padding(.top, 4)
                        }
                    }
                    .padding(32)
                    .frame(maxWidth: .infinity)
                } else {
                    LazyVStack(spacing: 8) {
                        ForEach(store.filteredPeople) { person in
                            NavigationLink {
                                MexericaPersonDetailView(
                                    store: store,
                                    personId: person.id,
                                    openConversation: { sessionId in
                                        onClose()
                                        openConversation(sessionId)
                                    }
                                )
                            } label: {
                                personRow(person)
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
        .searchable(text: $store.query, prompt: Text("Search people"))
        .refreshable { await store.load() }
    }

    private func personRow(_ person: MexericaPerson) -> some View {
        HStack(spacing: 12) {
            Text(verbatim: person.initials)
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(Theme.heading)
                .frame(width: 40, height: 40)
                .background(Theme.sunken, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: person.name)
                    .font(.body.weight(.semibold))
                    .foregroundStyle(Theme.heading)
                    .lineLimit(1)
                let subtitle = [person.relation, person.log.first?.text ?? person.contact ?? ""]
                    .filter { !$0.isEmpty }
                    .joined(separator: " · ")
                if !subtitle.isEmpty {
                    Text(verbatim: subtitle)
                        .font(.footnote)
                        .foregroundStyle(Theme.muted)
                        .lineLimit(1)
                }
            }
            Spacer(minLength: 4)
            MexericaIcon("chev-r", size: 15)
                .foregroundStyle(Theme.muted)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 11)
        .frame(minHeight: 62)
        .raisedCard(cornerRadius: 14)
    }
}

private struct MexericaPersonDetailView: View {
    let store: MexericaPeopleStore
    let personId: String
    let openConversation: (String) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var editing: MexericaPerson?
    @State private var historyDraft = ""
    @State private var pendingHistory: MexericaHistoryDraft?
    @State private var detailError: String?
    @State private var confirmDelete = false

    private var person: MexericaPerson? { store.person(id: personId) }

    private var historyProblem: MexericaPeopleLimits.Problem? {
        MexericaPeopleLimits.validateHistory(historyDraft)
    }

    var body: some View {
        ScrollView {
            if let person {
                VStack(alignment: .leading, spacing: 16) {
                    if let detailError {
                        Text(detailError)
                            .font(.footnote)
                            .foregroundStyle(Theme.attention)
                            .padding(12)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .raisedCard(cornerRadius: 12)
                    }

                    HStack(spacing: 14) {
                        Text(verbatim: person.initials)
                            .font(.title3.weight(.semibold))
                            .foregroundStyle(Theme.heading)
                            .frame(width: 52, height: 52)
                            .background(Theme.sunken, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                        VStack(alignment: .leading, spacing: 3) {
                            Text(verbatim: person.name)
                                .font(.title3.weight(.semibold))
                                .foregroundStyle(Theme.heading)
                            if !person.relation.isEmpty {
                                Text(verbatim: person.relation)
                                    .font(.subheadline)
                                    .foregroundStyle(Theme.muted)
                            }
                            if let contact = person.contact, !contact.isEmpty {
                                Text(verbatim: contact)
                                    .font(.footnote)
                                    .foregroundStyle(Theme.body)
                            }
                        }
                        Spacer(minLength: 0)
                    }
                    .padding(16)
                    .raisedCard(cornerRadius: 16)

                    if store.capabilities?.history == true || !person.log.isEmpty {
                        VStack(alignment: .leading, spacing: 10) {
                            Text("History")
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(Theme.heading)

                            if store.capabilities?.history == true {
                                HStack(spacing: 8) {
                                    TextField("Add to history…", text: $historyDraft)
                                        .disabled(store.busy)
                                        .textFieldStyle(.plain)
                                        .padding(.horizontal, 12)
                                        .frame(minHeight: 44)
                                        .background(Theme.sunken, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                                    Button("Add") {
                                        let text = historyDraft.trimmingCharacters(in: .whitespacesAndNewlines)
                                        let draft = pendingHistory.flatMap { $0.entry.text == text ? $0 : nil }
                                            ?? MexericaHistoryDraft(text: text)
                                        pendingHistory = draft
                                        detailError = nil
                                        Task {
                                            let outcome = await store.addHistoryEntry(to: person, draft: draft)
                                            switch outcome {
                                            case .saved:
                                                if historyDraft.trimmingCharacters(in: .whitespacesAndNewlines) == text {
                                                    historyDraft = ""
                                                }
                                                pendingHistory = nil
                                                detailError = nil
                                            case .validationError(let msg), .failed(let msg):
                                                detailError = msg
                                            case .conflict:
                                                pendingHistory = nil
                                                detailError = String(localized: "This contact changed elsewhere. Your draft is preserved — tap Add again.")
                                            }
                                        }
                                    }
                                    .prominentButton()
                                    .disabled(store.busy || historyProblem != nil)
                                }
                                let trimmedCount = historyDraft.trimmingCharacters(in: .whitespacesAndNewlines).utf16.count
                                if trimmedCount > MexericaPeopleLimits.maxLogText {
                                    Text(MexericaPeopleStore.validationMessage(for: .historyTooLong(trimmedCount)))
                                        .font(.caption)
                                        .foregroundStyle(Theme.danger)
                                }
                            }

                            if person.log.isEmpty {
                                Text("No history entries yet.")
                                    .font(.footnote)
                                    .foregroundStyle(Theme.muted)
                            } else {
                                ForEach(person.log) { entry in
                                    VStack(alignment: .leading, spacing: 4) {
                                        Text(verbatim: entry.text)
                                            .font(.subheadline)
                                            .foregroundStyle(Theme.heading)
                                        HStack {
                                            Text(formattedDate(entry.at))
                                                .font(.caption)
                                                .foregroundStyle(Theme.muted)
                                            Spacer()
                                            if let sessionId = entry.sessionId {
                                                Button("Open conversation") { openConversation(sessionId) }
                                                    .font(.caption.weight(.medium))
                                                    .foregroundStyle(Theme.link)
                                            }
                                        }
                                    }
                                    .padding(12)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                    .background(Theme.sunken.opacity(0.6), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                                }
                            }
                        }
                        .padding(16)
                        .raisedCard(cornerRadius: 16)
                    }

                    if !person.notes.isEmpty {
                        VStack(alignment: .leading, spacing: 6) {
                            Text("Notes")
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(Theme.heading)
                            Text(verbatim: person.notes)
                                .font(.subheadline)
                                .foregroundStyle(Theme.body)
                        }
                        .padding(16)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .raisedCard(cornerRadius: 16)
                    }

                    if !person.dates.isEmpty {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("Important dates")
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(Theme.heading)
                            ForEach(person.dates) { d in
                                HStack {
                                    Text(verbatim: d.label).font(.subheadline).foregroundStyle(Theme.heading)
                                    Spacer()
                                    Text(verbatim: d.year.map { String(format: "%02d/%02d/%04d", d.day, d.month, $0) }
                                         ?? String(format: "%02d/%02d", d.day, d.month))
                                        .font(.footnote.monospacedDigit())
                                        .foregroundStyle(Theme.muted)
                                }
                            }
                        }
                        .padding(16)
                        .raisedCard(cornerRadius: 16)
                    }

                    Button("Delete contact", role: .destructive) { confirmDelete = true }
                        .font(.subheadline.weight(.medium))
                        .frame(maxWidth: .infinity, minHeight: 48)
                        .foregroundStyle(Theme.danger)
                        .background(Theme.raised, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(Theme.hairline))
                        .buttonStyle(.plain)
                }
                .padding(16)
            }
        }
        .background(Theme.canvas)
        .navigationTitle(person?.name ?? "")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if person != nil {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Edit") { editing = person }.disabled(store.busy)
                }
            }
        }
        .sheet(item: $editing) { original in
            MexericaPersonEditorSheet(store: store, existing: original) { editing = nil }
        }
        .confirmationDialog("Delete this contact?", isPresented: $confirmDelete, titleVisibility: .visible) {
            Button("Delete contact", role: .destructive) {
                guard let person else { return }
                Task {
                    let outcome = await store.delete(person, opId: MexericaPeopleAPI.newOpId())
                    switch outcome {
                    case .saved:
                        dismiss()
                    case .conflict:
                        detailError = String(localized: "This contact changed elsewhere. Review it and try again.")
                    case .validationError(let msg), .failed(let msg):
                        detailError = msg
                    }
                }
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

private struct MexericaPersonEditorSheet: View {
    let store: MexericaPeopleStore
    let onDismiss: () -> Void

    @State private var currentPerson: MexericaPerson?
    @State private var draftId: String
    @State private var draftOpId: String
    @State private var name: String
    @State private var relation: String
    @State private var contact: String
    @State private var notes: String
    @State private var editorError: String?
    @State private var conflictLatest: MexericaPerson?
    @State private var removedElsewhere = false
    @State private var leaving = false

    init(store: MexericaPeopleStore, existing: MexericaPerson?, onDismiss: @escaping () -> Void) {
        self.store = store
        self.onDismiss = onDismiss
        _currentPerson = State(initialValue: existing)
        _draftId = State(initialValue: existing?.id ?? UUID().uuidString.lowercased())
        _draftOpId = State(initialValue: MexericaPeopleAPI.newOpId())
        _name = State(initialValue: existing?.name ?? "")
        _relation = State(initialValue: existing?.relation ?? "")
        _contact = State(initialValue: existing?.contact ?? "")
        _notes = State(initialValue: existing?.notes ?? "")
    }

    /// A contact removed elsewhere now exists only here.
    private var changed: Bool {
        removedElsewhere || name.differsTrimmed(from: currentPerson?.name) || relation.differsTrimmed(from: currentPerson?.relation)
            || contact.differsTrimmed(from: currentPerson?.contact) || notes != (currentPerson?.notes ?? "")
    }

    private var validationProblem: MexericaPeopleLimits.Problem? {
        MexericaPeopleLimits.validatePerson(name: name, relation: relation, contact: contact, notes: notes)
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
                                        currentPerson = latest
                                        name = latest.name
                                        relation = latest.relation
                                        contact = latest.contact ?? ""
                                        notes = latest.notes
                                        draftOpId = MexericaPeopleAPI.newOpId()
                                        conflictLatest = nil
                                        self.editorError = nil
                                    }
                                    .font(.footnote.weight(.medium))
                                    .foregroundStyle(Theme.link)

                                    Button("Save my version") {
                                        currentPerson = latest
                                        draftOpId = MexericaPeopleAPI.newOpId()
                                        conflictLatest = nil
                                        self.editorError = nil
                                        Task { await performSave() }
                                    }
                                    .font(.footnote.weight(.semibold))
                                    .foregroundStyle(Theme.actionPrimary)
                                    .disabled(validationProblem != nil)
                                }
                            } else if removedElsewhere {
                                Button("Save as new contact") {
                                    currentPerson = nil
                                    draftId = UUID().uuidString.lowercased()
                                    draftOpId = MexericaPeopleAPI.newOpId()
                                    removedElsewhere = false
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
                    TextField("Name", text: $name)
                    if name.trimmingCharacters(in: .whitespacesAndNewlines).utf16.count > MexericaPeopleLimits.maxName {
                        Text(MexericaPeopleStore.validationMessage(for: .nameTooLong(name.trimmingCharacters(in: .whitespacesAndNewlines).utf16.count)))
                            .font(.caption)
                            .foregroundStyle(Theme.danger)
                    }
                    TextField("Relation or role", text: $relation)
                    if relation.trimmingCharacters(in: .whitespacesAndNewlines).utf16.count > MexericaPeopleLimits.maxRelation {
                        Text(MexericaPeopleStore.validationMessage(for: .relationTooLong(relation.trimmingCharacters(in: .whitespacesAndNewlines).utf16.count)))
                            .font(.caption)
                            .foregroundStyle(Theme.danger)
                    }
                    if store.capabilities?.extras == true {
                        TextField("Contact (email or phone)", text: $contact)
                        if contact.trimmingCharacters(in: .whitespacesAndNewlines).utf16.count > MexericaPeopleLimits.maxContact {
                            Text(MexericaPeopleStore.validationMessage(for: .contactTooLong(contact.trimmingCharacters(in: .whitespacesAndNewlines).utf16.count)))
                                .font(.caption)
                                .foregroundStyle(Theme.danger)
                        }
                    }
                }
                Section("Notes") {
                    TextEditor(text: $notes)
                        .frame(minHeight: 160)
                    if notes.utf16.count > MexericaPeopleLimits.maxNotes {
                        Text(MexericaPeopleStore.validationMessage(for: .notesTooLong(notes.utf16.count)))
                            .font(.caption)
                            .foregroundStyle(Theme.danger)
                    }
                }
            }
            .disabled(store.busy)
            .navigationTitle(currentPerson == nil ? "New contact" : "Edit contact")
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
        }
        .asksBeforeDiscarding(changed, busy: store.busy, leaving: $leaving, discard: onDismiss)
    }

    private func performSave() async {
        guard !store.busy, validationProblem == nil else { return }
        editorError = nil
        let outcome = await store.save(
            existing: currentPerson,
            draftId: draftId,
            draftOpId: draftOpId,
            name: name,
            relation: relation,
            contact: contact,
            notes: notes
        )
        switch outcome {
        case .saved:
            onDismiss()
        case .validationError(let message), .failed(let message):
            editorError = message
        case .conflict(let latest):
            conflictLatest = latest
            removedElsewhere = (latest == nil && currentPerson != nil)
            editorError = latest != nil
                ? String(localized: "This contact changed elsewhere. Your draft is preserved — choose how to continue.")
                : String(localized: "This contact was removed elsewhere. Your draft is still here.")
        }
    }
}
