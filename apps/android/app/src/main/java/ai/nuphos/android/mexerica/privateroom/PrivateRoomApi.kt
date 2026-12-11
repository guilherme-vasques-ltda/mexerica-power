package ai.nuphos.android.mexerica.privateroom

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import kotlinx.coroutines.CancellationException
import java.util.Base64

data class VaultDeviceRow(
    val id: String,
    val name: String,
    val publicKey: String,
    val state: String,
    val computerDeviceId: String? = null,
)

data class PrivateRoomPacket(
    val seq: Long,
    val senderDeviceId: String?,
    val packet: String,
    val kind: String?,
    val createdAt: String?,
)

data class CreatedPrivateRoom(
    val roomId: String,
    val ownerId: String?,
    val teamId: String?,
    val botSessionId: String?,
    val hostDeviceId: String?,
    val hostVaultDeviceId: String?,
    val createdAt: String?,
)

/**
 * The Bot computer's vault device: an enrolled device linked to that computer
 * when the row says so, otherwise the first enrolled device that is not this
 * one. The vault listing does not always expose the computer link, so this
 * stays best-effort against the canonical v2 contract.
 */
fun selectHostVaultDevice(devices: List<VaultDeviceRow>, myDeviceId: String, botRuntimeId: String?): VaultDeviceRow? {
    val enrolled = devices.filter { it.state == "enrolled" && it.id != myDeviceId }
    if (botRuntimeId != null) {
        enrolled.firstOrNull { device ->
            val computer = device.computerDeviceId
            computer != null && (computer == botRuntimeId || botRuntimeId.endsWith("_$computer") || computer in botRuntimeId)
        }?.let { return it }
    }
    return enrolled.firstOrNull()
}

/**
 * Canonical v2 contract (backend brand/private-rooms-backend): the roomId,
 * a client-generated uuid, is the vault name that binds key and packet
 * (AAD = roomId). GET /mexerica-private/capabilities -> {privateRooms:true}|{}.
 * POST /mexerica-private/rooms {roomId, botSessionId, hostVaultDeviceId,
 * keys:[{deviceId,wrapped}]}; GET .../rooms/:id/keys; POST .../rooms/:id/packets
 * {senderDeviceId, packet, kind?:"user"|"host"}; GET .../packets?after=N.
 * Plus the existing /vault/devices routes. Display approval stays on Desktop.
 */
class PrivateRoomApi(
    private val http: suspend (method: String, path: String, query: List<Pair<String, String>>, body: JsonValue?) -> String,
) {
    constructor(token: String) : this({ method, path, query, body -> AgentChatApi.send(method, path, token, query, body) })

    private suspend fun json(method: String, path: String, query: List<Pair<String, String>> = emptyList(), body: JsonValue? = null): JsonValue =
        http(method, path, query, body).let { if (it.isBlank()) JsonValue.Null else JsonValue.parse(it) ?: JsonValue.Null }

    private suspend fun <T> unlessUnavailable(read: suspend () -> T?): T? = try {
        read()
    } catch (e: CancellationException) { throw e } catch (e: Exception) {
        val code = (e as? AgentChatApi.Conflict.Other)?.code
        if (code in UNAVAILABLE || (e as? AgentChatApi.Conflict.Other)?.status == 404) null else throw e
    }

    /** True only when the server announces {privateRooms:true}. */
    suspend fun capabilities(): Boolean = unlessUnavailable {
        json("GET", "mexerica-private/capabilities")["privateRooms"]?.boolValue == true
    } ?: false

    suspend fun vaultDevices(): List<VaultDeviceRow> {
        val rows = json("GET", "vault/devices")["devices"]?.arrayValue.orEmpty()
        return rows.mapNotNull { row ->
            val id = row["id"]?.stringValue ?: return@mapNotNull null
            VaultDeviceRow(
                id = id,
                name = row["name"]?.stringValue.orEmpty(),
                publicKey = row["publicKey"]?.stringValue.orEmpty(),
                state = row["state"]?.stringValue.orEmpty(),
                computerDeviceId = row["computer"]?.get("deviceId")?.stringValue
                    ?: row["computer"]?.stringValue
                    ?: row["computerDeviceId"]?.stringValue,
            )
        }
    }

    /** Registers this device in the vault; approval stays on the existing Desktop screen. */
    suspend fun registerVaultDevice(name: String, publicKeyRaw: ByteArray): VaultDeviceRow {
        val device = json("POST", "vault/devices", body = JsonValue.obj(
            "name" to JsonValue.Str(name.take(64)),
            "publicKey" to JsonValue.Str(Base64.getEncoder().encodeToString(publicKeyRaw)),
        ))["device"] ?: throw IllegalStateException("vault device registration failed")
        return VaultDeviceRow(
            device["id"]?.stringValue.orEmpty(),
            device["name"]?.stringValue.orEmpty(),
            device["publicKey"]?.stringValue.orEmpty(),
            device["state"]?.stringValue.orEmpty(),
        )
    }

    suspend fun createRoom(
        roomId: String,
        botSessionId: String,
        hostVaultDeviceId: String,
        keys: List<Pair<String, String>>,
    ): CreatedPrivateRoom {
        val room = json("POST", "mexerica-private/rooms", body = JsonValue.obj(
            "roomId" to JsonValue.Str(roomId),
            "botSessionId" to JsonValue.Str(botSessionId),
            "hostVaultDeviceId" to JsonValue.Str(hostVaultDeviceId),
            "keys" to JsonValue.Arr(keys.map { (deviceId, wrapped) ->
                JsonValue.obj("deviceId" to JsonValue.Str(deviceId), "wrapped" to JsonValue.Str(wrapped))
            }),
        ))
        return CreatedPrivateRoom(
            roomId = room["roomId"]?.stringValue ?: throw IllegalStateException("private room creation failed"),
            ownerId = room["ownerId"]?.stringValue,
            teamId = room["teamId"]?.stringValue,
            botSessionId = room["botSessionId"]?.stringValue,
            hostDeviceId = room["hostDeviceId"]?.stringValue,
            hostVaultDeviceId = room["hostVaultDeviceId"]?.stringValue,
            createdAt = room["createdAt"]?.stringValue,
        )
    }

    /** The wrapped room key for this device, or null when the server has none for it. */
    suspend fun roomWrappedKey(roomId: String, deviceId: String): String? {
        val keys = json("GET", "mexerica-private/rooms/${segment(roomId)}/keys")
        val list = keys["keys"]?.arrayValue ?: keys.arrayValue ?: return null
        return list.firstOrNull { it["deviceId"]?.stringValue == deviceId }?.get("wrapped")?.stringValue
    }

    suspend fun sendPacket(roomId: String, senderDeviceId: String, packet: String, kind: String = "user") {
        require(kind == "user" || kind == "host") { "kind must be user or host" }
        json("POST", "mexerica-private/rooms/${segment(roomId)}/packets", body = JsonValue.obj(
            "senderDeviceId" to JsonValue.Str(senderDeviceId),
            "packet" to JsonValue.Str(packet),
            "kind" to JsonValue.Str(kind),
        ))
    }

    suspend fun packetsAfter(roomId: String, after: Long): List<PrivateRoomPacket> {
        val rows = json("GET", "mexerica-private/rooms/${segment(roomId)}/packets", listOf("after" to after.toString()))
        val list = rows["packets"]?.arrayValue ?: rows.arrayValue.orEmpty()
        return list.mapNotNull { row ->
            val packet = row["packet"]?.stringValue ?: return@mapNotNull null
            PrivateRoomPacket(
                seq = row["seq"]?.numberValue?.toLong() ?: after,
                senderDeviceId = row["senderDeviceId"]?.stringValue,
                packet = packet,
                kind = row["kind"]?.stringValue,
                createdAt = row["createdAt"]?.stringValue,
            )
        }.sortedBy { it.seq }
    }

    private fun segment(value: String): String {
        require(value.isNotEmpty() && '/' !in value && '?' !in value)
        return value
    }

    private companion object {
        val UNAVAILABLE = setOf("route_not_found", "not_found", "mexerica_private_disabled", "mexerica_private_unavailable")
    }
}
