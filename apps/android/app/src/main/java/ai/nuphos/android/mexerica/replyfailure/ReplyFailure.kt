package ai.nuphos.android.mexerica.replyfailure

import ai.nuphos.android.R
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.Words
import kotlinx.coroutines.CancellationException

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

    /** What a chat read adds to its query: nothing unless the server announced the feature. */
    class Ask(private val call: suspend () -> String) {
        private var offered: Boolean? = null

        suspend fun query(): List<Pair<String, String>> {
            val known = offered ?: try {
                (JsonValue.parse(call())?.get("channelReplyFailures")?.boolValue == true).also { offered = it }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                // An older server has no such route: that is a final answer. Any other failure is asked again.
                false.also { if ((e as? AgentChatApi.Conflict.Other)?.status == 404) offered = false }
            }
            return if (known) listOf(ASK to "include") else emptyList()
        }
    }
}
