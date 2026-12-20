package ai.nuphos.android.mexerica.vaultentries

import ai.nuphos.android.data.BackendOrigin
import ai.nuphos.android.data.Http
import ai.nuphos.android.data.NuphosApi
import ai.nuphos.android.data.VaultKey
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody

@Serializable
data class ListedEntry(val id: String, val revision: Int, val summary: String, val keys: List<VaultKey>,
                       val rekey: Boolean = false, val updatedAt: String)

@Serializable
data class StoredEntry(val id: String, val revision: Int, val summary: String, val body: String, val keys: List<VaultKey>,
                       val rekey: Boolean = false, val updatedAt: String)

@Serializable
data class EntryCapabilities(val version: Int? = null, val documents: Boolean = false)

@Serializable private data class Capabilities(val vaultEntries: EntryCapabilities? = null, val vaultApproval: Int? = null)
@Serializable private data class Listed(val entries: List<ListedEntry>)
@Serializable private data class One(val entry: StoredEntry)

/** The signed-in person's typed Vault routes (`apps/backend/src/mexerica/vault-entries/routes.ts`): ciphertext only. */
open class EntryApi internal constructor(private val token: String, private val client: OkHttpClient) {
    constructor(token: String) : this(token, Http.client)

    private val origin = BackendOrigin.forToken(token)

    /** Null on a server without typed entries (an old one answers 404). */
    open suspend fun capabilities(): EntryCapabilities? =
        runCatching { call<Capabilities>("GET", "capabilities").vaultEntries }.getOrNull()

    /** The server's `vaultApproval` (MEP-539); null on a server that does not announce it. */
    open suspend fun approvalVersion(): Int? =
        runCatching { call<Capabilities>("GET", "capabilities").vaultApproval }.getOrNull()

    open suspend fun list() = call<Listed>("GET", "entries").entries

    open suspend fun get(id: String) = call<One>("GET", "entries/$id").entry

    open suspend fun put(id: String, summary: String, body: String, keys: List<VaultKey>, revision: Int?, files: List<String>): ListedEntry {
        val json = buildJsonObject {
            put("summary", summary)
            put("body", body)
            putJsonArray("keys") { keys.forEach { add(buildJsonObject { put("deviceId", it.deviceId); put("wrapped", it.wrapped) }) } }
            put("revision", revision)
            putJsonArray("files") { files.forEach { add(it) } }
        }
        val stored = call<One>("PUT", "entries/$id", json.toString().toRequestBody(Http.jsonMedia)).entry
        return ListedEntry(stored.id, stored.revision, stored.summary, stored.keys, stored.rekey, stored.updatedAt)
    }

    open suspend fun remove(id: String, revision: Int) { call<Unit>("DELETE", "entries/$id?revision=$revision") }

    open suspend fun putFile(id: String, sealed: ByteArray) {
        call<Unit>("PUT", "files/$id", sealed.toRequestBody("application/octet-stream".toMediaType()))
    }

    open suspend fun getFile(id: String): ByteArray = bytes("files/$id")

    private suspend fun bytes(path: String): ByteArray = withContext(Dispatchers.IO) {
        client.newCall(request("GET", path, null)).execute().use { response ->
            if (response.code == 401) throw NuphosApi.Failure.Unauthorized
            if (!response.isSuccessful) throw NuphosApi.Failure.Http(response.code, null, null)
            response.body.bytes()
        }
    }

    private fun request(method: String, path: String, body: RequestBody?) = Request.Builder().url("$origin/mexerica-vault/$path")
        .header("Accept", "application/json")
        .header("x-atlas-client", Http.clientHeader())
        .header("Authorization", "Bearer $token")
        .header("Cache-Control", "no-store")
        .method(method, body)
        .build()

    private suspend inline fun <reified T> call(method: String, path: String, body: RequestBody? = null): T =
        withContext(Dispatchers.IO) {
            client.newCall(request(method, path, body)).execute().use { response ->
                val text = response.body.string()
                if (response.code == 401) throw NuphosApi.Failure.Unauthorized
                if (!response.isSuccessful) {
                    val error = runCatching { Http.json.parseToJsonElement(text).jsonObject["error"]?.jsonObject }.getOrNull()
                    throw NuphosApi.Failure.Http(response.code,
                        error?.get("message")?.jsonPrimitive?.contentOrNull, error?.get("code")?.jsonPrimitive?.contentOrNull)
                }
                if (T::class == Unit::class) return@use Unit as T
                try { Http.json.decodeFromString<T>(text) } catch (_: Exception) { throw NuphosApi.Failure.InvalidResponse }
            }
        }
}
