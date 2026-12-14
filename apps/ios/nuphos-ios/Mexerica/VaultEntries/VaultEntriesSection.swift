import CryptoKit
import SwiftUI
import UniformTypeIdentifiers

/// Typed Vault entries (MEP-561) inside the Vault screen, once this iPhone is in the vault and the
/// server keeps entries: search, filter, open, create. On appear and whenever the devices change
/// (one left), the entries a departed device held are sealed again.
@MainActor @Observable
final class VaultEntriesModel {
    let client: EntryClient
    private(set) var available = false
    private(set) var documents = false
    private(set) var entries: [EntryClient.Summary]?
    var failure: String?

    init(client: EntryClient) { self.client = client }

    func start(deviceIds: [String]) async {
        if !available {
            available = await client.available()
            documents = available ? await client.documents() : false
        }
        guard available else { return }
        _ = try? await client.rotateLeft()
        await refresh()
    }

    func refresh() async {
        do {
            entries = try await client.list()
            failure = nil
        } catch {
            // A task restarted by a device change is cancelled, not failed: keep what is shown.
            if Task.isCancelled || error is CancellationError || (error as? URLError)?.code == .cancelled { return }
            failure = error.localizedDescription
        }
    }
}

struct VaultEntriesSection: View {
    @Bindable var model: VaultEntriesModel
    let deviceIds: [String]
    @State private var search = ""
    @State private var filter: String?
    @State private var creating: String?

    var body: some View {
        if model.available {
            Section {
                TextField("Search by title", text: $search).textInputAutocapitalization(.never)
                Picker("Filter by type", selection: $filter) {
                    Text("All types").tag(String?.none)
                    ForEach(EntrySchema.types, id: \.self) { Text(EntryLabels.type($0)).tag(String?.some($0)) }
                }
                let shown = (model.entries ?? []).filter { entry in
                    (filter == nil || entry.type == filter) &&
                        (search.trimmingCharacters(in: .whitespaces).isEmpty || entry.title?.localizedCaseInsensitiveContains(search.trimmingCharacters(in: .whitespaces)) == true)
                }
                if model.entries == nil {
                    ProgressView().frame(maxWidth: .infinity)
                } else if model.entries?.isEmpty == true {
                    Text("No entries yet.").foregroundStyle(Theme.muted)
                } else if shown.isEmpty {
                    Button("Clear filters") { search = ""; filter = nil }
                }
                ForEach(shown) { entry in
                    if entry.type != nil {
                        NavigationLink {
                            VaultEntryView(model: model, summary: entry)
                        } label: { row(entry) }
                    } else {
                        row(entry)
                    }
                }
                if let failure = model.failure { Text(failure).foregroundStyle(.red) }
            } header: {
                HStack {
                    Text("Entries")
                    Spacer()
                    Menu {
                        ForEach(EntrySchema.types.filter { $0 != "document" || model.documents }, id: \.self) { type in
                            Button(EntryLabels.type(type)) { creating = type }
                        }
                    } label: { Text("New entry") }
                }
            }
            .listRowBackground(Theme.surface)
            .sheet(item: Binding(get: { creating.map(Creating.init) }, set: { creating = $0?.type })) { new in
                NavigationStack { VaultEntryForm(model: model, type: new.type, editing: nil, id: nil) }
            }
        }
    }

    private func row(_ entry: EntryClient.Summary) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(entry.title ?? String(localized: "Not available on this device"))
                .font(.system(size: 15, weight: .medium)).foregroundStyle(Theme.heading).lineLimit(1)
            Text(entry.type.map(EntryLabels.type) ?? String(localized: "Not shared with this device, or saved by a newer app."))
                .font(.system(size: 13)).foregroundStyle(Theme.muted).lineLimit(2)
        }
    }

    private struct Creating: Identifiable {
        let type: String
        var id: String { type }
    }
}

/// One entry: Bot-visible fields shown, masked ones revealed one at a time for 20 s, copy with a
/// 30 s expiry, edit and delete, and a document's file saved as a copy.
struct VaultEntryView: View {
    let model: VaultEntriesModel
    let summary: EntryClient.Summary
    @Environment(\.dismiss) private var dismiss
    @State private var opened: EntryClient.Opened?
    @State private var revealed: Set<String> = []
    @State private var editing = false
    @State private var deleting = false
    @State private var exporting: ExportedFile?
    @State private var confirmingCopy = false
    @State private var failure: String?

    var body: some View {
        List {
            if let entry = opened?.entry {
                if let alias = entry.alias {
                    Section { LabeledContent("Name for Bots", value: alias) }.listRowBackground(Theme.surface)
                }
                Section {
                    ForEach(EntrySchema.fields[entry.type] ?? [], id: \.id) { spec in
                        if let value = entry.fields[spec.id] { fieldRow(spec, value) }
                    }
                    if let file = entry.file {
                        HStack {
                            VStack(alignment: .leading) {
                                Text(EntryLabels.field("file")).font(.system(size: 12)).foregroundStyle(Theme.muted)
                                Text(file.name).lineLimit(1)
                            }
                            Spacer()
                            Button("Save a copy…") { confirmingCopy = true }.buttonStyle(.bordered)
                        }
                    }
                }
                .listRowBackground(Theme.surface)
                Section {
                    Button("Edit") { editing = true }
                    Button("Delete", role: .destructive) { deleting = true }
                }
                .listRowBackground(Theme.surface)
            } else if let failure {
                Text(failure).foregroundStyle(.red)
            } else {
                ProgressView().frame(maxWidth: .infinity)
            }
        }
        .scrollContentBackground(.hidden)
        .background(Theme.canvas)
        .navigationTitle(summary.title ?? "")
        .navigationBarTitleDisplayMode(.inline)
        .task(id: summary.revision) { await load() }
        .sheet(isPresented: $editing) {
            NavigationStack { VaultEntryForm(model: model, type: summary.type ?? "note", editing: opened, id: summary.id) }
        }
        .confirmationDialog("Save a readable copy of this file?", isPresented: $confirmingCopy, titleVisibility: .visible) {
            Button("Save a copy") { Task { await saveCopy() } }
            Button("Cancel", role: .cancel) {}
        } message: { Text("The copy is not encrypted: anyone who can open its folder can read it.") }
        .confirmationDialog("Delete this item?", isPresented: $deleting, titleVisibility: .visible) {
            Button("Delete", role: .destructive) {
                Task {
                    do {
                        try await model.client.remove(summary.id, revision: opened?.revision ?? summary.revision)
                        await model.refresh()
                        dismiss()
                    } catch { failure = error.localizedDescription }
                }
            }
            Button("Cancel", role: .cancel) {}
        } message: { Text("Every device loses it. This cannot be undone.") }
        .fileExporter(isPresented: Binding(get: { exporting != nil }, set: { if !$0 { exporting = nil } }),
                      document: exporting, contentType: .data, defaultFilename: exporting?.name) { _ in exporting = nil }
        .vaultPrivacyCover()
        .onDisappear { revealed = [] }
    }

    private func fieldRow(_ spec: EntrySchema.Field, _ value: String) -> some View {
        let visible = spec.bot || revealed.contains(spec.id)
        return HStack {
            VStack(alignment: .leading, spacing: 2) {
                Text(EntryLabels.field(spec.id)).font(.system(size: 12)).foregroundStyle(Theme.muted)
                Text(visible ? value : "••••••••").font(.system(size: 15, design: .monospaced)).textSelection(.disabled)
                    .accessibilityLabel(visible ? Text(value) : Text("Hidden value"))
            }
            Spacer()
            if !spec.bot {
                Button(revealed.contains(spec.id) ? "Hide" : "Show") { toggle(spec.id) }.buttonStyle(.borderless)
            }
            Button("Copy") {
                UIPasteboard.general.setItems([[UTType.utf8PlainText.identifier: value]],
                                              options: [.expirationDate: Date().addingTimeInterval(30), .localOnly: true])
            }
            .buttonStyle(.borderless)
        }
    }

    private func toggle(_ id: String) {
        if revealed.contains(id) { revealed.remove(id); return }
        revealed.insert(id)
        Task {
            try? await Task.sleep(for: .seconds(20))
            revealed.remove(id)
        }
    }

    private func load() async {
        do { opened = try await model.client.read(summary.id) } catch { failure = error.localizedDescription }
    }

    private func saveCopy() async {
        do {
            let file = try await model.client.fileOf(summary.id)
            exporting = ExportedFile(name: file.name, bytes: file.bytes)
        } catch { failure = error.localizedDescription }
    }
}

/// A document's file handed to the system "save to Files" sheet, which asks where it goes.
struct ExportedFile: FileDocument {
    static var readableContentTypes: [UTType] { [.data] }
    let name: String
    let bytes: Data

    init(name: String, bytes: Data) {
        self.name = name
        self.bytes = bytes
    }

    init(configuration: ReadConfiguration) throws { throw CocoaError(.fileReadUnsupportedScheme) }

    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper { FileWrapper(regularFileWithContents: bytes) }
}

/// Creating or editing one entry. A masked field starts empty on an edit and, left empty, keeps
/// its saved value. The alias says it is shown to the Bot.
struct VaultEntryForm: View {
    let model: VaultEntriesModel
    let type: String
    let editing: EntryClient.Opened?
    let id: String?
    @Environment(\.dismiss) private var dismiss
    @State private var title = ""
    @State private var alias = ""
    @State private var values: [String: String] = [:]
    @State private var file: EntrySchema.FileRef?
    @State private var picking = false
    @State private var failures: [String: String] = [:]
    @State private var busy = false

    var body: some View {
        Form {
            Section {
                TextField("Title", text: $title)
                hint("title", default: String(localized: "Shown only on your devices."))
                if type != "note" {
                    TextField("Name for Bots", text: $alias)
                    hint("alias", default: String(localized: "Optional. This name is shown to the Bot; leave out personal data."))
                }
            }
            if type == "document" {
                Section {
                    HStack {
                        Button("Choose a file…") { picking = true }.disabled(busy)
                        Text(file?.name ?? String(localized: "No file chosen")).foregroundStyle(Theme.muted).lineLimit(1)
                    }
                    hint("file", default: String(localized: "A PDF, JPEG or PNG up to 10 MiB, encrypted on this device. Never sent to the AI."))
                }
            }
            Section {
                ForEach(EntrySchema.fields[type] ?? [], id: \.id) { spec in
                    let binding = Binding(get: { values[spec.id] ?? "" }, set: { values[spec.id] = $0 })
                    let keep = !spec.bot && editing?.entry.fields[spec.id] != nil
                    Group {
                        if spec.kind == .secret {
                            SecureField(EntryLabels.field(spec.id), text: binding, prompt: keep ? Text("Leave empty to keep the saved value") : nil)
                        } else {
                            TextField(EntryLabels.field(spec.id), text: binding,
                                      prompt: keep ? Text("Leave empty to keep the saved value") : Text(EntryLabels.field(spec.id)),
                                      axis: spec.kind == .multiline ? .vertical : .horizontal)
                                .keyboardType(spec.kind == .phone ? .phonePad : spec.kind == .origin ? .URL : .default)
                                .textInputAutocapitalization(spec.kind == .origin || spec.id == "login" || spec.id == "username" ? .never : .sentences)
                        }
                    }
                    hint(spec.id, default: spec.bot ? String(localized: "Shown to the Bot when you share this item.")
                        : String(localized: "Hidden. Never sent to the AI."))
                }
            }
        }
        .navigationTitle(editing == nil ? EntryLabels.type(type) : String(localized: "Edit"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
            ToolbarItem(placement: .confirmationAction) { Button("Save") { Task { await save() } }.disabled(busy) }
        }
        .fileImporter(isPresented: $picking, allowedContentTypes: [.pdf, .jpeg, .png]) { result in
            guard case .success(let url) = result else { return }
            Task { await attach(url) }
        }
        .onAppear {
            guard let old = editing?.entry else { return }
            title = old.title
            alias = old.alias ?? ""
            values = old.fields.filter { id, _ in (EntrySchema.fields[type] ?? []).first { $0.id == id }?.bot == true }
            file = old.file
        }
        .vaultPrivacyCover()
    }

    private func hint(_ field: String, default text: String) -> some View {
        Text(failures[field] ?? text).font(.system(size: 12)).foregroundStyle(failures[field] == nil ? Theme.muted : .red)
    }

    private func attach(_ url: URL) async {
        busy = true
        defer { busy = false }
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        guard let bytes = try? Data(contentsOf: url), let ref = try? await model.client.attach(name: url.lastPathComponent, bytes: bytes) else {
            failures["file"] = String(localized: "Use a PDF, JPEG or PNG up to 10 MiB.")
            return
        }
        file = ref
        failures["file"] = nil
    }

    private func save() async {
        busy = true
        defer { busy = false }
        var fields: [String: String] = [:]
        for spec in EntrySchema.fields[type] ?? [] {
            let typed = values[spec.id] ?? ""
            if !typed.isEmpty { fields[spec.id] = typed } else if !spec.bot, let old = editing?.entry.fields[spec.id] { fields[spec.id] = old }
        }
        let trimmed = alias.trimmingCharacters(in: .whitespaces)
        let entry = EntrySchema.Entry(type: type, title: title, alias: type == "note" || trimmed.isEmpty ? nil : alias,
                                      fields: fields, file: type == "document" ? file : nil)
        do {
            try await model.client.save(entry, id: id, revision: editing?.revision, deviceIds: editing?.deviceIds ?? [])
            await model.refresh()
            dismiss()
        } catch let refused as EntryClient.Refused {
            // An entry-level refusal (too large) has no field of its own: it shows under the title.
            failures = Dictionary(refused.failures.map { ($0.field.isEmpty ? "title" : $0.field, EntryLabels.error($0.code)) },
                                  uniquingKeysWith: { a, _ in a })
        } catch {
            failures = ["title": error.localizedDescription]
        }
    }
}

enum EntryLabels {
    static func type(_ type: String) -> String {
        switch type {
        case "site": String(localized: "Website login")
        case "api_key": String(localized: "API key")
        case "login": String(localized: "Username and password")
        case "document": String(localized: "Document")
        case "identity": String(localized: "Identity")
        default: String(localized: "Secure note")
        }
    }

    static func field(_ id: String) -> String {
        switch id {
        case "site": String(localized: "Website")
        case "login": String(localized: "Login")
        case "password": String(localized: "Password")
        case "key": String(localized: "Key")
        case "username": String(localized: "Username")
        case "category": String(localized: "Category")
        case "number": String(localized: "Number")
        case "issuer": String(localized: "Issuer")
        case "issued": String(localized: "Issue date (YYYY-MM-DD)")
        case "expires": String(localized: "Expiry date (YYYY-MM-DD)")
        case "fullName": String(localized: "Full name")
        case "gender": String(localized: "Gender")
        case "birthDate": String(localized: "Date of birth (YYYY-MM-DD)")
        case "occupation": String(localized: "Occupation")
        case "workAddress": String(localized: "Work address")
        case "homeAddress": String(localized: "Home address")
        case "workPhone": String(localized: "Work phone")
        case "mainPhone": String(localized: "Main phone")
        case "text": String(localized: "Text")
        case "file": String(localized: "File")
        default: id
        }
    }

    static func error(_ code: String) -> String {
        switch code {
        case "required": String(localized: "Required.")
        case "too_long": String(localized: "Too long.")
        case "invalid_site": String(localized: "Use an https:// address, without a user or password in it.")
        case "invalid_date": String(localized: "Use a real date (YYYY-MM-DD).")
        case "future_date": String(localized: "This date is in the future.")
        case "before_issued": String(localized: "The expiry date is before the issue date.")
        case "invalid_phone": String(localized: "Use a phone number.")
        case "too_large": String(localized: "This entry is too large.")
        case "invalid_file": String(localized: "Use a PDF, JPEG or PNG up to 10 MiB.")
        default: String(localized: "Check this field.")
        }
    }
}
