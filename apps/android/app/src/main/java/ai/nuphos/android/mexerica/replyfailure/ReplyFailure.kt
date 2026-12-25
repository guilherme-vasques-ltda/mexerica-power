package ai.nuphos.android.mexerica.replyfailure

import ai.nuphos.android.R
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.Words
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async

/**
 * A bot that could not reply in a chat (MEP-430). The server keeps the reason; the app says it in
 * the person's language. Only a server that announces `channelReplyFailures` is asked for it.
 */
object ReplyFailure {
    const val KIND = "agent_reply_failed"
    const val ASK = "replyFailures"

    /** The words for a reason; one the app does not know reads as `unknown`. */
    fun text(reason: String?): Int = when (reason) {
        "tools" -> R.string.reply_failed_tools
        "offline" -> R.string.reply_failed_offline
        "auth" -> R.string.reply_failed_auth
        "usage" -> R.string.reply_failed_usage
        "timeout" -> R.string.reply_failed_timeout
        "opencode_config" -> R.string.reply_failed_opencode_config
        "no_model" -> R.string.reply_failed_no_model
        "chat_model_incompatible" -> R.string.reply_failed_chat_model_incompatible
        else -> R.string.reply_failed_unknown
    }

    /**
     * The Bot's own chat gets the runtime's English error instead of a reason code. The one the app can name,
     * the same Desktop and the server look for, reads in the person's language; any other is null (MEP-511).
     */
    fun noModelWords(error: String?): String? =
        if (error != null && NO_MODEL.containsMatchIn(error)) Words(R.string.reply_failed_no_model) else null

    private val NO_MODEL = Regex("no model chosen: connect an ai or choose a model", RegexOption.IGNORE_CASE)

    /**
     * The servers that announced it, so opening another chat goes straight to its messages. Only a yes is kept, for
     * five minutes; a no is read again by the next chat, and a failure is not an answer.
     */
    class Servers(
        private val clock: () -> Long = System::currentTimeMillis,
        private val scope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.IO),
    ) {
        private val announced = mutableMapOf<String, Long>()
        private val asking = mutableMapOf<String, Deferred<Boolean>>()

        /** Takes the answer [server] just gave, here or to another part of the app. */
        @Synchronized fun learn(server: String, answer: String): Boolean {
            val offered = JsonValue.parse(answer)?.get("channelReplyFailures")?.boolValue == true
            if (offered) announced[server] = clock() else announced.remove(server)
            return offered
        }

        /** Whether [server] announces it; throws when it did not say. */
        suspend fun announces(server: String, call: suspend () -> String): Boolean {
            val (answer, mine) = ask(server, call) ?: return true
            return try {
                answer.await()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                // Another chat's request failed, maybe under a sign-in that ended: this chat asks for itself.
                if (mine) throw e
                (ask(server, call) ?: return true).first.await()
            }
        }

        /** The request on its way, or a new one and true; null for a kept yes. It runs on when the chat that sent it closes. */
        @Synchronized private fun ask(server: String, call: suspend () -> String): Pair<Deferred<Boolean>, Boolean>? {
            announced[server]?.let { if (clock() - it in 0 until TTL_MILLIS) return null }
            asking[server]?.takeIf { it.isActive }?.let { return it to false }
            val request = scope.async {
                try {
                    learn(server, call())
                } catch (e: AgentChatApi.Conflict.Other) {
                    // An older server has no such route: that is a final answer.
                    if (e.status == 404) false else throw e
                }
            }
            asking[server] = request
            return request to true
        }

        companion object { const val TTL_MILLIS = 5 * 60 * 1000L }
    }

    /** For reply failures only: what else a server announces is never read from here. */
    val servers = Servers()

    /** What a chat read adds to its query: nothing unless the server announced the feature. A chat asks once. */
    class Ask(private val server: String = "", private val servers: Servers = Servers(), private val call: suspend () -> String) {
        private var offered: Boolean? = null

        suspend fun query(): List<Pair<String, String>> {
            val known = offered ?: try {
                servers.announces(server, call).also { offered = it }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                // No answer: asked again at the next read.
                false
            }
            return if (known) listOf(ASK to "include") else emptyList()
        }
    }
}
