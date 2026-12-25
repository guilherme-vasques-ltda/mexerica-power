// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.voice
import ai.nuphos.android.model.Words
import ai.nuphos.android.R

import ai.nuphos.android.data.Http
import java.io.File
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.contentOrNull
import okhttp3.Call
import okhttp3.Callback
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.Request
import okhttp3.RequestBody.Companion.asRequestBody
import okhttp3.Response

interface WhisperTransport {
    suspend fun transcribe(file: File, token: String, teamId: String, prompt: String): Transcript
}
data class Transcript(val text: String, val language: String?)

/** Messages are fixed client copy: never display a response body or echo credentials. */
class VoiceFailure(val status: Int, val code: String? = null, val canRetry: Boolean = passing(status, code)) : IOException(when (status) {
    401 -> Words(R.string.fixed_voice_expired)
    402 -> Words(R.string.fixed_voice_subscription)
    403 -> if (code == "ai_consent_required") Words(R.string.fixed_voice_consent)
        else Words(R.string.fixed_voice_no_access)
    413 -> Words(R.string.fixed_voice_too_long)
    429 -> Words(R.string.fixed_voice_busy)
    503 -> if (code == "voice_unavailable") Words(R.string.fixed_voice_unavailable_server)
        else Words(R.string.fixed_voice_transcribe_failed)
    else -> Words(R.string.fixed_voice_failed_connection)
}) {
    companion object {
        /**
         * Whether the same recording may work on another try: no answer, or a busy or broken server or provider.
         * A missing key, a plan or a recording that is too long would only be refused again.
         */
        fun passing(status: Int, code: String?): Boolean =
            status == 0 || status == 408 || status == 429 || (status >= 500 && code != "voice_unavailable")
    }
}

/** Nuphos owns the provider key; consent and account authentication stay on the normal client. */
class NuphosWhisperTransport(
    private val calls: Call.Factory = Http.client.newBuilder()
        .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
        .readTimeout(90, TimeUnit.SECONDS).writeTimeout(90, TimeUnit.SECONDS).callTimeout(90, TimeUnit.SECONDS).build(),
    private val baseUrl: String? = null,
) : WhisperTransport {
    override suspend fun transcribe(file: File, token: String, teamId: String, prompt: String): Transcript {
        require(token.isNotBlank() && teamId.isNotBlank()) { Words(R.string.fixed_voice_choose_team) }
        require(file.length() in 1..MAX_AUDIO_BYTES) { Words(R.string.fixed_recording_empty_large) }
        val multipart = MultipartBody.Builder().setType(MultipartBody.FORM)
        if (prompt.isNotBlank()) multipart.addFormDataPart("prompt", prompt.trim())
        multipart.addFormDataPart("file", "dictation.m4a", file.asRequestBody("audio/m4a".toMediaType()))
        val url = (baseUrl ?: ai.nuphos.android.data.NuphosApi.baseUrl(token)).trimEnd('/').toHttpUrl().newBuilder()
            .addPathSegment("teams").addPathSegment(teamId).addPathSegment("voice-transcriptions").build()
        val body = execute(Request.Builder().url(url)
            .header("Authorization", "Bearer $token").header("x-atlas-client", Http.clientHeader())
            .header("Accept", "application/json").post(multipart.build()).build())
        val reply = runCatching { Json.parseToJsonElement(body).jsonObject }.getOrNull()
        val text = reply?.get("text")?.jsonPrimitive?.contentOrNull ?: throw VoiceFailure(503)
        return Transcript(text.trim(), reply["language"]?.jsonPrimitive?.contentOrNull)
    }
    private suspend fun execute(request: Request): String = suspendCancellableCoroutine { continuation ->
        val call = calls.newCall(request)
        continuation.invokeOnCancellation { call.cancel() }
        call.enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) {
                if (continuation.isActive) continuation.resumeWith(Result.failure(VoiceFailure(0)))
            }
            override fun onResponse(call: Call, response: Response) {
                val result = runCatching {
                    response.use {
                        val source = it.body?.source() ?: throw VoiceFailure(503)
                        if (source.request(1_048_577)) throw VoiceFailure(503)
                        val body = source.readUtf8()
                        if (it.code != 200) {
                            val code = runCatching { Json.parseToJsonElement(body).jsonObject["error"]?.jsonObject
                                ?.get("code")?.jsonPrimitive?.contentOrNull }.getOrNull()
                            throw VoiceFailure(it.code, code)
                        }
                        body
                    }
                }
                if (continuation.isActive) continuation.resumeWith(result)
            }
        })
    }
    companion object { const val MAX_AUDIO_BYTES = 25L * 1024 * 1024 }
}
