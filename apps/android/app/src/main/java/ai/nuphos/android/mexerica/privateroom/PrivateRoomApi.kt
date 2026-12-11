package ai.nuphos.android.mexerica.privateroom

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import kotlinx.coroutines.CancellationException
import java.util.Base64

data class VaultDeviceRow(val id: String, val name: String, val publicKey: String, val state: String)
data class PrivateRoomPacket(val seq: Long, val packet: String, val kind: String?)

/**
 * Backend contract for the private-room pilot (MEP-396, branch
 * brand/private-rooms-backend in parallel): GET /mexerica-private/capabilities,
 * POST /mexerica-private/rooms, GET /mexerica-private/rooms/:id/keys,
 * POST /mexerica-private/rooms/:id/packets, GET .../packets?after=N, plus the
 * existing /vault/devices routes. Programmed against that contract; a missing
 * route reads as unavailable, never as a silent approval.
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

    /** True only when the server announces mexerica-private/capabilities. */
    suspend fun capabilities(): Boolean = unlessUnavailable {
        val caps = json("GET", "mexerica-private/capabilities")
        caps["mexericaPrivate"]?.boolValue == true ||
            caps.get("capabilities")?.arrayValue?.any { it.stringValue == "mexerica-private" } == true ||
            caps.get("features")?.arrayValue?.any { it.stringValue == "mexerica-private" } == true
    } ?: false

    suspend fun vaultDevices(): List<VaultDeviceRow> {
        val rows = json("GET", "vault/devices")["devices"]?.arrayValue.orEmpty()
        return rows.mapNotNull { row ->
            val id = row["id"]?.stringValue ?: return@mapNotNull null
            VaultDeviceRow(id, row["name"]?.stringValue.orEmpty(), row["publicKey"]?.stringValue.orEmpty(), row["state"]?.stringValue.orEmpty())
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

    suspend fun createRoom(botSessionId: String, keys: List<Pair<String, String>>): String {
        val room = json("POST", "mexerica-private/rooms", body = JsonValue.obj(
            "botSessionId" to JsonValue.Str(botSessionId),
            "keys" to JsonValue.Arr(keys.map { (deviceId, wrapped) ->
                JsonValue.obj("deviceId" to JsonValue.Str(deviceId), "wrapped" to JsonValue.Str(wrapped))
            }),
        ))
        return room["id"]?.stringValue ?: room["room"]?.get("id")?.stringValue
            ?: throw IllegalStateException("private room creation failed")
    }

    /** The wrapped room key for this device, or null when the server has none for it. */
    suspend fun roomWrappedKey(roomId: String, deviceId: String): String? {
        val keys = json("GET", "mexerica-private/rooms/${segment(roomId)}/keys")
        val list = keys["keys"]?.arrayValue ?: keys.arrayValue ?: return null
        return list.firstOrNull { it["deviceId"]?.stringValue == deviceId }?.get("wrapped")?.stringValue
    }

    suspend fun sendPacket(roomId: String, packet: String, kind: String = "text") {
        json("POST", "mexerica-private/rooms/${segment(roomId)}/packets", body = JsonValue.obj(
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
                seq = row["seq"]?.numberValue?.toLong() ?: row["sequence"]?.numberValue?.toLong() ?: after,
                packet = packet,
                kind = row["kind"]?.stringValue,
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
