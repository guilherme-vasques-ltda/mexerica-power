import Foundation

/// The signed-in person's typed Vault routes (`apps/backend/src/mexerica/vault-entries/routes.ts`):
/// ciphertext only. A protocol so the client's rules are tested without a server.
protocol EntryTransport {
    func capabilities() async -> EntryAPI.Capabilities?
    func list() async throws -> [EntryAPI.Listed]
    func get(_ id: String) async throws -> EntryAPI.Stored
    func put(_ id: String, summary: String, body: String, keys: [VaultAPI.Key], revision: Int?, files: [String]) async throws -> EntryAPI.Listed
    func remove(_ id: String, revision: Int) async throws
    func putFile(_ id: String, sealed: Data) async throws
    func getFile(_ id: String) async throws -> Data
}

struct EntryAPI: EntryTransport {
    struct Capabilities: Decodable, Equatable {
        var version: Int?
        var documents: Bool?
    }

    struct Listed: Decodable, Equatable {
        let id: String
        let revision: Int
        let summary: String
        let keys: [VaultAPI.Key]
        var rekey: Bool? = false
        let updatedAt: String
    }

    struct Stored: Decodable, Equatable {
        let id: String
        let revision: Int
        let summary: String
        let body: String
        let keys: [VaultAPI.Key]
        var rekey: Bool? = false
        let updatedAt: String
    }

    let token: String

    /// No cache on disk: even ciphertext of the vault stays out of Library/Caches.
    private static let session = URLSession(configuration: .ephemeral)

    func capabilities() async -> Capabilities? {
        struct Reply: Decodable { let vaultEntries: Capabilities? }
        let reply: Reply? = try? await ConnectorsAPI.send("GET", "mexerica-vault/capabilities", token: token, body: ConnectorsAPI.Empty?.none)
        return reply?.vaultEntries
    }

    func list() async throws -> [Listed] {
        struct Reply: Decodable { let entries: [Listed] }
        let reply: Reply = try await ConnectorsAPI.send("GET", "mexerica-vault/entries", token: token, body: ConnectorsAPI.Empty?.none)
        return reply.entries
    }

    func get(_ id: String) async throws -> Stored {
        struct Reply: Decodable { let entry: Stored }
        let reply: Reply = try await ConnectorsAPI.send("GET", "mexerica-vault/entries/\(id)", token: token, body: ConnectorsAPI.Empty?.none)
        return reply.entry
    }

    func put(_ id: String, summary: String, body: String, keys: [VaultAPI.Key], revision: Int?, files: [String]) async throws -> Listed {
        struct Body: Encodable {
            let summary: String
            let body: String
            let keys: [VaultAPI.Key]
            let revision: Int?
            let files: [String]

            func encode(to encoder: Encoder) throws {
                var c = encoder.container(keyedBy: CodingKeys.self)
                try c.encode(summary, forKey: .summary)
                try c.encode(body, forKey: .body)
                try c.encode(keys, forKey: .keys)
                try c.encode(revision, forKey: .revision) // null for a new entry, never left out
                try c.encode(files, forKey: .files)
            }

            enum CodingKeys: String, CodingKey { case summary, body, keys, revision, files }
        }
        struct Reply: Decodable { let entry: Listed }
        let reply: Reply = try await ConnectorsAPI.send(
            "PUT", "mexerica-vault/entries/\(id)", token: token,
            body: Body(summary: summary, body: body, keys: keys, revision: revision, files: files)
        )
        return reply.entry
    }

    func remove(_ id: String, revision: Int) async throws {
        _ = try await raw("DELETE", "mexerica-vault/entries/\(id)", query: [URLQueryItem(name: "revision", value: String(revision))], body: nil)
    }

    func putFile(_ id: String, sealed: Data) async throws {
        _ = try await raw("PUT", "mexerica-vault/files/\(id)", body: sealed)
    }

    func getFile(_ id: String) async throws -> Data { try await raw("GET", "mexerica-vault/files/\(id)", body: nil) }

    /// Bytes in and out, and a query, which ConnectorsAPI (JSON only) does not carry.
    private func raw(_ method: String, _ path: String, query: [URLQueryItem] = [], body: Data?) async throws -> Data {
        var components = URLComponents(url: NuphosAPI.baseURL(for: token).appending(path: path), resolvingAgainstBaseURL: false)
        if !query.isEmpty { components?.queryItems = query }
        guard let url = components?.url else { throw NuphosAPI.Failure.invalidResponse }
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue(AgentChatAPI.clientVersion, forHTTPHeaderField: "x-atlas-client")
        request.setValue(NuphosAPI.requestLanguageTag, forHTTPHeaderField: "Accept-Language")
        request.cachePolicy = .reloadIgnoringLocalCacheData
        if let body {
            request.setValue("application/octet-stream", forHTTPHeaderField: "Content-Type")
            request.httpBody = body
        }
        let (data, response) = try await Self.session.data(for: request)
        guard let http = response as? HTTPURLResponse else { throw NuphosAPI.Failure.invalidResponse }
        if http.statusCode == 401 { throw NuphosAPI.Failure.unauthorized }
        guard (200..<300).contains(http.statusCode) else { throw NuphosAPI.Failure.http(http.statusCode, message: nil, serverCode: nil) }
        return data
    }
}
