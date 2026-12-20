import Foundation
import Observation

@MainActor @Observable
final class MexericaNotesStore {
    enum Phase: Equatable { case loading, unavailable, ready, error(String) }

    private(set) var phase: Phase = .loading
    private(set) var capabilities: MexericaNotesCapabilities?
    private(set) var notes: [MexericaNoteSummary] = []
    private(set) var searchResults: [MexericaNoteSummary]?
    private(set) var busy = false
    var query = ""
    var selectedCategory: String?
    var showArchived = false
    var notice: String?

    private let api: MexericaNotesAPI

    init(token: String, teamId: String, userId: String) {
        self.api = MexericaNotesAPI(token: token, teamId: teamId, userId: userId)
    }

    var categories: [String] {
        Array(Set(notes.map(\.category).filter { !$0.isEmpty })).sorted()
    }

    var visibleNotes: [MexericaNoteSummary] {
        let base = searchResults ?? notes
        let filtered = base.filter { note in
            if !showArchived && note.archived { return false }
            if let cat = selectedCategory, note.category != cat { return false }
            return true
        }
        return filtered.sorted { a, b in
            if a.pinned != b.pinned { return a.pinned }
            return a.updatedAt > b.updatedAt
        }
    }

    func load() async {
        phase = .loading
        notice = nil
        guard let caps = await api.capability() else {
            capabilities = nil
            notes = []
            phase = .unavailable
            return
        }
        capabilities = caps
        do {
            notes = try await api.list()
            phase = .ready
        } catch MexericaNotesError.unavailable {
            phase = .unavailable
        } catch {
            phase = .error(String(localized: "Couldn't load your notes. Try again."))
        }
    }

    func runSearch() async {
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            searchResults = nil
            return
        }
        do {
            searchResults = try await api.search(query: trimmed)
        } catch {
            // Fall back to local filtering on transient search errors.
            searchResults = notes.filter {
                $0.title.localizedCaseInsensitiveContains(trimmed)
                    || $0.preview.localizedCaseInsensitiveContains(trimmed)
                    || $0.category.localizedCaseInsensitiveContains(trimmed)
            }
        }
    }

    func read(id: String) async throws -> MexericaNote {
        try await api.read(id: id)
    }

    func save(existing: MexericaNote?, title: String, body: String, category: String, pinned: Bool, archived: Bool) async -> Bool {
        let cleanTitle = title.trimmingCharacters(in: .whitespacesAndNewlines)
        let cleanBody = body
        guard !cleanTitle.isEmpty || !cleanBody.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            notice = String(localized: "Add a title or text before saving.")
            return false
        }
        busy = true
        defer { busy = false }
        let extras = capabilities?.extras == true
        let fields = MexericaNoteFields(
            title: String(cleanTitle.prefix(200)),
            body: cleanBody,
            category: String(category.trimmingCharacters(in: .whitespacesAndNewlines).prefix(40)),
            color: extras ? (existing?.color ?? "") : nil,
            pinned: extras ? pinned : nil,
            archived: extras ? archived : nil
        )
        do {
            if let existing {
                try await api.edit(id: existing.id, baseRev: existing.rev, fields: fields)
            } else {
                try await api.create(id: UUID().uuidString.lowercased(), fields: fields)
            }
            notes = try await api.list()
            if !query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                await runSearch()
            }
            return true
        } catch MexericaNotesError.conflict {
            notice = String(localized: "This note changed on another device. Reloading the latest version.")
            await load()
            return false
        } catch {
            notice = String(localized: "Couldn't save this note. Try again.")
            return false
        }
    }

    func delete(_ note: MexericaNote) async -> Bool {
        busy = true
        defer { busy = false }
        do {
            try await api.delete(id: note.id, baseRev: note.rev)
            notes.removeAll { $0.id == note.id }
            searchResults?.removeAll { $0.id == note.id }
            return true
        } catch MexericaNotesError.conflict {
            notice = String(localized: "This note changed on another device. Reloading the latest version.")
            await load()
            return false
        } catch {
            notice = String(localized: "Couldn't delete this note. Try again.")
            return false
        }
    }
}
