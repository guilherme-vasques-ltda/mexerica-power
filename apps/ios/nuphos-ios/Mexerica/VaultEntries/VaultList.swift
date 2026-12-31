import SwiftUI

/// The kinds of information the Vault groups its list by, as on Desktop. Every entry type has one place in `types`.
enum VaultCategory: String, CaseIterable, Identifiable {
    case passwords, keys, documents, personal, notes

    var id: String { rawValue }

    var types: [String] {
        switch self {
        case .passwords: ["site", "login"]
        case .keys: ["api_key"]
        case .documents: ["document"]
        case .personal: ["identity"]
        case .notes: ["note"]
        }
    }

    var title: String {
        switch self {
        case .passwords: String(localized: "Passwords")
        case .keys: String(localized: "Access keys")
        case .documents: String(localized: "Documents")
        case .personal: String(localized: "Personal data")
        case .notes: String(localized: "Notes")
        }
    }

    /// What goes in it, in the words of someone choosing where to save.
    var hint: String {
        switch self {
        case .passwords: String(localized: "For a website, an app or a device")
        case .keys: String(localized: "OpenAI, GitHub and other services")
        case .documents: String(localized: "A PDF or photo, with its expiry date")
        case .personal: String(localized: "Name, address and phone")
        case .notes: String(localized: "Any private text")
        }
    }

    var icon: String {
        switch self {
        case .passwords: "lock"
        case .keys: "key-round"
        case .documents: "file-text"
        case .personal: "user-round"
        case .notes: "sticky-note"
        }
    }

    static func of(_ type: String) -> VaultCategory? { allCases.first { $0.types.contains(type) } }
}

/// One line of the list: a typed entry, or an item saved by name for programs. Without a category
/// this iPhone cannot open it, so the line only says so.
struct VaultLine: Identifiable {
    enum Source {
        case entry(EntryClient.Summary)
        case item(VaultAPI.Summary)
    }

    let id: String
    let title: String
    let about: String
    let category: VaultCategory?
    let source: Source

    init(_ entry: EntryClient.Summary) {
        id = entry.id
        title = entry.title ?? String(localized: "Not available on this device")
        about = entry.type.map(EntryLabels.type) ?? String(localized: "Not shared with this device, or saved by a newer app.")
        category = entry.type.flatMap(VaultCategory.of)
        source = .entry(entry)
    }

    init(_ item: VaultAPI.Summary) {
        id = "item:\(item.name)"
        title = item.name
        about = String(localized: "Used by programs")
        category = .keys
        source = .item(item)
    }

    static func shown(_ lines: [VaultLine], search: String, category: VaultCategory?) -> [VaultLine] {
        lines.filter { line in
            (category == nil || line.category == category)
                && (HomeSearch.normalized(search).isEmpty || (line.category != nil && HomeSearch.matches(search, [line.title])))
        }
    }
}

/// Everything in the Vault in one list: search, a filter per category in use, and a section per category.
struct VaultListSections<Destination: View>: View {
    let lines: [VaultLine]
    /// Deleting straight from the list, for the items that allow it.
    let onDelete: (VaultAPI.Summary) -> Void
    @ViewBuilder let destination: (VaultLine) -> Destination
    @State private var search = ""
    @State private var filter: VaultCategory?

    var body: some View {
        let present = VaultCategory.allCases.filter { category in lines.contains { $0.category == category } }
        // The last one of a kind was deleted: its filter goes with it.
        let only = filter.flatMap { present.contains($0) ? $0 : nil }
        let shown = VaultLine.shown(lines, search: search, category: only)
        Section {
            HStack(spacing: 10) {
                MexericaIcon("search", size: 18).foregroundStyle(Theme.muted)
                TextField("Search the Vault", text: $search)
                    .autocorrectionDisabled()
                    .textInputAutocapitalization(.never)
                    .accessibilityIdentifier("vault.items.search")
            }
            .listRowBackground(Theme.surface)
            if present.count > 1 {
                ScrollView(.horizontal) {
                    HStack(spacing: 8) {
                        chip(String(localized: "All"), lines.count, selected: only == nil) { filter = nil }
                        ForEach(present) { category in
                            chip(category.title, lines.count { $0.category == category }, selected: only == category) { filter = category }
                        }
                    }
                }
                .scrollIndicators(.hidden)
                .listRowInsets(EdgeInsets(top: 10, leading: 0, bottom: 0, trailing: 0))
                .listRowBackground(Color.clear)
                .listRowSeparator(.hidden)
            }
            if shown.isEmpty {
                HStack {
                    Text("Nothing matches.").foregroundStyle(Theme.muted)
                    Spacer()
                    Button("Clear filters") { search = ""; filter = nil }
                }
                .listRowBackground(Theme.surface)
            }
        }
        ForEach(VaultCategory.allCases) { category in
            section(shown.filter { $0.category == category }) {
                HStack(spacing: 8) {
                    LucideIcon(category.icon, size: 16).foregroundStyle(Theme.brandText)
                    Text(category.title)
                }
            }
        }
        section(shown.filter { $0.category == nil }) { Text("Not available on this device") }
    }

    @ViewBuilder
    private func section(_ own: [VaultLine], @ViewBuilder header: () -> some View) -> some View {
        if !own.isEmpty {
            Section {
                ForEach(own) { line in
                    if line.category == nil {
                        row(line)
                    } else {
                        NavigationLink { destination(line) } label: { row(line) }
                            .swipeActions {
                                if case .item(let item) = line.source {
                                    Button("Delete", role: .destructive) { onDelete(item) }
                                }
                            }
                    }
                }
            } header: {
                header().accessibilityElement(children: .combine).accessibilityAddTraits(.isHeader)
            }
            .listRowBackground(Theme.surface)
        }
    }

    private func row(_ line: VaultLine) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(line.title).font(.body.weight(.medium)).foregroundStyle(Theme.heading).lineLimit(1)
            Text(line.about).font(.footnote).foregroundStyle(Theme.muted).lineLimit(2)
        }
    }

    private func chip(_ title: String, _ count: Int, selected: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 5) {
                Text(title).foregroundStyle(selected ? Theme.brandText : Theme.body)
                Text(count, format: .number).foregroundStyle(Theme.muted)
            }
            .font(.footnote.weight(.medium))
            .padding(.horizontal, 12)
            .frame(minHeight: 34)
            .background(selected ? Theme.brand.opacity(0.12) : Theme.surface, in: Capsule())
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

/// Adding to the Vault: what kind of information it is, then its form. Passwords and keys come in
/// two kinds, picked in the form itself.
struct VaultAddSheet: View {
    let model: VaultEntriesModel
    let store: VaultStore
    @Environment(\.dismiss) private var dismiss
    @State private var type: String?

    /// A key kept by name, which programs and the terminal read.
    static let programKey = "program"

    var body: some View {
        if type == Self.programKey {
            VaultItemEditor(store: store, name: nil, value: "", seen: nil, sharedWith: nil)
        } else {
            NavigationStack {
                if let type {
                    VaultEntryForm(model: model, type: type, editing: nil, id: nil, kind: Binding(get: { type }, set: { self.type = $0 }))
                } else {
                    picker
                }
            }
        }
    }

    private var picker: some View {
        List {
            ForEach(VaultCategory.allCases.filter { $0 != .documents || model.documents }) { category in
                Button { type = category.types[0] } label: {
                    HStack(spacing: 14) {
                        LucideIcon(category.icon, size: 20).foregroundStyle(Theme.brandText)
                        VStack(alignment: .leading, spacing: 3) {
                            Text(category.title).font(.body.weight(.medium)).foregroundStyle(Theme.heading)
                            Text(category.hint).font(.footnote).foregroundStyle(Theme.muted)
                        }
                    }
                    .padding(.vertical, 4)
                }
            }
            .listRowBackground(Theme.surface)
        }
        .scrollContentBackground(.hidden)
        .background(Theme.canvas)
        .navigationTitle("What do you want to save?")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
    }
}

/// What keeps the Vault safe, after what people come for: folded until opened, or until something in it waits.
struct VaultSecurityRow: View {
    let open: Bool
    let waiting: Bool
    let onToggle: () -> Void

    var body: some View {
        Section {
            Button(action: onToggle) {
                HStack(spacing: 14) {
                    LucideIcon("shield-check", size: 20).foregroundStyle(Theme.brandText)
                    VStack(alignment: .leading, spacing: 3) {
                        Text("Devices and security").font(.body.weight(.medium)).foregroundStyle(Theme.heading)
                        Text(waiting ? "Something here needs you." : "Which devices open your Vault, and its password.")
                            .font(.footnote).foregroundStyle(Theme.muted)
                    }
                    Spacer(minLength: 8)
                    LucideIcon(open ? "chevron-up" : "chevron-down", size: 16).foregroundStyle(Theme.muted)
                }
            }
        }
        .listRowBackground(Theme.surface)
    }
}
