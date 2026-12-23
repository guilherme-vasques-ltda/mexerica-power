package ai.nuphos.android.mexerica.voice

import ai.nuphos.android.data.BackendOrigin
import ai.nuphos.android.data.Http
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.Call
import okhttp3.Callback
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.Response
import okhttp3.RequestBody.Companion.asRequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import okio.BufferedSink
import java.io.IOException
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/** The voice routes of a Mexerica server. Kept apart from the app's other clients. */
class VoiceApi(private val token: String, private val client: OkHttpClient = Http.client, private val origin: String = BackendOrigin.forToken(token), private val maxSpeechBytes: Long = MAX_SPEECH_BYTES, private val routes: String = "mexerica-voice", private val keyProviders: List<String> = VoiceCapabilities.PROVIDERS) {
    companion object {
        /** The most audio one read-aloud answer may carry, the same 32 MiB the server allows. */
        const val MAX_SPEECH_BYTES = 32L * 1024 * 1024
        /** Any other voice answer is a small JSON object. */
        const val MAX_ANSWER_BYTES = 256L * 1024
        /** A live voice preview is one short sentence. */
        const val MAX_PREVIEW_BYTES = 2L * 1024 * 1024
        /** Sent by the server only on a success the reserve gave; nothing else from it is read. */
        const val RESERVE_HEADER = "X-Mexerica-Voice-Reserve"

        internal fun reserveUsed(response: Response) = response.isSuccessful && response.header(RESERVE_HEADER) == "used"
    }

    /** Audio as the server sent it, and whether the reserve the person authorized made it. */
    class VoiceAudio(val bytes: ByteArray, val reserveUsed: Boolean = false)

    /** Why the server refused; only its code and HTTP status, never what a provider said. */
    class Refused(val code: String?, val status: Int = 400) : IOException("voice: ${code ?: "failed"}") {
        /** The code without its feature prefix, the same for a voice key and a transcription key. */
        val reason: String? get() = code?.removePrefix("voice_")?.removePrefix("transcription_")
    }

    /** Null on a server without voice (404) or where it is off; throws only on real failures. */
    suspend fun capabilities(teamId: String? = null): VoiceCapabilities? = withContext(Dispatchers.IO) {
        val team = teamId?.let { "?" + BotVoiceAreasApi.team(it) }.orEmpty()
        client.newCall(Http.authorizedGet("$origin/mexerica-voice/capabilities$team", token)).execute().use { response ->
            when {
                response.code == 404 || response.code == 403 -> null
                !response.isSuccessful -> throw IOException("voice capabilities: HTTP ${response.code}")
                else -> VoiceCapabilities.read(response.body.bytesUpTo(MAX_ANSWER_BYTES).decodeToString())?.forOrigin(origin)
            }
        }
    }

    suspend fun keys(): List<VoiceKey> = VoiceKey.parseList(send("GET", "keys"), keyProviders) ?: throw java.io.IOException("unexpected voice keys answer")

    /**
     * The key goes to the server once, to be checked and sealed there; it never comes back. A broken
     * answer throws, so it is never taken for a removed key.
     */
    suspend fun saveKey(provider: String, key: String): VoiceKey =
        VoiceKey.parseOne(send("PUT", "keys/$provider", buildJsonObject { put("key", key) }.toString()), keyProviders)
            ?: throw java.io.IOException("unexpected voice key answer")

    suspend fun testKey(provider: String): VoiceKey =
        VoiceKey.parseOne(send("POST", "keys/$provider/test", ""), keyProviders) ?: throw java.io.IOException("unexpected voice key answer")

    suspend fun removeKey(provider: String) { send("DELETE", "keys/$provider", expect = 204) }

    /** The models and voices each provider offers to read aloud, and the one the person picked. */
    suspend fun speechVoices(): Map<String, SpeechVoiceOffer> =
        SpeechVoices.parse(send("GET", "speech/voices", expect = 200)) ?: throw IOException("unexpected voice choice answer")

    suspend fun saveSpeechVoice(provider: String, choice: SpeechChoice): SpeechChoice =
        SpeechVoices.parseChoice(send("PUT", "speech/voices/$provider", choice.json().toString(), expect = 200))
            ?: throw IOException("unexpected voice choice answer")

    /**
     * The audio of [text] in the provider's voice, made with the person's own key. Kept in memory only.
     * With a [choice], reads in that model and voice without saving it, as the preview does. With a [reserve], the
     * server may use the reserve the person authorized; this app never asks another provider itself.
     */
    suspend fun speech(provider: String, text: String, choice: SpeechChoice? = null, reserve: String? = null): VoiceAudio {
        if (!VoiceCapabilities.originIsSafe(origin)) throw Refused("voice_insecure_server")
        val json = buildJsonObject {
            put("provider", provider); put("text", text)
            if (choice != null) { put("model", choice.model); put("voice", choice.voice) }
            marks(reserve)
        }.toString().toByteArray()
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
        val call = speechClient().newCall(request)
        // Stop cancels the request itself, so the server stops asking the provider.
        return suspendCancellableCoroutine { reading ->
            reading.invokeOnCancellation { call.cancel() }
            call.enqueue(object : Callback {
                override fun onFailure(call: Call, e: IOException) = reading.resumeWithException(e)

                override fun onResponse(call: Call, response: Response) {
                    val audio = runCatching {
                        response.use {
                            if (!it.isSuccessful) throw Refused(refusal(it.body.bytesUpTo(MAX_ANSWER_BYTES).decodeToString()))
                            // Only audio is read with the audio limit; a page or JSON answering 200 is not the server's audio.
                            if (it.body.contentType()?.type != "audio") throw IOException("voice: answer is not audio")
                            VoiceAudio(it.body.bytesUpTo(maxSpeechBytes), reserveUsed(it))
                        }
                    }
                    audio.onSuccess { reading.resume(it) }.onFailure { reading.resumeWithException(it) }
                }
            })
        }
    }

    /**
     * Keeps a place for a live call in this conversation, carried by the server with the person's
     * saved key; the key never comes here. Sent once: each request counts against the hour's calls.
     */
    suspend fun openRelayCall(call: RelayCallRequest): RelayTicket {
        val body = buildJsonObject {
            put("sessionId", call.sessionId); put("provider", liveProvider(call.provider)); put("language", call.language)
            call.model?.let { put("model", it) }
            call.voice?.let { put("voice", it) }
            call.silenceSeconds?.let { put("silenceSeconds", it) }
            if (call.useBotSettings) put("useBotSettings", true)
        }.toString()
        return RelayTicket.parse(send("POST", "relay/calls${teamQuery(call.teamId)}", body, expect = 200)) ?: throw IOException("unexpected live call answer")
    }

    private fun teamQuery(teamId: String?) = teamId?.let { "?teamId=${java.net.URLEncoder.encode(it, "UTF-8")}" }.orEmpty()

    /** The call's socket on this server, with this sign-in and the same checks as every other request. */
    fun relaySocket(id: String, teamId: String?, listener: okhttp3.WebSocketListener): okhttp3.WebSocket {
        if (!VoiceCapabilities.originIsSafe(origin)) throw Refused("voice_insecure_server")
        val request = Request.Builder()
            .url("$origin/$routes/relay/calls/${java.net.URLEncoder.encode(id, "UTF-8")}/socket${teamQuery(teamId)}")
            .header("Authorization", "Bearer $token")
            .header("x-atlas-client", Http.clientHeader())
            .build()
        return client.newBuilder().pingInterval(0, java.util.concurrent.TimeUnit.SECONDS).followRedirects(false).build()
            .newWebSocket(request, listener)
    }

    /** The version of Google's terms for Gemini calls and whether this person accepted it. */
    suspend fun geminiTerms(): GeminiTermsState =
        GeminiTermsState.parse(send("GET", "relay/gemini-terms", expect = 200)) ?: throw IOException("unexpected terms answer")

    /** Records the acceptance of exactly this [version]; a newer one answers `voice_gemini_terms_changed`. */
    suspend fun acceptGeminiTerms(version: Int): GeminiTermsState =
        GeminiTermsState.parse(send("PUT", "relay/gemini-terms", buildJsonObject { put("version", version) }.toString(), expect = 200))
            ?: throw IOException("unexpected terms answer")

    /** Whether this person lets Gemini calls reach their Bot; throws on a server without the choice. */
    suspend fun geminiBot(): GeminiBotChoice =
        GeminiBotChoice.parse(send("GET", "relay/gemini-bot", expect = 200)) ?: throw IOException("unexpected Gemini Bot answer")

    /**
     * Keeps a plain yes or no for the version whose text this app shows; another version is never
     * sent. One that changed on the server answers `voice_gemini_bot_changed`.
     */
    suspend fun chooseGeminiBot(version: Int, allowed: Boolean): GeminiBotChoice {
        if (!GeminiBot.known(version)) throw Refused("voice_relay_upgrade")
        val body = buildJsonObject { put("version", version); put("allowed", allowed) }.toString()
        return GeminiBotChoice.parse(send("PUT", "relay/gemini-bot", body, expect = 200)) ?: throw IOException("unexpected Gemini Bot answer")
    }

    /** The person's live models and the voices a call may use, read with their own key. */
    suspend fun liveOptions(provider: String): LiveCallOptions =
        LiveCallOptions.parse(send("GET", "realtime/${liveProvider(provider)}/options")) ?: throw IOException("unexpected live options answer")

    /** A short sample of a live voice spoken by the picked model, billed to the person's key. Kept in memory only. */
    suspend fun livePreview(provider: String, model: String?, voice: String, language: String, tone: String? = null, pace: String? = null): ByteArray {
        val json = buildJsonObject {
            model?.let { put("model", it) }; put("voice", voice); put("language", language)
            tone?.let { put("tone", it) }; pace?.let { put("pace", it) }
        }.toString()
        return audio("$origin/mexerica-voice/realtime/${liveProvider(provider)}/preview", json, MAX_PREVIEW_BYTES).bytes
    }

    /**
     * The owner's Bot reads [text] with the voice saved in its read-aloud area; the server takes no other choice
     * here. Billed to the owner's own key, sent once. With a [reserve], the revision of its reading area, the server
     * may use the reserve the owner authorized for this Bot.
     */
    suspend fun botSpeech(botId: String, teamId: String, text: String, ifRevision: String, reserve: String? = null): VoiceAudio {
        val json = buildJsonObject {
            put("botId", BotVoiceAreasApi.bot(botId)); put("text", text); put("ifRevision", ifRevision); marks(reserve)
        }.toString()
        return audio("$origin/mexerica-voice/speech?${BotVoiceAreasApi.team(teamId)}", json, maxSpeechBytes)
    }

    /** A fixed short sentence in [language] read with [choice] without saving it, on the person's own key. */
    suspend fun speechPreview(choice: ReadChoice.Cloud, language: String): ByteArray {
        val chosen = BotVoiceCodec.json(ReadAloudValue(true, choice))["choice"]!!
        val json = buildJsonObject { put("choice", chosen); put("language", language) }.toString()
        return audio("$origin/mexerica-voice/speech/preview", json, MAX_PREVIEW_BYTES).bytes
    }

    /** Both marks or none: without them the server never uses a reserve. */
    private fun kotlinx.serialization.json.JsonObjectBuilder.marks(revision: String?) {
        if (revision == null) return
        put("reserveVersion", VoiceReserveOffer.VERSION); put("reserveRevision", revision)
    }

    /** Audio asked for once: no retry, cancelling the wait cancels the request, and only an audio answer counts. */
    private suspend fun audio(url: String, json: String, max: Long): VoiceAudio {
        if (!VoiceCapabilities.originIsSafe(origin)) throw Refused("voice_insecure_server")
        val request = Request.Builder()
            .url(url)
            .post(oneShot(json))
            .header("Authorization", "Bearer $token")
            .header("x-atlas-client", Http.clientHeader())
            .build()
        val call = speechClient().newCall(request)
        return suspendCancellableCoroutine { reading ->
            reading.invokeOnCancellation { call.cancel() }
            call.enqueue(object : Callback {
                override fun onFailure(call: Call, e: IOException) = reading.resumeWithException(e)

                override fun onResponse(call: Call, response: Response) {
                    val audio = runCatching {
                        response.use {
                            if (!it.isSuccessful) throw Refused(refusal(it.body.bytesUpTo(MAX_ANSWER_BYTES).decodeToString()), it.code)
                            if (it.body.contentType()?.type != "audio") throw IOException("voice: answer is not audio")
                            VoiceAudio(it.body.bytesUpTo(max), reserveUsed(it))
                        }
                    }
                    audio.onSuccess { reading.resume(it) }.onFailure { reading.resumeWithException(it) }
                }
            })
        }
    }

    /**
     * A dictation turned into text by the provider the person picked, with their key on the server.
     * The recording goes to this server only over HTTPS or to this device, is sent once and is not kept. With a
     * [reserve], the server may use the reserve the person authorized; this app never sends it anywhere else.
     */
    suspend fun transcribe(provider: String, file: java.io.File, prompt: String, reserve: String? = null): VoiceTranscript {
        if (!VoiceCapabilities.originIsSafe(origin)) throw Refused("voice_insecure_server")
        val form = MultipartBody.Builder().setType(MultipartBody.FORM).addFormDataPart("provider", provider)
        if (prompt.isNotBlank()) form.addFormDataPart("prompt", prompt.trim())
        if (reserve != null) { form.addFormDataPart("reserveVersion", VoiceReserveOffer.VERSION.toString()); form.addFormDataPart("reserveRevision", reserve) }
        form.addFormDataPart("file", "dictation.m4a", file.asRequestBody("audio/mp4".toMediaType()))
        val request = Request.Builder()
            .url("$origin/mexerica-voice/transcription")
            .post(oneShot(form.build()))
            .header("Authorization", "Bearer $token")
            .header("Accept", "application/json")
            .header("x-atlas-client", Http.clientHeader())
            .build()
        val call = speechClient().newCall(request)
        // Discarding the take cancels the upload itself, so the provider is not asked for it.
        return suspendCancellableCoroutine { reading ->
            reading.invokeOnCancellation { call.cancel() }
            call.enqueue(object : Callback {
                override fun onFailure(call: Call, e: IOException) = reading.resumeWithException(e)

                override fun onResponse(call: Call, response: Response) {
                    runCatching {
                        response.use {
                            val text = it.body.bytesUpTo(MAX_ANSWER_BYTES).decodeToString()
                            if (!it.isSuccessful) throw Refused(refusal(text), it.code)
                            VoiceTranscript.parse(text)?.copy(reserveUsed = reserveUsed(it)) ?: throw IOException("unexpected voice transcript")
                        }
                    }.onSuccess { reading.resume(it) }.onFailure { reading.resumeWithException(it) }
                }
            })
        }
    }

    private fun liveProvider(provider: String): String = provider.takeIf(LiveCallChoice.SUPPORTED::contains) ?: throw Refused("not_found", 404)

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

    internal suspend fun send(method: String, path: String, body: String? = null, expect: Int? = null): String = withContext(Dispatchers.IO) {
        if (!body.isNullOrEmpty() && !VoiceCapabilities.originIsSafe(origin)) throw Refused("voice_insecure_server")
        val request = Request.Builder()
            .url("$origin/$routes/$path".trimEnd('/'))
            .method(method, body?.let(::oneShot))
            .header("Authorization", "Bearer $token")
            .header("Accept", "application/json")
            .header("x-atlas-client", Http.clientHeader())
            .build()
        client.newCall(request).execute().use { response ->
            val text = response.body.bytesUpTo(MAX_ANSWER_BYTES).decodeToString()
            if (!response.isSuccessful) throw Refused(refusal(text), response.code)
            // A proxy page answering 200 is not the server's answer: only the status it promises counts.
            if (expect != null && response.code != expect) throw IOException("voice: unexpected HTTP ${response.code}")
            text
        }
    }

    /** Sent once: each check of a key counts against the person's quota, so the HTTP client never resends it. */
    private fun oneShot(text: String): RequestBody = oneShot(text.toRequestBody(Http.jsonMedia))

    private fun oneShot(inner: RequestBody): RequestBody {
        return object : RequestBody() {
            override fun contentType() = inner.contentType()
            override fun contentLength() = inner.contentLength()
            override fun isOneShot() = true
            override fun writeTo(sink: BufferedSink) = inner.writeTo(sink)
        }
    }
}

/** Reads an answer up to [max] bytes and stops there: a declared or actual size above it is refused. */
internal fun okhttp3.ResponseBody.bytesUpTo(max: Long): ByteArray {
    if (contentLength() > max) throw VoiceApi.Refused("voice_audio_too_large")
    val buffer = okio.Buffer()
    val source = source()
    while (source.read(buffer, 64L * 1024) != -1L) {
        if (buffer.size > max) throw VoiceApi.Refused("voice_audio_too_large")
    }
    return buffer.readByteArray()
}
