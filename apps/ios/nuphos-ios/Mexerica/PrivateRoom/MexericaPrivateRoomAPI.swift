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
        /// Present when the device view carries it: the computer this device is linked to.
        let computerDeviceId: String?
        let desktop: Bool?

        enum CodingKeys: String, CodingKey { case id, name, publicKey, state, computer, desktop }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            id = try c.decode(String.self, forKey: .id)
            name = try c.decodeIfPresent(String.self, forKey: .name) ?? ""
            publicKey = try c.decode(String.self, forKey: .publicKey)
            state = try c.decodeIfPresent(String.self, forKey: .state) ?? "pending"
            desktop = try? c.decodeIfPresent(Bool.self, forKey: .desktop)
            computerDeviceId = ((try? c.decodeIfPresent(ComputerLink.self, forKey: .computer)) ?? nil)?.deviceId
        }
        private struct ComputerLink: Decodable { let userId: String?; let deviceId: String? }
    }

    struct Capabilities: Decodable, Equatable, Sendable {
        let enabled: Bool
        init(_ json: JSONValue) {
            // The backend announces `{mexericaPrivate: true}` (or enabled) when
            // on; anything else, including a 404 body, reads as off.
            enabled = json["mexericaPrivate"]?.boolValue == true
                || json["enabled"]?.boolValue == true
                || json["capabilities"]?["mexericaPrivate"]?.boolValue == true
        }
        private enum CodingKeys: String, CodingKey { case mexericaPrivate, enabled }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            enabled = (try? c.decodeIfPresent(Bool.self, forKey: .mexericaPrivate)) == true
                || (try? c.decodeIfPresent(Bool.self, forKey: .enabled)) == true
        }
    }

    struct CreatedRoom: Decodable, Equatable, Sendable {
        let id: String
    }

    struct KeyWrap: Decodable, Equatable, Sendable {
        let deviceId: String
        let wrapped: String
    }

    struct Packet: Decodable, Equatable, Sendable, Identifiable {
        let seq: Int
        let packet: String
        let kind: String?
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

    /// `POST /mexerica-private/rooms` — creates a room for `botSessionId` with
    /// the room key wrapped for each enrolled device in `keys`.
    static func createRoom(token: String, botSessionId: String, keys: [KeyWrap]) async throws -> CreatedRoom {
        struct Body: Encodable {
            let botSessionId: String
            let keys: [Entry]
            struct Entry: Encodable { let deviceId: String; let wrapped: String }
        }
        struct Envelope: Decodable { let room: CreatedRoom?; let id: String? }
        let body = Body(botSessionId: botSessionId, keys: keys.map { .init(deviceId: $0.deviceId, wrapped: $0.wrapped) })
        let data = try await AgentChatAPI.send("POST", "mexerica-private/rooms", token: token, body: body, timeout: 20)
        if let envelope = try? decode(Envelope.self, data) {
            if let room = envelope.room { return room }
            if let id = envelope.id { return CreatedRoom(id: id) }
        }
        let direct = try decode(CreatedRoom.self, data)
        return direct
    }

    /// `GET /mexerica-private/rooms/:id/keys` — the wraps stored for this room.
    static func roomKeys(token: String, roomId: String) async throws -> [KeyWrap] {
        struct Envelope: Decodable { let keys: [KeyWrap] }
        let data = try await AgentChatAPI.send("GET", "mexerica-private/rooms/\(roomId)/keys", token: token, body: JSONValue?.none, timeout: 20)
        if let envelope = try? decode(Envelope.self, data) { return envelope.keys }
        return try decode([KeyWrap].self, data)
    }

    /// `POST /mexerica-private/rooms/:id/packets` — one sealed text packet.
    static func sendPacket(token: String, roomId: String, packet: String, kind: String = "text") async throws {
        struct Body: Encodable { let packet: String; let kind: String }
        _ = try await AgentChatAPI.send("POST", "mexerica-private/rooms/\(roomId)/packets", token: token, body: Body(packet: packet, kind: kind), timeout: 20)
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

