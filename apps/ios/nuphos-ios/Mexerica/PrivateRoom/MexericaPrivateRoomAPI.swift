// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import Foundation

/// The private-room pilot routes (MEP-396, fase 1) and the vault device routes
/// they lean on. The server stores only wrapped keys and sealed packets; it
/// never sees plain text. Every call fails soft when the route is absent, so
/// an older server simply never offers the pilot.
enum MexericaPrivateRoomAPI {
    struct VaultDevice: Decodable, Equatable, Sendable {
        let id: String
        let name: String
        let publicKey: String
        let state: String
        /// Present when the device view carries it: the computer this device is
        /// linked to, as `{userId, deviceId}` — the true link to a bot's host.
        let computerDeviceId: String?
        let computerUserId: String?
        let desktop: Bool?

        enum CodingKeys: String, CodingKey { case id, name, publicKey, state, computerLink, desktop }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            id = try c.decode(String.self, forKey: .id)
            name = try c.decodeIfPresent(String.self, forKey: .name) ?? ""
            publicKey = try c.decode(String.self, forKey: .publicKey)
            state = try c.decodeIfPresent(String.self, forKey: .state) ?? "pending"
            desktop = try? c.decodeIfPresent(Bool.self, forKey: .desktop)
            let link = (try? c.decodeIfPresent(ComputerLink.self, forKey: .computerLink)) ?? nil
            computerDeviceId = link?.deviceId
            computerUserId = link?.userId
        }
        private struct ComputerLink: Decodable { let userId: String?; let deviceId: String? }
    }

    /// Canonical v2: `{privateRooms: true}` when on, `{}` when off.
    struct Capabilities: Decodable, Equatable, Sendable {
        let enabled: Bool
        init(_ json: JSONValue) {
            enabled = json["privateRooms"]?.boolValue == true
        }
        private enum CodingKeys: String, CodingKey { case privateRooms }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            enabled = (try? c.decodeIfPresent(Bool.self, forKey: .privateRooms)) == true
        }
        init(enabled: Bool) { self.enabled = enabled }
    }

    /// The `POST /mexerica-private/rooms` 201 body (canonical v2).
    struct CreatedRoom: Decodable, Equatable, Sendable {
        let roomId: String
        let ownerId: String?
        let teamId: String?
        let botSessionId: String?
        /// The bot host's runtime device id, for dispatch on the server side.
        let hostDeviceId: String?
        let hostVaultDeviceId: String?
        let keys: [KeyWrap]?
        let createdAt: String?
    }

    struct KeyWrap: Decodable, Equatable, Sendable {
        let deviceId: String
        let wrapped: String
    }

    /// One stored packet (canonical v2): `kind` is `"user"` or `"host"`.
    struct Packet: Decodable, Equatable, Sendable, Identifiable {
        let seq: Int
        let senderDeviceId: String?
        let packet: String
        let kind: String?
        let createdAt: String?
        var id: Int { seq }
    }

    private static func decode<T: Decodable>(_ type: T.Type, _ data: Data) throws -> T {
        let decoder = JSONDecoder()
        let plain = ISO8601DateFormatter()
        plain.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        decoder.dateDecodingStrategy = .custom { dc in
            let raw = try dc.singleValueContainer().decode(String.self)
            if let d = plain.date(from: raw) { return d }
            let bare = ISO8601DateFormatter()
            if let d = bare.date(from: raw) { return d }
            throw DecodingError.dataCorrupted(.init(codingPath: dc.codingPath, debugDescription: "bad date"))
        }
        return try decoder.decode(type, from: data)
    }

    // MARK: - Capabilities

    /// `GET /mexerica-private/capabilities`; false on any failure (older server).
    static func capabilities(token: String) async -> Bool {
        guard let data = try? await AgentChatAPI.send("GET", "mexerica-private/capabilities", token: token, body: JSONValue?.none, timeout: 10) else { return false }
        if let caps = try? decode(Capabilities.self, data), caps.enabled { return true }
        if let json = try? JSONDecoder().decode(JSONValue.self, from: data) { return Capabilities(json).enabled }
        return false
    }

    // MARK: - Vault devices

    /// `GET /vault/devices`.
    static func vaultDevices(token: String) async throws -> [VaultDevice] {
        struct Envelope: Decodable { let devices: [VaultDevice] }
        let data = try await AgentChatAPI.send("GET", "vault/devices", token: token, body: JSONValue?.none, timeout: 20)
        return try decode(Envelope.self, data).devices
    }

    /// `POST /vault/devices` — registers this iPhone; approval stays on Desktop.
    static func registerDevice(token: String, name: String, publicKeyBase64: String) async throws -> VaultDevice {
        struct Body: Encodable { let name: String; let publicKey: String }
        struct Envelope: Decodable { let device: VaultDevice }
        let data = try await AgentChatAPI.send("POST", "vault/devices", token: token, body: Body(name: name, publicKey: publicKeyBase64), timeout: 20)
        return try decode(Envelope.self, data).device
    }

    // MARK: - Rooms

    /// `POST /mexerica-private/rooms` (canonical v2) — the client minted
    /// `roomId`; that same id is the vault AAD binding key and packets.
    /// `hostVaultDeviceId` is the bot computer's vault device, wrapped too.
    static func createRoom(token: String, roomId: String, botSessionId: String, hostVaultDeviceId: String, keys: [KeyWrap]) async throws -> CreatedRoom {
        struct Body: Encodable {
            let roomId: String
            let botSessionId: String
            let hostVaultDeviceId: String
            let keys: [Entry]
            struct Entry: Encodable { let deviceId: String; let wrapped: String }
        }
        let body = Body(roomId: roomId, botSessionId: botSessionId, hostVaultDeviceId: hostVaultDeviceId, keys: keys.map { .init(deviceId: $0.deviceId, wrapped: $0.wrapped) })
        let data = try await AgentChatAPI.send("POST", "mexerica-private/rooms", token: token, body: body, timeout: 20)
        return try decode(CreatedRoom.self, data)
    }

    /// `GET /mexerica-private/rooms/:id/keys` — the wraps stored for this room.
    static func roomKeys(token: String, roomId: String) async throws -> [KeyWrap] {
        struct Envelope: Decodable { let keys: [KeyWrap] }
        let data = try await AgentChatAPI.send("GET", "mexerica-private/rooms/\(roomId)/keys", token: token, body: JSONValue?.none, timeout: 20)
        if let envelope = try? decode(Envelope.self, data) { return envelope.keys }
        return try decode([KeyWrap].self, data)
    }

    /// `POST /mexerica-private/rooms/:id/packets` (canonical v2) — one sealed
    /// text packet; this iPhone sends `kind: "user"` as `senderDeviceId`.
    static func sendPacket(token: String, roomId: String, senderDeviceId: String, packet: String, kind: String = "user") async throws {
        struct Body: Encodable { let senderDeviceId: String; let packet: String; let kind: String }
        _ = try await AgentChatAPI.send("POST", "mexerica-private/rooms/\(roomId)/packets", token: token, body: Body(senderDeviceId: senderDeviceId, packet: packet, kind: kind), timeout: 20)
    }

    /// `GET /mexerica-private/rooms/:id/packets?after=N`.
    static func packets(token: String, roomId: String, after: Int) async throws -> [Packet] {
        struct Envelope: Decodable { let packets: [Packet] }
        let data = try await AgentChatAPI.send(
            "GET", "mexerica-private/rooms/\(roomId)/packets",
            query: [URLQueryItem(name: "after", value: String(after))],
            token: token, body: JSONValue?.none, timeout: 20
        )
        if let envelope = try? decode(Envelope.self, data) { return envelope.packets }
        return try decode([Packet].self, data)
    }
}

