package ai.nuphos.android.mexerica.vaultpassword

import ai.nuphos.android.data.BackendOrigin
import ai.nuphos.android.data.Http
import ai.nuphos.android.data.NuphosApi
import ai.nuphos.android.mexerica.vaultapproval.VaultChallenge
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonObjectBuilder
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.add
import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody

@Serializable
data class Endorsement(val deviceId: String, val mac: String)

/** The server's Vault password record: the seal and the endorsements made with the Vault key. */
@Serializable
data class PasswordRecord(
    val id: String,
    val version: Int = 1,
    val kind: String,
    val kdf: Kdf,
    val salt: String,
    val publicKey: String,
    val sealed: String,
    val endorsements: List<Endorsement> = emptyList(),
) {
    fun binding(userId: String) = SealBinding(userId, kind, kdf, salt, publicKey)
}

/** A new or changed record; [previous] is the record it replaces, null for the first one. */
data class PasswordWrite(
    val kind: String,
    val kdf: Kdf,
    val salt: String,
    val publicKey: String,
    val sealed: String,
    val previous: String?,
    val endorsements: List<Endorsement>,
    /** What a new Vault key takes over from the old one; not sent otherwise, as an older server refuses it. */
    val taken: OldWraps? = null,
)

/** An item (`target` item, `ref` its name) or entry (`ref` its id) key wrapped for the Vault key. */
@Serializable
data class Wrap(val target: String, val ref: String, val revision: String, val wrapped: String)

@Serializable
data class ListedWrap(val target: String, val ref: String, val revision: String, val wrapped: String, val stale: Boolean = false)

/** One wrap at the revision it was read at. */
data class WrapRef(val target: String, val ref: String, val revision: String)

/** The old Vault key's wraps, as they go with a new one; [unopened] are the ones the old key does not open. */
data class OldWraps(val wraps: List<Wrap>, val unopened: List<WrapRef>)

/** The routes under `/mexerica-vault/password` (`apps/backend/src/mexerica/vault-password/routes.ts`); tests fake them. */
interface VaultPasswordRoutes {
    /** Whether the server announces `vaultPassword: 1`; false on an older one. */
    suspend fun available(): Boolean
    /** Whether the server takes the old wraps in the same write as a new Vault key. */
    suspend fun takesWraps(): Boolean
    suspend fun record(): PasswordRecord?
    suspend fun put(write: PasswordWrite): PasswordRecord
    suspend fun endorse(publicKey: String, deviceId: String, mac: String)
    suspend fun challenge(deviceId: String): VaultChallenge
    suspend fun enroll(challengeId: String, answer: String, endorsement: String)
    suspend fun wraps(): List<ListedWrap>
    /** At most [WRAPS_PER_CALL] at a time. */
    suspend fun putWraps(publicKey: String, wraps: List<Wrap>)
    suspend fun holderChallenge(deviceId: String): VaultChallenge
    suspend fun holderProof(challengeId: String, answer: String)

    companion object {
        const val WRAPS_PER_CALL = 200
    }
}

@Serializable private data class Caps(val vaultPassword: Int? = null, val vaultPasswordWraps: Int? = null)
@Serializable private data class RecordEnvelope(val password: PasswordRecord? = null)
@Serializable private data class Wraps(val wraps: List<ListedWrap> = emptyList())

class VaultPasswordApi internal constructor(private val token: String, private val client: OkHttpClient) : VaultPasswordRoutes {
    constructor(token: String) : this(token, Http.client)

    private val origin = BackendOrigin.forToken(token)

    private suspend fun caps() = runCatching { decode<Caps>(call("GET", "capabilities", null)) }.getOrNull()

    override suspend fun available() = caps()?.vaultPassword == 1

    override suspend fun takesWraps() = caps()?.vaultPasswordWraps == 1

    override suspend fun record() = decode<RecordEnvelope>(call("GET", "password", null)).password

    override suspend fun put(write: PasswordWrite): PasswordRecord {
        val body = buildJsonObject {
            put("kind", write.kind)
            putJsonObject("kdf") {
                put("name", write.kdf.name); put("memoryKiB", write.kdf.memoryKiB)
                put("iterations", write.kdf.iterations); put("parallelism", write.kdf.parallelism)
            }
            put("salt", write.salt)
            put("publicKey", write.publicKey)
            put("sealed", write.sealed)
            put("previous", write.previous?.let { JsonPrimitive(it) } ?: JsonNull)
            putJsonArray("endorsements") { write.endorsements.forEach { addJsonObject { put("deviceId", it.deviceId); put("mac", it.mac) } } }
            write.taken?.let { taken ->
                putWraps(taken.wraps)
                putJsonArray("unopened") {
                    taken.unopened.forEach { addJsonObject { put("target", it.target); put("ref", it.ref); put("revision", it.revision) } }
                }
            }
        }
        return decode<RecordEnvelope>(call("PUT", "password", body)).password ?: throw NuphosApi.Failure.InvalidResponse
    }

    override suspend fun endorse(publicKey: String, deviceId: String, mac: String) {
        call("POST", "password/endorsements", buildJsonObject { put("publicKey", publicKey); put("deviceId", deviceId); put("mac", mac) })
    }

    override suspend fun challenge(deviceId: String) =
        decode<VaultChallenge>(call("POST", "password/challenge", buildJsonObject { put("deviceId", deviceId) }))

    override suspend fun enroll(challengeId: String, answer: String, endorsement: String) {
        call("POST", "password/enroll", buildJsonObject { put("challengeId", challengeId); put("answer", answer); put("endorsement", endorsement) })
    }

    override suspend fun wraps() = decode<Wraps>(call("GET", "password/wraps", null)).wraps

    override suspend fun putWraps(publicKey: String, wraps: List<Wrap>) {
        require(wraps.size <= VaultPasswordRoutes.WRAPS_PER_CALL)
        call("PUT", "password/wraps", buildJsonObject {
            put("publicKey", publicKey)
            putWraps(wraps)
        })
    }

    private fun JsonObjectBuilder.putWraps(wraps: List<Wrap>) = putJsonArray("wraps") {
        wraps.forEach { addJsonObject { put("target", it.target); put("ref", it.ref); put("revision", it.revision); put("wrapped", it.wrapped) } }
    }

    override suspend fun holderChallenge(deviceId: String) =
        decode<VaultChallenge>(call("POST", "password/holder/challenge", buildJsonObject { put("deviceId", deviceId) }))

    override suspend fun holderProof(challengeId: String, answer: String) {
        call("POST", "password/holder/proof", buildJsonObject { put("challengeId", challengeId); put("answer", answer) })
    }

    private inline fun <reified T> decode(text: String): T =
        try { Http.json.decodeFromString<T>(text) } catch (_: Exception) { throw NuphosApi.Failure.InvalidResponse }

    private suspend fun call(method: String, path: String, body: JsonObject?): String = withContext(Dispatchers.IO) {
        val request = Request.Builder().url("$origin/mexerica-vault/$path")
            .header("Accept", "application/json")
            .header("x-atlas-client", Http.clientHeader())
            .header("Authorization", "Bearer $token")
            .header("Cache-Control", "no-store")
            .method(method, body?.toString()?.toRequestBody(Http.jsonMedia))
            .build()
        client.newCall(request).execute().use { response ->
            val text = response.body.string()
            if (response.code == 401) throw NuphosApi.Failure.Unauthorized
            if (!response.isSuccessful) {
                val error = runCatching { Http.json.parseToJsonElement(text).jsonObject["error"]?.jsonObject }.getOrNull()
                throw NuphosApi.Failure.Http(response.code,
                    error?.get("message")?.jsonPrimitive?.contentOrNull, error?.get("code")?.jsonPrimitive?.contentOrNull)
            }
            text
        }
    }
}
