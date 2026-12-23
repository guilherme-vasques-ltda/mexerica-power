import SwiftUI

/// Settings -> Conversations -> "Act without asking when it can be undone": the one place that turns it off, whole or by kind.
struct ActAloneSettingsSection: View {
    let model: AloneSettingsModel
    let token: String
    let teamId: String
    var onUndone: () -> Void

    var body: some View {
        if model.offered {
            Section {
                if let settings = model.settings {
                    Toggle("Act without asking when it can be undone", isOn: Binding(
                        get: { !settings.off }, set: { on in Task { await model.turnOff(!on) } }))
                        .disabled(model.saving)
                        .accessibilityIdentifier("alone-on")
                    if !settings.off {
                        Text("Always ask first").font(.footnote).foregroundStyle(Theme.muted).accessibilityAddTraits(.isHeader)
                            .listRowSeparator(.hidden, edges: .bottom)
                        ForEach(AloneKind.allCases, id: \.self) { kind in
                            Toggle(kind.label, isOn: Binding(
                                get: { settings.ask.contains(kind) }, set: { ask in Task { await model.askFirst(kind, ask) } }))
                                .disabled(model.saving)
                                .accessibilityLabel(Text("Always ask first: \(Text(kind.label))"))
                                .accessibilityIdentifier("alone-ask-\(kind.rawValue)")
                        }
                    }
                    if model.saveFailed { Text("Could not save. Try again.").font(.footnote).foregroundStyle(Theme.muted) }
                } else if model.loadFailed {
                    HStack {
                        Text("Could not load your choices.").foregroundStyle(Theme.muted)
                        Spacer()
                        Button("Retry") { Task { await model.load() } }
                    }
                } else {
                    ProgressView().frame(maxWidth: .infinity)
                }
                NavigationLink("Changes you can undo") { AloneChangesPage(token: token, teamId: teamId, onUndone: onUndone) }
                    .accessibilityIdentifier("alone-changes")
            } footer: {
                if model.settings?.off == true {
                    Text("Off: Berga and your Bots ask before every one of these.")
                } else {
                    Text("When you ask in your private chat, Berga and the Bots that approve automatically do this right away. You see what changed and can undo it for 30 days.")
                }
            }
            .listRowBackground(Theme.surface)
        }
    }
}

/// Settings -> Conversations -> "Changes you can undo": the last 30 days, each with its undo, after its chat line is long gone.
struct AloneChangesPage: View {
    private let undoOf: (_ id: String, _ kind: AloneKind) -> UndoModel
    private let onUndone: () -> Void
    @State private var model: AloneChangesModel

    init(token: String, teamId: String, onUndone: @escaping () -> Void) {
        self.init(model: AloneChangesModel(source: ActAloneAPI(token: token, teamId: teamId)), onUndone: onUndone) {
            UndoModel.shared(token: token, teamId: teamId, id: $0, kind: $1)
        }
    }

    init(model: AloneChangesModel, onUndone: @escaping () -> Void, undoOf: @escaping (_ id: String, _ kind: AloneKind) -> UndoModel) {
        self.undoOf = undoOf
        self.onUndone = onUndone
        _model = State(initialValue: model)
    }

    private var days: [(day: Date, rows: [AloneEntry])] {
        Dictionary(grouping: model.entries ?? []) { Calendar.autoupdatingCurrent.startOfDay(for: $0.at) }
            .sorted { $0.key > $1.key }.map { ($0.key, $0.value) }
    }

    var body: some View {
        List {
            if model.entries?.isEmpty == true {
                Text("No history yet").foregroundStyle(Theme.muted).listRowBackground(Theme.surface)
            }
            ForEach(days, id: \.day) { day, rows in
                Section {
                    ForEach(rows) { entry in
                        AloneChangeRow(entry: entry, undo: undo(entry), onUndone: onUndone)
                    }
                } header: {
                    if Calendar.autoupdatingCurrent.isDateInToday(day) { Text("Today") } else { Text(day, format: .dateTime.day().month(.wide).year()) }
                }
                .listRowBackground(Theme.surface)
            }
            Section {
                if model.loading {
                    ProgressView().frame(maxWidth: .infinity)
                } else if model.failed {
                    HStack {
                        Text("Could not load the history").foregroundStyle(Theme.muted)
                        Spacer()
                        Button("Retry") { Task { await model.load() } }
                    }
                } else if model.hasMore {
                    Button("Load more") { Task { await model.load() } }
                }
            } footer: {
                if model.entries != nil { Text("Changes you can undo are kept for \(AloneChangesModel.days) days.") }
            }
            .listRowBackground(Theme.surface)
        }
        .scrollContentBackground(.hidden)
        .background(Theme.canvas)
        .navigationTitle("Changes you can undo")
        .navigationBarTitleDisplayMode(.inline)
        .task { if model.entries == nil { await model.load() } }
    }

    private func undo(_ entry: AloneEntry) -> UndoModel? {
        guard let id = entry.undoId, let kind = entry.kind else { return nil }
        let undo = undoOf(id, kind)
        undo.offer()
        return undo
    }
}

private struct AloneChangeRow: View {
    @Environment(\.layoutDirection) private var direction
    let entry: AloneEntry
    let undo: UndoModel?
    var onUndone: () -> Void

    private var who: Text {
        if entry.botId == "berga" { return Text(verbatim: "Berga") }
        if let name = entry.botName { return Text(verbatim: name) }
        return entry.botId == nil ? Text("Task") : Text("Bot")
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                Group {
                    if entry.title.isEmpty, let kind = entry.kind { Text(kind.label) } else { Text(verbatim: entry.title) }
                }
                .foregroundStyle(Theme.heading)
                Spacer(minLength: 0)
                Text(ClockPreference.shared.label(entry.at)).font(.footnote).foregroundStyle(Theme.muted)
            }
            Group {
                if let kind = entry.kind, !entry.title.isEmpty { Text("\(who) · \(Text(kind.label))") } else { who }
            }
            .font(.footnote).foregroundStyle(Theme.muted)
            ForEach(Array(entry.changes.enumerated()), id: \.offset) { _, change in
                Text(AloneWords(direction).change(change)).font(.footnote).foregroundStyle(Theme.body)
            }
            if let undo {
                UndoActions(undo: undo, onUndone: onUndone)
            } else if entry.undoId == nil {
                Text("Undone").font(.footnote).foregroundStyle(Theme.muted)
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("alone-change")
    }
}
