package ai.nuphos.android.mexerica

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.Http
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.NuphosApi
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.suspendCancellableCoroutine
import okhttp3.Call
import okhttp3.Callback
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.Request
import okhttp3.Response
import java.io.IOException
import okhttp3.RequestBody.Companion.toRequestBody
import java.util.Locale

/**
 * How a decision ended: the proposal the server answered with, why the server refused it, or no answer
 * that tells (offline, a timeout, a server error, any answer but 200 with a proposal): then it must be read again.
 */
sealed class ChatSettingsDecided {
    data class Saved(val proposal: SettingProposal) : ChatSettingsDecided()
    data class Refused(val error: ChatSettingsDecisionError) : ChatSettingsDecided()
    data object Unknown : ChatSettingsDecided()
}

/**
 * The calls the settings card makes, the routes Desktop's main process calls (`electron/mexerica/chat-settings.ts`),
 * with the app's sign-in session and language. A refusal comes back as [AgentChatApi.Conflict.Other] with the server's code.
 */
class ChatSettingsApi(
    private val http: suspend (method: String, path: String, body: JsonValue?) -> String,
) {
    constructor(token: String) : this({ method, path, body -> send(token, method, path, body) })

    private suspend fun json(method: String, path: String, body: JsonValue? = null) =
        http(method, path, body).let { if (it.isBlank()) JsonValue.Null else JsonValue.parse(it) }

    /** The card's version; an older server, a refusal or an answer of any other shape is 0. A network failure throws. */
    suspend fun capabilities(): Int = try {
        ChatSettingsContract.parseCapabilities(json("GET", "mexerica-settings/capabilities"))
    } catch (e: AgentChatApi.Conflict) { 0 } catch (e: IllegalArgumentException) { 0 }

    suspend fun proposal(id: String): SettingProposal =
        ChatSettingsContract.parseProposal(json("GET", "mexerica-settings/proposals/${segment(id)}"))

    /** Authorizes or refuses; the change runs on the server, with this person's session. */
    suspend fun decide(id: String, approve: Boolean, sessionId: String, requestId: String): ChatSettingsDecided = try {
        val body = JsonValue.obj("sessionId" to JsonValue.Str(sessionId), "requestId" to JsonValue.Str(requestId))
        val path = "mexerica-settings/proposals/${segment(id)}/${if (approve) "approve" else "refuse"}"
        ChatSettingsDecided.Saved(ChatSettingsContract.parseProposal(json("POST", path, body)))
    } catch (e: CancellationException) { throw e } catch (e: AgentChatApi.Conflict.Other) {
        if ((e.status ?: 500) >= 500) ChatSettingsDecided.Unknown
        else ChatSettingsDecided.Refused(ChatSettingsContract.decisionError(e.code, e.status))
    } catch (e: NuphosApi.Failure.Unauthorized) {
        ChatSettingsDecided.Refused(ChatSettingsDecisionError.NotAllowed)
    } catch (e: Exception) {
        ChatSettingsDecided.Unknown
    }

    private fun segment(value: String): String {
        require(value.isNotEmpty() && '/' !in value)
        return value
    }

    /** An answer other than 200, even another 2xx such as 202, is no proposal: the change is not known to be done. */
    class NotConfirmed(val status: Int) : java.io.IOException("Settings answer $status")

    companion object {
        /** The body of a 200; any other answer throws, a refusal with the server's code. */
        fun accept(status: Int, text: String): String = when {
            status == 200 -> text
            status == 401 -> throw NuphosApi.Failure.Unauthorized
            status in 200..299 -> throw NotConfirmed(status)
            else -> throw AgentChatApi.conflict(status, text)
        }

        /** Runs [call] and answers as [accept]; the coroutine cancelled cancels the call, so a left card holds no request. */
        internal suspend fun await(call: Call): String = suspendCancellableCoroutine { continuation ->
            continuation.invokeOnCancellation { call.cancel() }
            call.enqueue(object : Callback {
                override fun onFailure(call: Call, e: IOException) {
                    continuation.resumeWith(Result.failure(e))
                }

                override fun onResponse(call: Call, response: Response) {
                    continuation.resumeWith(runCatching { response.use { accept(it.code, it.body.string()) } })
                }
            })
        }

        private suspend fun send(token: String, method: String, path: String, body: JsonValue?): String {
            val url = NuphosApi.baseUrl(token).toHttpUrl().newBuilder().addPathSegments(path).build()
            val payload = body?.let { Http.json.encodeToString(JsonValue.serializer(), it).toRequestBody(Http.jsonMedia) }
            val request = Request.Builder().url(url)
                .header("Authorization", "Bearer $token")
                .header("Accept", "application/json")
                .header("x-atlas-client", Http.clientHeader())
                .header("x-atlas-locale", Locale.getDefault().toLanguageTag())
                .method(method, if (method == "GET") null else (payload ?: "".toRequestBody(null)))
                .build()
            return await(Http.client.newCall(request))
        }
    }
}
