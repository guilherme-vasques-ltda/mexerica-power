import SwiftUI

struct BergaMeetingAgendaOffer: Equatable, Sendable {
    let id: String
    let label: String
    let ready: Bool

    init?(_ raw: JSONValue) {
        guard let id = raw["id"]?.stringValue, !id.isEmpty,
              let label = raw["label"]?.stringValue, !label.isEmpty else { return nil }
        self.id = id
        self.label = label
        ready = raw["ready"]?.boolValue == true
    }
}

struct BergaMeetingAgendaDraft: Identifiable, Sendable {
    let id: String
    let title: String
    let estimate: String
    let body: String
    let revision: Int
    let conflict: String?

    init?(_ raw: JSONValue) {
        guard let id = raw["id"]?.stringValue, let title = raw["title"]?.stringValue,
              let estimate = raw["estimate"]?.stringValue, let body = raw["body"]?.stringValue,
              let revision = raw["revision"]?.numberValue.flatMap({ Int(exactly: $0) }), revision > 0 else { return nil }
        self.id = id
        self.title = title
        self.estimate = estimate
        self.body = body
        self.revision = revision
        conflict = raw["conflict"]?.stringValue
    }
}

struct BergaMeetingAgendaEditor: View {
    let model: BergaNoticesModel
    let initial: BergaMeetingAgendaDraft
    @State private var edited: String?
    @State private var discard = false

    var body: some View {
        let draft = model.agendaDraft ?? initial
        let dirty = (edited ?? draft.body) != draft.body
        NavigationStack {
            VStack(alignment: .leading, spacing: 12) {
                Text(verbatim: draft.estimate).foregroundStyle(Theme.body)
                if let conflict = draft.conflict {
                    Text(verbatim: conflict).foregroundStyle(Theme.attention)
                    ScrollView { Text(verbatim: draft.body).textSelection(.enabled) }.frame(maxHeight: 130)
                }
                if model.failure != nil { Text("Could not save").foregroundStyle(.red) }
                TextEditor(text: Binding(get: { edited ?? draft.body }, set: { edited = $0 }))
                    .accessibilityLabel(Text(verbatim: draft.title))
                    .disabled(model.saving)
            }
            .padding(16)
            .navigationTitle(Text(verbatim: draft.title))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close") { if dirty { discard = true } else { model.closeAgenda() } }
                        .disabled(model.saving)
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") { Task { await model.saveAgenda(draft, body: edited ?? draft.body) } }
                        .disabled(model.saving || !dirty || (edited ?? "").utf16.count > 5_000)
                }
            }
        }
        .interactiveDismissDisabled(dirty || model.saving)
        .confirmationDialog("Discard changes?", isPresented: $discard, titleVisibility: .visible) {
            Button("Discard", role: .destructive) { model.closeAgenda() }
            Button("Cancel", role: .cancel) {}
        }
    }
}
