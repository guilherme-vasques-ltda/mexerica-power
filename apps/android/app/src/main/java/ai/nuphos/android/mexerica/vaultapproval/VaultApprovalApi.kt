package ai.nuphos.android.mexerica.vaultapproval

import ai.nuphos.android.data.BackendOrigin
import ai.nuphos.android.data.Http
import ai.nuphos.android.data.NuphosApi
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.net.URLEncoder

@Serializable
data class VaultChallenge(val challengeId: String, val ephemeral: String, val nonce: String, val expiresAt: String? = null)

@Serializable private data class Proven(val deviceId: String)
@Serializable private data class Removed(val sessionEnded: Boolean? = null)

/** The routes a Vault device proof uses (MEP-539); [VaultApprovalApi] wires the real ones, tests fake them. */
interface VaultApprovalRoutes {
    suspend fun challenge(deviceId: String): VaultChallenge
    suspend fun prove(challengeId: String, answer: String): String
    suspend fun approve(deviceId: String)
    /** Null when the server answered 204 (no `vaultApproval`), else whether the device's session was ended. */
    suspend fun remove(deviceId: String): Boolean?
}

/** The `/vault` routes the device proof adds (`apps/backend/src/mexerica/vault-approval/routes.ts`), and removal with its answer. */
class VaultApprovalApi internal constructor(private val token: String, private val client: OkHttpClient) : VaultApprovalRoutes {
    constructor(token: String) : this(token, Http.client)

    private val origin = BackendOrigin.forToken(token)

    override suspend fun challenge(deviceId: String) = decode<VaultChallenge>(call("POST", "devices/${segment(deviceId)}/challenge", "{}"))

    override suspend fun prove(challengeId: String, answer: String) =
        decode<Proven>(call("POST", "devices/proof", buildJsonObject { put("challengeId", challengeId); put("answer", answer) }.toString())).deviceId

    override suspend fun approve(deviceId: String) { call("POST", "devices/${segment(deviceId)}/approve", "{}") }

    override suspend fun remove(deviceId: String): Boolean? =
        call("DELETE", "devices/${segment(deviceId)}", null).takeIf { it.isNotBlank() }?.let { decode<Removed>(it).sessionEnded }

    private inline fun <reified T> decode(text: String): T =
        try { Http.json.decodeFromString<T>(text) } catch (_: Exception) { throw NuphosApi.Failure.InvalidResponse }

    private fun segment(value: String) = URLEncoder.encode(value, "UTF-8").replace("+", "%20")

    private suspend fun call(method: String, path: String, body: String?): String = withContext(Dispatchers.IO) {
        val request = Request.Builder().url("$origin/vault/$path")
            .header("Accept", "application/json")
            .header("x-atlas-client", Http.clientHeader())
            .header("Authorization", "Bearer $token")
            .method(method, body?.toRequestBody(Http.jsonMedia))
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
