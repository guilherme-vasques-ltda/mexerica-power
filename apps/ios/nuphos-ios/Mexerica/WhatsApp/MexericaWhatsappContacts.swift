import Foundation
import Observation

extension MexericaWhatsapp {
    /// Someone who wrote to the bot's number; only a marked one may wake the bot. Never the full number.
    struct Contact: Equatable, Sendable, Identifiable {
        var id: String
        var name: String?
        var maskedNumber: String?
        var marked: Bool
    }

    struct ContactPage: Equatable, Sendable {
        var contacts: [Contact]
        var next: String?
    }

    static func contact(_ body: JSONValue?) -> Contact? {
        guard let body, let id = body["id"]?.stringValue, !id.isEmpty else { return nil }
        let name = body["name"]?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines)
        return Contact(id: id, name: name?.isEmpty == false ? name : nil, maskedNumber: body["maskedNumber"]?.stringValue,
                       marked: body["marked"]?.boolValue == true)
    }

    static func contactPage(_ body: JSONValue?) -> ContactPage? {
        guard let rows = body?["contacts"]?.arrayValue else { return nil }
        return ContactPage(contacts: rows.compactMap(contact), next: body?["next"]?.stringValue)
    }
}

/// The contact calls; `MexericaWhatsappAPI` is the real one, the tests use a fake.
protocol MexericaWhatsappContactsServer {
    /// Nil on a server without the contact routes (404): the list stays hidden.
    func contacts(cursor: String?) async throws -> MexericaWhatsapp.ContactPage?
    func markContact(_ id: String, marked: Bool) async throws -> MexericaWhatsapp.Contact
}

/// The bot's contacts, a page at a time, and the mark that lets each one wake the bot (MEP-174).
/// No messages and no deleting here.
@Observable
final class MexericaWhatsappContacts {
    /// Nil hides the list: a server without the contact routes, or not read yet. A failed read shows it empty, with the error.
    private(set) var list: [MexericaWhatsapp.Contact]?
    private(set) var next: String?
    private(set) var loading = false
    private(set) var failed = false
    private(set) var marking: Set<String> = []
    @ObservationIgnored private let server: MexericaWhatsappContactsServer

    init(server: MexericaWhatsappContactsServer) { self.server = server }

    func load() async { await page(nil) }

    func more() async {
        guard let next, !loading else { return }
        await page(next)
    }

    func mark(_ id: String, _ marked: Bool) async {
        guard !marking.contains(id) else { return }
        marking.insert(id)
        defer { marking.remove(id) }
        do {
            let saved = try await server.markContact(id, marked: marked)
            list = list?.map { $0.id == saved.id ? saved : $0 }
            failed = false
        } catch is CancellationError {
        } catch { failed = true }
    }

    private func page(_ cursor: String?) async {
        loading = true
        defer { loading = false }
        do {
            guard let page = try await server.contacts(cursor: cursor) else { list = nil; next = nil; return }
            let seen = Set((cursor == nil ? [] : list ?? []).map(\.id))
            list = (cursor == nil ? [] : list ?? []) + page.contacts.filter { !seen.contains($0.id) }
            next = page.next
            failed = false
        } catch is CancellationError {
        } catch {
            failed = true
            if list == nil { list = [] }
        }
    }
}
