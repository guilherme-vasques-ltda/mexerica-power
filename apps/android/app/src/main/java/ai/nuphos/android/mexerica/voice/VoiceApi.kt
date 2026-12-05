package ai.nuphos.android.mexerica.voice

import ai.nuphos.android.data.BackendOrigin
import ai.nuphos.android.data.Http
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import java.io.IOException

/** The voice routes of a Mexerica server. Kept apart from the app's other clients. */
class VoiceApi(private val token: String, private val client: OkHttpClient = Http.client, private val origin: String = BackendOrigin.forToken(token)) {
    /** Null on a server without voice (404) or where it is off; throws only on real failures. */
    suspend fun capabilities(): VoiceCapabilities? = withContext(Dispatchers.IO) {
        client.newCall(Http.authorizedGet("$origin/mexerica-voice/capabilities", token)).execute().use { response ->
            when {
                response.code == 404 || response.code == 403 -> null
                !response.isSuccessful -> throw IOException("voice capabilities: HTTP ${response.code}")
                else -> VoiceCapabilities.parse(response.body?.string().orEmpty())
            }
        }
    }
}
