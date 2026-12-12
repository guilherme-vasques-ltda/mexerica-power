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
    val computerUserId: String? = null,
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

data class LocalRuntimeRef(val userId: String, val deviceId: String)

/** Mirrors the backend parseLocalRuntimeId: local_<userId>_<deviceId>[_provider[_instanceId]]. */
fun parseLocalRuntimeId(runtimeId: String?): LocalRuntimeRef? {
    if (runtimeId == null || !runtimeId.startsWith("local_")) return null
    val segments = runtimeId.removePrefix("local_").split("_")
    if (segments.size < 2) return null
    val segment = Regex("^[A-Za-z0-9-]{1,128}$")
    val (userId, deviceId) = segments[0] to segments[1]
    if (!segment.matches(userId) || !segment.matches(deviceId)) return null
    return LocalRuntimeRef(userId, deviceId)
}

sealed interface HostChoice {
    /** Enrolled vault device truly linked to the Bot computer (computer.deviceId + computer.userId). */
    data class Linked(val device: VaultDeviceRow) : HostChoice
    /** Link not determinable from the listing: exactly one other enrolled device (the CLI rule). */
    data class SingleOther(val device: VaultDeviceRow) : HostChoice
    /** No safe candidate: the caller must stop with a visible error. Never a silent fallback. */
    data object None : HostChoice
}

/**
 * Picks the Bot computer's vault device without ever falling back silently:
 * a true computer link wins; when the listing exposes no link at all, exactly
 * one other enrolled device may be offered for the person to confirm.
 */
fun chooseHostVaultDevice(
    devices: List<VaultDeviceRow>,
    myDeviceId: String,
    botRuntimeId: String?,
    ownerId: String,
): HostChoice {
    val enrolledOthers = devices.filter { it.state == "enrolled" && it.id != myDeviceId }
    val linkVisible = enrolledOthers.any { it.computerDeviceId != null || it.computerUserId != null }
    val runtime = parseLocalRuntimeId(botRuntimeId)
    if (linkVisible) {
        val linked = if (runtime != null && runtime.userId == ownerId) {
            enrolledOthers.filter { it.computerDeviceId == runtime.deviceId && it.computerUserId == ownerId }
        } else emptyList()
        return if (linked.size == 1) HostChoice.Linked(linked[0]) else HostChoice.None
    }
    return if (enrolledOthers.size == 1) HostChoice.SingleOther(enrolledOthers[0]) else HostChoice.None
}

enum class HostPinState { Unpinned, Matches, Mismatch }

/** A pinned host (deviceId + fingerprint): only an exact match may be wrapped to again. */
fun hostPinState(pinned: Pair<String, String>?, deviceId: String, fingerprint: String): HostPinState = when {
    pinned == null -> HostPinState.Unpinned
    pinned.first == deviceId && pinned.second == fingerprint -> HostPinState.Matches
    else -> HostPinState.Mismatch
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
                computerDeviceId = row["computerLink"]?.get("deviceId")?.stringValue
                    ?: row["computer"]?.get("deviceId")?.stringValue
                    ?: row["computer"]?.stringValue
                    ?: row["computerDeviceId"]?.stringValue,
                computerUserId = row["computerLink"]?.get("userId")?.stringValue
                    ?: row["computer"]?.get("userId")?.stringValue
                    ?: row["computerUserId"]?.stringValue,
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
