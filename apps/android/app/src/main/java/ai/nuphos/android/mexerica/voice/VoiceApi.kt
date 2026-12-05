package ai.nuphos.android.mexerica.voice

import ai.nuphos.android.data.BackendOrigin
import ai.nuphos.android.data.Http
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import okio.BufferedSink
import java.io.IOException

/** The voice routes of a Mexerica server. Kept apart from the app's other clients. */
class VoiceApi(private val token: String, private val client: OkHttpClient = Http.client, private val origin: String = BackendOrigin.forToken(token)) {
    /** Why the server refused; only its code and HTTP status, never what a provider said. */
    class Refused(val code: String?, val status: Int = 400) : IOException("voice: ${code ?: "failed"}")

    /** Null on a server without voice (404) or where it is off; throws only on real failures. */
    suspend fun capabilities(): VoiceCapabilities? = withContext(Dispatchers.IO) {
        client.newCall(Http.authorizedGet("$origin/mexerica-voice/capabilities", token)).execute().use { response ->
            when {
                response.code == 404 || response.code == 403 -> null
                !response.isSuccessful -> throw IOException("voice capabilities: HTTP ${response.code}")
                else -> VoiceCapabilities.parse(response.body.string())?.forOrigin(origin)
            }
        }
    }

    suspend fun keys(): List<VoiceKey> = VoiceKey.parseList(send("GET", "keys")) ?: throw java.io.IOException("unexpected voice keys answer")

    /**
     * The key goes to the server once, to be checked and sealed there; it never comes back. A broken
     * answer throws, so it is never taken for a removed key.
     */
    suspend fun saveKey(provider: String, key: String): VoiceKey =
        VoiceKey.parseOne(send("PUT", "keys/$provider", buildJsonObject { put("key", key) }.toString()))
            ?: throw java.io.IOException("unexpected voice key answer")

    suspend fun testKey(provider: String): VoiceKey =
        VoiceKey.parseOne(send("POST", "keys/$provider/test", "")) ?: throw java.io.IOException("unexpected voice key answer")

    suspend fun removeKey(provider: String) { send("DELETE", "keys/$provider", expect = 204) }

    private suspend fun send(method: String, path: String, body: String? = null, expect: Int? = null): String = withContext(Dispatchers.IO) {
        if (!body.isNullOrEmpty() && !VoiceCapabilities.originIsSafe(origin)) throw Refused("voice_insecure_server")
        val request = Request.Builder()
            .url("$origin/mexerica-voice/$path")
            .method(method, body?.let(::oneShot))
            .header("Authorization", "Bearer $token")
            .header("Accept", "application/json")
            .header("x-atlas-client", Http.clientHeader())
            .build()
        client.newCall(request).execute().use { response ->
            val text = response.body.string()
            if (!response.isSuccessful) {
                val error = (runCatching { Http.json.parseToJsonElement(text) }.getOrNull() as? JsonObject)?.get("error") as? JsonObject
                throw Refused((error?.get("code") as? JsonPrimitive)?.content, response.code)
            }
            // A proxy page answering 200 is not the server's answer: only the status it promises counts.
            if (expect != null && response.code != expect) throw IOException("voice: unexpected HTTP ${response.code}")
            text
        }
    }

    /** Sent once: each check of a key counts against the person's quota, so the HTTP client never resends it. */
    private fun oneShot(text: String): RequestBody {
        val inner = text.toRequestBody(Http.jsonMedia)
        return object : RequestBody() {
            override fun contentType() = inner.contentType()
            override fun contentLength() = inner.contentLength()
            override fun isOneShot() = true
            override fun writeTo(sink: BufferedSink) = inner.writeTo(sink)
        }
    }
}
