import Foundation
import Observation

@MainActor @Observable
final class MexericaPeopleStore {
    enum Phase: Equatable { case loading, unavailable, ready, error(String) }

    enum WriteOutcome: Equatable {
        case saved
        case validationError(String)
        case conflict(latest: MexericaPerson?)
        case failed(String)
    }

    private(set) var phase: Phase = .loading
    private(set) var capabilities: MexericaPeopleCapabilities?
    private(set) var people: [MexericaPerson] = []
    private(set) var busy = false
    var query = ""
    var notice: String?

    private let api: MexericaPeopleAPI
    /// What was sent and got no answer, by the contact and the version it was written from. It may have landed.
    private var unanswered: [String: [MexericaPersonFields]] = [:]
    /// The history line sent for each contact that got no answer. It may have landed.
    private var unansweredLine: [String: MexericaPersonLogEntry] = [:]
    /// The history line being typed for each contact: going back to the list does not drop it.
    var typedLine: [String: String] = [:]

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
        do {
            let caps = try await api.capability()
            capabilities = caps
            people = try await api.snapshot().people
            phase = .ready
        } catch MexericaPeopleError.unavailable {
            capabilities = nil
            people = []
            phase = .unavailable
        } catch {
            phase = .error(String(localized: "Couldn't load your contacts. Try again."))
        }
    }

    static func validationMessage(for problem: MexericaPeopleLimits.Problem) -> String {
        switch problem {
        case .emptyName:
            return String(localized: "Add a name before saving.")
        case .nameTooLong(let count):
            return String(localized: "Name exceeds \(MexericaPeopleLimits.maxName) characters (\(count)/\(MexericaPeopleLimits.maxName)).")
        case .relationTooLong(let count):
            return String(localized: "Role or relationship exceeds \(MexericaPeopleLimits.maxRelation) characters (\(count)/\(MexericaPeopleLimits.maxRelation)).")
        case .contactTooLong(let count):
            return String(localized: "Contact exceeds \(MexericaPeopleLimits.maxContact) characters (\(count)/\(MexericaPeopleLimits.maxContact)).")
        case .notesTooLong(let count):
            return String(localized: "Notes exceed \(MexericaPeopleLimits.maxNotes) characters (\(count)/\(MexericaPeopleLimits.maxNotes)).")
        case .emptyHistory:
            return String(localized: "Write something before adding to history.")
        case .historyTooLong(let count):
            return String(localized: "History note exceeds \(MexericaPeopleLimits.maxLogText) characters (\(count)/\(MexericaPeopleLimits.maxLogText)).")
        }
    }

    /// Each save is a new request, since the server takes one for 24 hours. A text this phone sent from the same version,
    /// whose answer was lost, is not a change made elsewhere: the save goes on over it.
    func save(
        existing: MexericaPerson?,
        draftId: String,
        name: String,
        relation: String,
        contact: String,
        notes: String
    ) async -> WriteOutcome {
        if let problem = MexericaPeopleLimits.validatePerson(name: name, relation: relation, contact: contact, notes: notes) {
            return .validationError(Self.validationMessage(for: problem))
        }
        let cleanName = name.trimmingCharacters(in: .whitespacesAndNewlines)
        let cleanRelation = relation.trimmingCharacters(in: .whitespacesAndNewlines)
        let cleanContact = contact.trimmingCharacters(in: .whitespacesAndNewlines)
        busy = true
        defer { busy = false }
        let fields = MexericaPersonFields(
            name: cleanName,
            relation: cleanRelation,
            notes: notes,
            contact: capabilities?.extras == true ? cleanContact : nil,
            dates: existing?.dates ?? [],
            routines: existing?.routines ?? [],
            log: capabilities?.history == true ? (existing?.log ?? []) : nil
        )
        let id = existing?.id ?? draftId
        let start = "\(id) \(existing?.rev ?? 0)"
        var baseRev = existing?.rev
        do {
            while true {
                do {
                    if let baseRev {
                        try await api.edit(id: id, opId: MexericaPeopleAPI.newOpId(), baseRev: baseRev, fields: fields)
                    } else {
                        try await api.create(id: id, opId: MexericaPeopleAPI.newOpId(), fields: fields)
                    }
                    break
                } catch MexericaPeopleError.conflict {
                    people = try await api.snapshot().people
                    guard let latest = person(id: id) else { return .conflict(latest: nil) }
                    let held = MexericaPersonFields(
                        name: latest.name, relation: latest.relation, notes: latest.notes,
                        contact: capabilities?.extras == true ? (latest.contact ?? "") : nil,
                        dates: latest.dates, routines: latest.routines, log: capabilities?.history == true ? latest.log : nil)
                    if held == fields { break }
                    guard unanswered[start]?.contains(held) == true, latest.rev != baseRev else { return .conflict(latest: latest) }
                    baseRev = latest.rev
                }
            }
            unanswered[start] = nil
        } catch {
            unanswered[start, default: []].append(fields)
            return .failed(String(localized: "Couldn't save this contact. Try again."))
        }
        return await written()
    }

    /// Adds a line over the newest read of the contact: every other field goes back as the server has it, so a change made
    /// elsewhere stays and there is nothing to ask. After a lost answer, the text typed now takes the place of the one that
    /// was sent, unless that one is already on the page.
    func addHistoryEntry(to person: MexericaPerson, text: String) async -> WriteOutcome {
        if let problem = MexericaPeopleLimits.validateHistory(text) {
            return .validationError(Self.validationMessage(for: problem))
        }
        let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        var sent = unansweredLine[person.id]
        if let line = sent, let shown = person.log.first(where: { $0.id == line.id }), shown.text == text || line.text != text {
            unansweredLine[person.id] = nil
            if shown.text == text { return .saved }
            sent = nil
        }
        let entry = MexericaPersonLogEntry(
            id: sent?.id ?? UUID().uuidString.lowercased(), at: ISO8601DateFormatter().string(from: Date()), text: text, sessionId: nil)
        busy = true
        defer { busy = false }
        var base = person
        do {
            while true {
                // The newest line is the last one, as the server, the computer and the Bots keep it.
                let log = base.log.filter { $0.id != entry.id } + [entry]
                let fields = MexericaPersonFields(
                    name: base.name, relation: base.relation, notes: base.notes,
                    contact: capabilities?.extras == true ? (base.contact ?? "") : nil,
                    dates: base.dates, routines: base.routines, log: Array(log.suffix(MexericaPeopleLimits.maxLogEntries)))
                do {
                    try await api.edit(id: base.id, opId: MexericaPeopleAPI.newOpId(), baseRev: base.rev, fields: fields)
                    break
                } catch MexericaPeopleError.conflict {
                    people = try await api.snapshot().people
                    guard let latest = self.person(id: base.id), latest.rev != base.rev else {
                        return .conflict(latest: self.person(id: base.id))
                    }
                    if latest.log.contains(where: { $0.id == entry.id && $0.text == entry.text }) { break }
                    base = latest
                }
            }
            unansweredLine[person.id] = nil
        } catch {
            unansweredLine[person.id] = entry
            return .failed(String(localized: "Couldn't update the history. Try again."))
        }
        return await written()
    }

    /// The write succeeded: the list is read apart, so a read error never claims the write failed or causes a duplicate retry.
    private func written() async -> WriteOutcome {
        do {
            people = try await api.snapshot().people
            notice = nil
        } catch {
            notice = String(localized: "Saved, but couldn't refresh the list. Pull to refresh.")
        }
        return .saved
    }

    func delete(_ person: MexericaPerson, opId: String) async -> WriteOutcome {
        busy = true
        defer { busy = false }
        do {
            try await api.delete(id: person.id, opId: opId, baseRev: person.rev)
            people.removeAll { $0.id == person.id }
            notice = nil
            return .saved
        } catch MexericaPeopleError.conflict {
            await refreshSnapshotQuietly()
            return .conflict(latest: self.person(id: person.id))
        } catch {
            return .failed(String(localized: "Couldn't delete this contact. Try again."))
        }
    }

    private func refreshSnapshotQuietly() async {
        if let updated = try? await api.snapshot().people {
            people = updated
        }
    }
}
