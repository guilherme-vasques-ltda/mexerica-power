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
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException

/** The voice routes of a Mexerica server. Kept apart from the app's other clients. */
class VoiceApi(private val token: String, private val client: OkHttpClient = Http.client, private val origin: String = BackendOrigin.forToken(token)) {
    /** Why the server refused; only its code, never what a provider said. */
    class Refused(val code: String?) : IOException("voice: ${code ?: "failed"}")

    /** Null on a server without voice (404) or where it is off; throws only on real failures. */
    suspend fun capabilities(): VoiceCapabilities? = withContext(Dispatchers.IO) {
        client.newCall(Http.authorizedGet("$origin/mexerica-voice/capabilities", token)).execute().use { response ->
            when {
                response.code == 404 || response.code == 403 -> null
                !response.isSuccessful -> throw IOException("voice capabilities: HTTP ${response.code}")
                else -> VoiceCapabilities.parse(response.body.string())
            }
        }
    }

    suspend fun keys(): List<VoiceKey> = VoiceKey.parseList(send("GET", "keys")) ?: throw java.io.IOException("unexpected voice keys answer")

    /** The key goes to the server once, to be checked and sealed there; it never comes back. */
    suspend fun saveKey(provider: String, key: String): VoiceKey? =
        VoiceKey.parseOne(send("PUT", "keys/$provider", buildJsonObject { put("key", key) }.toString()))

    suspend fun testKey(provider: String): VoiceKey? = VoiceKey.parseOne(send("POST", "keys/$provider/test", ""))

    suspend fun removeKey(provider: String) { send("DELETE", "keys/$provider") }

    /** The audio of [text] in the provider's voice, made with the person's own key. Kept in memory only. */
    suspend fun speech(provider: String, text: String): ByteArray = withContext(Dispatchers.IO) {
        val json = buildJsonObject { put("provider", provider); put("text", text) }.toString().toByteArray()
        // Sent once: a retry by the HTTP client would ask the provider again and bill the person twice.
        val body = object : okhttp3.RequestBody() {
            override fun contentType() = Http.jsonMedia
            override fun contentLength() = json.size.toLong()
            override fun isOneShot() = true
            override fun writeTo(sink: okio.BufferedSink) { sink.write(json) }
        }
        val request = Request.Builder()
            .url("$origin/mexerica-voice/speech")
            .post(body)
            .header("Authorization", "Bearer $token")
            .header("x-atlas-client", Http.clientHeader())
            .build()
        speechClient().newCall(request).execute().use { response ->
            if (!response.isSuccessful) throw Refused(refusal(response.body.string()))
            response.body.bytes()
        }
    }

    /** The server may take a minute to make the audio; same interceptors, longer wait, no retry. */
    private fun speechClient() = client.newBuilder()
        .readTimeout(90, java.util.concurrent.TimeUnit.SECONDS)
        .callTimeout(90, java.util.concurrent.TimeUnit.SECONDS)
        .retryOnConnectionFailure(false)
        .build()

    private fun refusal(text: String): String? {
        val error = (runCatching { Http.json.parseToJsonElement(text) }.getOrNull() as? JsonObject)?.get("error") as? JsonObject
        return (error?.get("code") as? JsonPrimitive)?.content
    }

    private suspend fun send(method: String, path: String, body: String? = null): String = withContext(Dispatchers.IO) {
        val request = Request.Builder()
            .url("$origin/mexerica-voice/$path")
            .method(method, body?.toRequestBody(Http.jsonMedia))
            .header("Authorization", "Bearer $token")
            .header("Accept", "application/json")
            .header("x-atlas-client", Http.clientHeader())
            .build()
        client.newCall(request).execute().use { response ->
            val text = response.body.string()
            if (!response.isSuccessful) throw Refused(refusal(text))
            text
        }
    }
}
