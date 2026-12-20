import Foundation
import Observation

@MainActor @Observable
final class MexericaPeopleStore {
    enum Phase: Equatable { case loading, unavailable, ready, error(String) }

    private(set) var phase: Phase = .loading
    private(set) var capabilities: MexericaPeopleCapabilities?
    private(set) var people: [MexericaPerson] = []
    private(set) var busy = false
    var query = ""
    var notice: String?

    private let api: MexericaPeopleAPI

    init(token: String, teamId: String, userId: String) {
        self.api = MexericaPeopleAPI(token: token, teamId: teamId, userId: userId)
    }

    var filteredPeople: [MexericaPerson] {
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        let sorted = people.sorted { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }
        guard !trimmed.isEmpty else { return sorted }
        return sorted.filter {
            $0.name.localizedCaseInsensitiveContains(trimmed)
                || $0.relation.localizedCaseInsensitiveContains(trimmed)
                || ($0.contact?.localizedCaseInsensitiveContains(trimmed) == true)
                || $0.notes.localizedCaseInsensitiveContains(trimmed)
        }
    }

    func person(id: String) -> MexericaPerson? {
        people.first { $0.id == id }
    }

    func load() async {
        phase = .loading
        notice = nil
        guard let caps = await api.capability() else {
            capabilities = nil
            people = []
            phase = .unavailable
            return
        }
        capabilities = caps
        do {
            let snap = try await api.snapshot()
            people = snap.people
            phase = .ready
        } catch MexericaPeopleError.unavailable {
            phase = .unavailable
        } catch {
            phase = .error(String(localized: "Couldn't load your contacts. Try again."))
        }
    }

    func save(existing: MexericaPerson?, name: String, relation: String, contact: String, notes: String) async -> Bool {
        let cleanName = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleanName.isEmpty else {
            notice = String(localized: "Add a name before saving.")
            return false
        }
        busy = true
        defer { busy = false }
        let cleanContact = contact.trimmingCharacters(in: .whitespacesAndNewlines)
        let fields = MexericaPersonFields(
            name: String(cleanName.prefix(120)),
            relation: String(relation.trimmingCharacters(in: .whitespacesAndNewlines).prefix(60)),
            notes: String(notes.prefix(4000)),
            contact: capabilities?.extras == true ? String(cleanContact.prefix(200)) : nil,
            dates: existing?.dates ?? [],
            routines: existing?.routines ?? [],
            log: capabilities?.history == true ? (existing?.log ?? []) : nil
        )
        do {
            if let existing {
                try await api.edit(id: existing.id, baseRev: existing.rev, fields: fields)
            } else {
                try await api.create(id: UUID().uuidString.lowercased(), fields: fields)
            }
            people = try await api.snapshot().people
            return true
        } catch MexericaPeopleError.conflict {
            notice = String(localized: "This contact changed on another device. Reloading the latest version.")
            await load()
            return false
        } catch {
            notice = String(localized: "Couldn't save this contact. Try again.")
            return false
        }
    }

    func addHistoryEntry(to person: MexericaPerson, text: String) async -> Bool {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, capabilities?.history == true else { return false }
        busy = true
        defer { busy = false }
        let entry = MexericaPersonLogEntry(
            id: UUID().uuidString.lowercased(),
            at: ISO8601DateFormatter().string(from: Date()),
            text: String(trimmed.prefix(400)),
            sessionId: nil
        )
        let updatedLog = Array(([entry] + person.log).prefix(30))
        let fields = MexericaPersonFields(
            name: person.name,
            relation: person.relation,
            notes: person.notes,
            contact: capabilities?.extras == true ? person.contact : nil,
            dates: person.dates,
            routines: person.routines,
            log: updatedLog
        )
        do {
            try await api.edit(id: person.id, baseRev: person.rev, fields: fields)
            people = try await api.snapshot().people
            return true
        } catch MexericaPeopleError.conflict {
            notice = String(localized: "This contact changed on another device. Reloading the latest version.")
            await load()
            return false
        } catch {
            notice = String(localized: "Couldn't update the history. Try again.")
            return false
        }
    }

    func delete(_ person: MexericaPerson) async -> Bool {
        busy = true
        defer { busy = false }
        do {
            try await api.delete(id: person.id, baseRev: person.rev)
            people.removeAll { $0.id == person.id }
            return true
        } catch MexericaPeopleError.conflict {
            notice = String(localized: "This contact changed on another device. Reloading the latest version.")
            await load()
            return false
        } catch {
            notice = String(localized: "Couldn't delete this contact. Try again.")
            return false
        }
    }
}
