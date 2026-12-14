import CryptoKit
import Foundation
import Testing
@testable import nuphos_ios

/// Typed Vault entries (MEP-561) on iPhone, checked against Desktop's own vectors
/// (apps/desktop/electron/mexerica/vault-entries/), read where they live, so the three apps
/// validate, seal and open the same bytes; and the client's rules against a stand-in server.
enum VaultEntriesTests {
    private static let folder = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        .appending(path: "../../desktop/electron/mexerica/vault-entries").standardized

    private static func json(_ name: String) throws -> [String: Any] {
        try JSONSerialization.jsonObject(with: Data(contentsOf: folder.appending(path: name))) as! [String: Any]
    }

    private static func hex(_ text: String) -> Data {
        Data(stride(from: 0, to: text.count, by: 2).map { UInt8(text.dropFirst($0).prefix(2), radix: 16)! })
    }

    @Test @MainActor static func run() async throws {
        try schemaVectors()
        try sealVectors()
        try await client()
        print("Vault entries passed")
    }

    private static func schemaVectors() throws {
        let file = try json("vectors.json")
        let today = file["today"] as! String
        let vectors = file["vectors"] as! [[String: Any]]
        #expect(vectors.count >= 60)
        for vector in vectors {
            let name = vector["name"] as! String
            let checked = EntrySchema.check(vector["input"], today: today)
            if vector["ok"] as! Bool {
                guard case .ok(let entry) = checked else {
                    Issue.record("\(name): \(checked)")
                    continue
                }
                let canonical = EntrySchema.canonicalJSON(entry)
                let expected = try JSONSerialization.data(withJSONObject: vector["entry"]!, options: [.sortedKeys])
                let got = try JSONSerialization.data(withJSONObject: EntrySchema.parse(Data(canonical.utf8))!, options: [.sortedKeys])
                #expect(expected == got, "\(name)")
                #expect(canonical.utf8.count == vector["canonicalBytes"] as! Int, "\(name)")
                #expect(EntrySchema.check(EntrySchema.parse(Data(canonical.utf8)), today: today) == checked, "\(name)")
            } else {
                let expected = (vector["errors"] as! [[String: String]]).map { EntrySchema.Failure(field: $0["field"]!, code: $0["code"]!) }
                #expect(checked == .refused(expected), "\(name)")
            }
        }
        let shown = EntrySchema.types.flatMap { type in (EntrySchema.fields[type] ?? []).filter(\.bot).map { "\(type).\($0.id)" } }
        #expect(shown == ["site.site", "site.login", "login.username"])
    }

    private static func sealVectors() throws {
        let v = try json("seal-vectors.json")
        let key = hex(v["entryKey"] as! String)
        let nonce = hex(v["nonce"] as! String)
        let bound = EntrySeal.Bound(userId: v["userId"] as! String, id: v["id"] as! String)
        for part in v["parts"] as! [[String: Any]] {
            let purpose = part["purpose"] as! String
            let revision = part["revision"] as! Int
            let plain = Data((part["plain"] as! String).utf8)
            #expect(try EntrySeal.sealPart(key, purpose: purpose, bound: bound, revision: revision, plain: plain, nonce: nonce) == part["sealed"] as! String)
            #expect(try EntrySeal.openPart(key, purpose: purpose, bound: bound, revision: revision, sealed: part["sealed"] as! String) == plain)
        }
        let first = (v["parts"] as! [[String: Any]])[0]["sealed"] as! String
        #expect(throws: (any Error).self) {
            try EntrySeal.openPart(key, purpose: "summary", bound: EntrySeal.Bound(userId: bound.userId, id: bound.id.uppercased()), revision: 1, sealed: first)
        }
        let f = v["file"] as! [String: Any]
        let fileKey = hex(f["fileKey"] as! String)
        let sealed = Data(base64Encoded: f["sealed"] as! String)!
        #expect(try EntrySeal.sealFile(fileKey, userId: bound.userId, object: f["object"] as! String, plain: Data((f["plain"] as! String).utf8), nonce: nonce) == sealed)
        #expect(try EntrySeal.openFile(fileKey, userId: bound.userId, object: f["object"] as! String, sealed: sealed) == Data((f["plain"] as! String).utf8))
        let w = v["wrap"] as! [String: Any]
        let privateKey = try Curve25519.KeyAgreement.PrivateKey(rawRepresentation: hex(w["recipientPrivateKey"] as! String))
        #expect(try EntrySeal.unwrapKey(w["wrapped"] as! String, bound: bound, with: privateKey) == key)
        let back = try EntrySeal.wrapKey(key, bound: bound, to: privateKey.publicKey.rawRepresentation)
        #expect(try EntrySeal.unwrapKey(back, bound: bound, with: privateKey) == key)
    }

    /// The server's /mexerica-vault routes, in memory.
    private final class Server: EntryTransport {
        var entries: [String: EntryAPI.Stored] = [:]
        var files: [String: Data] = [:]
        var lastFiles: [String] = []
        func capabilities() async -> EntryAPI.Capabilities? { .init(version: 2, documents: true) }
        func list() async throws -> [EntryAPI.Listed] {
            entries.values.sorted { $0.id < $1.id }.map { .init(id: $0.id, revision: $0.revision, summary: $0.summary, keys: $0.keys, rekey: $0.rekey, updatedAt: "now") }
        }
        func get(_ id: String) async throws -> EntryAPI.Stored {
            guard let found = entries[id] else { throw NuphosAPI.Failure.http(404, message: nil, serverCode: nil) }
            return found
        }
        func put(_ id: String, summary: String, body: String, keys: [VaultAPI.Key], revision: Int?, files: [String]) async throws -> EntryAPI.Listed {
            guard entries[id]?.revision == revision else { throw NuphosAPI.Failure.http(409, message: nil, serverCode: nil) }
            lastFiles = files
            let stored = EntryAPI.Stored(id: id, revision: (revision ?? 0) + 1, summary: summary, body: body, keys: keys, rekey: false, updatedAt: "now")
            entries[id] = stored
            return .init(id: id, revision: stored.revision, summary: summary, keys: keys, rekey: false, updatedAt: "now")
        }
        func remove(_ id: String, revision: Int) async throws { entries[id] = nil }
        func putFile(_ id: String, sealed: Data) async throws { files[id] = sealed }
        func getFile(_ id: String) async throws -> Data { files[id]! }
    }

    @MainActor private static func client() async throws {
        let server = Server()
        let phone = Curve25519.KeyAgreement.PrivateKey()
        let laptop = Curve25519.KeyAgreement.PrivateKey()
        let devices = [
            VaultAPI.Device(id: "phone", name: "p", publicKey: phone.publicKey.rawRepresentation.base64EncodedString(), state: .enrolled, computer: false),
            VaultAPI.Device(id: "laptop", name: "l", publicKey: laptop.publicKey.rawRepresentation.base64EncodedString(), state: .enrolled, computer: false),
        ]
        // Each phone has confirmed the other (MEP-658): the person compared their codes.
        let trust = VaultTrust(userId: "u1", defaults: UserDefaults(suiteName: "vault-entries-\(UUID().uuidString)")!)
        devices.forEach { trust.trust(VaultTrust.print(of: $0.publicKey), deviceId: $0.id) }
        func make(_ me: String, _ key: Curve25519.KeyAgreement.PrivateKey, _ id: String = "123e4567-e89b-42d3-a456-426614174000") -> EntryClient {
            let meta = VaultDeviceKey.Meta(deviceId: me, publicKey: key.publicKey.rawRepresentation)
            var c = EntryClient(api: server, userId: "u1", deviceId: me, privateKey: { key }, devices: { devices },
                                confirmed: { listed, ref in try await MainActor.run { try trust.confirmed(listed, me: meta, ref: ref) } })
            c.today = { "2026-12-13" }
            c.newId = { id }
            return c
        }
        let bank = EntrySchema.Entry(type: "site", title: "Banco X", alias: "Banco X",
                                     fields: ["site": "https://banco.example/login", "login": "maria", "password": "pw-fictional"])
        let saved = try await make("phone", phone).save(bank, deviceIds: ["laptop"])
        #expect(saved.revision == 1)
        let stored = "\(server.entries)"
        for plain in ["Banco X", "banco.example", "maria", "pw-fictional"] { #expect(!stored.contains(plain)) }
        let opened = try await make("laptop", laptop).read(saved.id.uppercased())
        #expect(opened.entry.fields["site"] == "https://banco.example")
        #expect(try await make("phone", phone).list().map(\.title) == ["Banco X"])
        // A server answering with another entry is refused.
        let other = try await make("phone", phone, "bbbbbbbb-e89b-42d3-a456-426614174000").save(bank)
        server.entries[saved.id] = server.entries[other.id]
        await #expect(throws: EntryClient.Unavailable.self) { try await make("phone", phone).read(saved.id) }
        // An invalid entry never reaches the server.
        var bad = bank
        bad.fields["site"] = "http://x.com"
        await #expect(throws: EntryClient.Refused.self) { try await make("phone", phone, "cccccccc-e89b-42d3-a456-426614174000").save(bad) }
        #expect(server.entries["cccccccc-e89b-42d3-a456-426614174000"] == nil)
        // Rotation seals again under a new key.
        let shared = try await make("phone", phone, "dddddddd-e89b-42d3-a456-426614174000").save(bank, deviceIds: ["laptop"])
        server.entries[shared.id]!.rekey = true
        #expect(try await make("phone", phone).rotateLeft() == 1)
        #expect(server.entries[shared.id]!.revision == 2)
        // Sealing again never adds a device the server put in the entry (MEP-658).
        let planted = try await make("phone", phone, "ffffffff-e89b-42d3-a456-426614174000").save(bank, deviceIds: ["laptop"])
        let before = server.entries[planted.id]!
        server.entries[planted.id] = EntryAPI.Stored(id: before.id, revision: before.revision, summary: before.summary, body: before.body,
                                                     keys: before.keys + [VaultAPI.Key(deviceId: "extra", wrapped: "x")], rekey: true,
                                                     updatedAt: before.updatedAt)
        let withExtra = devices + [VaultAPI.Device(id: "extra", name: "e", publicKey: Curve25519.KeyAgreement.PrivateKey().publicKey.rawRepresentation.base64EncodedString(),
                                                   state: .enrolled, computer: false)]
        let phoneMeta = VaultDeviceKey.Meta(deviceId: "phone", publicKey: phone.publicKey.rawRepresentation)
        var sneaky = EntryClient(api: server, userId: "u1", deviceId: "phone", privateKey: { phone }, devices: { withExtra },
                                 confirmed: { listed, ref in try await MainActor.run { try trust.confirmed(listed, me: phoneMeta, ref: ref) } })
        sneaky.today = { "2026-12-13" }
        #expect(try await sneaky.rotateLeft() == 1)
        #expect(server.entries[planted.id]!.keys.map(\.deviceId) == ["phone", "laptop"])
        #expect(trust.takeWaiting("extra") == ["entry:\(planted.id)"])
        // A document's file goes up sealed and comes back whole, with the extension of its kind.
        let png = Data([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) + Data("fictional scan".utf8)
        let c = make("phone", phone, "eeeeeeee-e89b-42d3-a456-426614174000")
        let ref = try #require(try await c.attach(name: "rg", bytes: png))
        let doc = try await c.save(EntrySchema.Entry(type: "document", title: "RG", fields: ["category": "RG"], file: ref))
        #expect(server.lastFiles == [ref.object])
        let back = try await c.fileOf(doc.id)
        #expect(back.bytes == png && back.name == "rg.png")
        #expect(try await c.attach(name: "x.exe", bytes: Data("MZ".utf8)) == nil)
        #expect(EntryFiles.withExtension("setup.exe", mime: "application/pdf") == "setup.pdf")
    }
}
