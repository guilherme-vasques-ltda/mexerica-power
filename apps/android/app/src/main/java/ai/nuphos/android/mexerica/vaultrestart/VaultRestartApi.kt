package ai.nuphos.android.mexerica.vaultrestart

import ai.nuphos.android.data.BackendOrigin
import ai.nuphos.android.data.Http
import ai.nuphos.android.data.NuphosApi
import ai.nuphos.android.data.VaultDevice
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

@Serializable
data class RestartChallenge(val challengeId: String, val expiresAt: String, val steps: List<String>, val browserUrl: String? = null)

/** What an answer leaves: the steps still to do, or none with the receipt that starts the Vault again. */
@Serializable
data class RestartAnswer(val steps: List<String>, val receipt: String? = null, val expiresAt: String? = null)

@Serializable
data class RestartedDevice(val id: String, val name: String, val publicKey: String, val state: String)

@Serializable
data class Restarted(val generation: Int, val device: RestartedDevice, val sessionsEnded: Int)

@Serializable
data class RestartNotice(val generation: Int, val restartedAt: String? = null, val retiredHere: Boolean = false)

@Serializable private data class Capabilities(val vaultRestart: Int? = null)

@Serializable private data class Devices(val devices: List<VaultDevice>)

/** The routes for starting the Vault again (MEP-731); [VaultRestartApi] wires the real ones, tests fake them. */
interface VaultRestartRoutes {
    /** True only when the server announces `vaultRestart: 1`; any other answer, or none, is false. */
    suspend fun announced(): Boolean
    suspend fun challenge(method: String): RestartChallenge
    suspend fun answer(challengeId: String, password: String? = null, mfaCode: String? = null, emailCode: String? = null): RestartAnswer
    suspend fun sendEmailCode(challengeId: String)
    suspend fun restart(receipt: String, name: String, publicKey: String, endOtherSessions: Boolean): Restarted
    suspend fun notice(): RestartNotice
    /** `GET /vault/devices`: where a start whose answer was lost is found again. */
    suspend fun devices(): List<VaultDevice>
}

/** `apps/backend/src/mexerica/vault-restart/routes.ts`, and the announcement in `/mexerica-vault/capabilities`. */
class VaultRestartApi internal constructor(private val token: String, private val client: OkHttpClient) : VaultRestartRoutes {
    constructor(token: String) : this(token, Http.client)

    private val origin = BackendOrigin.forToken(token)

    override suspend fun announced() =
        runCatching { decode<Capabilities>(call("GET", "mexerica-vault/capabilities", null)).vaultRestart == ANNOUNCED }.getOrDefault(false)

    override suspend fun challenge(method: String) =
        decode<RestartChallenge>(call("POST", "vault/restart/challenge", buildJsonObject { put("method", method) }.toString()))

    override suspend fun answer(challengeId: String, password: String?, mfaCode: String?, emailCode: String?) =
        decode<RestartAnswer>(call("POST", "vault/restart/challenge/answer", buildJsonObject {
            put("challengeId", challengeId)
            password?.let { put("password", it) }
            mfaCode?.let { put("mfaCode", it) }
            emailCode?.let { put("emailCode", it) }
        }.toString()))

    override suspend fun sendEmailCode(challengeId: String) {
        call("POST", "vault/restart/challenge/email-code", buildJsonObject { put("challengeId", challengeId) }.toString())
    }

    override suspend fun restart(receipt: String, name: String, publicKey: String, endOtherSessions: Boolean) =
        decode<Restarted>(call("POST", "vault/restart", buildJsonObject {
            put("receipt", receipt)
            put("device", buildJsonObject { put("name", name); put("publicKey", publicKey) })
            put("endOtherSessions", endOtherSessions)
        }.toString()))

    override suspend fun notice() = decode<RestartNotice>(call("GET", "vault/restart/notice", null))

    override suspend fun devices() = decode<Devices>(call("GET", "vault/devices", null)).devices

    private inline fun <reified T> decode(text: String): T =
        try { Http.json.decodeFromString<T>(text) } catch (_: Exception) { throw NuphosApi.Failure.InvalidResponse }

    private suspend fun call(method: String, path: String, body: String?): String = withContext(Dispatchers.IO) {
        val request = Request.Builder().url("$origin/$path")
            .header("Accept", "application/json")
            .header("x-atlas-client", Http.clientHeader())
            .header("Authorization", "Bearer $token")
            .header("Cache-Control", "no-store")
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

    companion object {
        const val ANNOUNCED = 1
    }
}
