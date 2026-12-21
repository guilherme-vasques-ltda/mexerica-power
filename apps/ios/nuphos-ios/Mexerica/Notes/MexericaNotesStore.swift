import Foundation
import Observation

@MainActor @Observable
final class MexericaNotesStore {
    enum Phase: Equatable { case loading, unavailable, ready, error(String) }

    enum WriteOutcome: Equatable {
        case saved
        case validationError(String)
        case conflict(latest: MexericaNote?)
        case gone
        case failed(String)
    }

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

    func load(preserveNotice: Bool = false) async {
        phase = .loading
        if !preserveNotice { notice = nil }
        do {
            let caps = try await api.capability()
            capabilities = caps
            notes = try await api.list()
            phase = .ready
            if !query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                await runSearch()
            }
        } catch MexericaNotesError.unavailable {
            capabilities = nil
            notes = []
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

    static func validationMessage(for problem: MexericaNotesLimits.Problem) -> String {
        switch problem {
        case .empty:
            return String(localized: "Add a title or text before saving.")
        case .titleTooLong(let count):
            return String(localized: "Title exceeds \(MexericaNotesLimits.maxTitle) characters (\(count)/\(MexericaNotesLimits.maxTitle)).")
        case .categoryTooLong(let count):
            return String(localized: "Category exceeds \(MexericaNotesLimits.maxCategory) characters (\(count)/\(MexericaNotesLimits.maxCategory)).")
        case .bodyTooLong(let count):
            return String(localized: "Note text exceeds \(MexericaNotesLimits.maxBody) characters (\(count)/\(MexericaNotesLimits.maxBody)).")
        }
    }

    func save(
        existing: MexericaNote?,
        draftId: String,
        draftOpId: String,
        title: String,
        body: String,
        category: String,
        pinned: Bool,
        archived: Bool
    ) async -> WriteOutcome {
        if let problem = MexericaNotesLimits.validate(title: title, body: body, category: category) {
            return .validationError(Self.validationMessage(for: problem))
        }
        let cleanTitle = title.trimmingCharacters(in: .whitespacesAndNewlines)
        let cleanCategory = category.trimmingCharacters(in: .whitespacesAndNewlines)
        busy = true
        defer { busy = false }
        let extras = capabilities?.extras == true
        let fields = MexericaNoteFields(
            title: cleanTitle,
            body: body,
            category: cleanCategory,
            color: extras ? (existing?.color ?? "") : nil,
            pinned: extras ? pinned : nil,
            archived: extras ? archived : nil
        )
        do {
            if let existing {
                try await api.edit(id: existing.id, opId: draftOpId, baseRev: existing.rev, fields: fields)
            } else {
                try await api.create(id: draftId, opId: draftOpId, fields: fields)
            }
        } catch MexericaNotesError.conflict {
            let latest: MexericaNote
            do {
                latest = try await api.read(id: existing?.id ?? draftId)
            } catch MexericaNotesError.gone {
                return .gone
            } catch {
                return .failed(String(localized: "Couldn't save your note. Try again."))
            }
            await refreshListQuietly()
            return .conflict(latest: latest)
        } catch MexericaNotesError.gone {
            if let existing {
                notes.removeAll { $0.id == existing.id }
                searchResults?.removeAll { $0.id == existing.id }
            }
            return .gone
        } catch {
            return .failed(String(localized: "Couldn't save your note. Try again."))
        }

        // Write succeeded: refresh separately so a read error never claims write failed or causes duplicate retry.
        do {
            notes = try await api.list()
            if !query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                await runSearch()
            }
            notice = nil
        } catch {
            notice = String(localized: "Saved, but couldn't refresh the list. Pull to refresh.")
        }
        return .saved
    }

    func delete(_ note: MexericaNote, opId: String) async -> WriteOutcome {
        busy = true
        defer { busy = false }
        do {
            try await api.delete(id: note.id, opId: opId, baseRev: note.rev)
            notes.removeAll { $0.id == note.id }
            searchResults?.removeAll { $0.id == note.id }
            notice = nil
            return .saved
        } catch MexericaNotesError.conflict {
            let latest = try? await api.read(id: note.id)
            await refreshListQuietly()
            return .conflict(latest: latest)
        } catch MexericaNotesError.gone {
            notes.removeAll { $0.id == note.id }
            searchResults?.removeAll { $0.id == note.id }
            return .saved
        } catch {
            return .failed(String(localized: "Couldn't delete this note. Try again."))
        }
    }

    private func refreshListQuietly() async {
        if let updated = try? await api.list() {
            notes = updated
            if !query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                await runSearch()
            }
        }
    }
}
