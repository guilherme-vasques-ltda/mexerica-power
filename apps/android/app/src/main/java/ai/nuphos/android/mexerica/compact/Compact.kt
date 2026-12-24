package ai.nuphos.android.mexerica.compact

import ai.nuphos.android.R
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.ComposerSubmission
import ai.nuphos.android.ui.chat.AgentCommand
import android.content.Context
import android.widget.Toast
import androidx.compose.runtime.mutableStateMapOf
import java.io.IOException
import java.net.URLEncoder
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

/**
 * `/compact` is an action of the app in every chat, never a message, as on Desktop (MEP-1981): the server
 * compacts the AI session behind the chat, and only what it confirms is shown as done.
 */
object Compact {
    /** [Alone] is the command; [Mixed] starts with it but carries more, which would be lost. */
    enum class Command { Alone, Mixed }

    /**
     * What one AI session answered; [title] names its Bot in a group. [renewal] comes with `confirm`: the
     * server's proof of what was asked, sent back as the yes.
     */
    data class Outcome(val title: String?, val result: String, val renewal: String? = null)

    /** Whether the AI of a chat may restart, which nothing undoes; [names] are the Bots of a group. */
    class Question(val names: List<String>, private val said: CompletableDeferred<Boolean>) {
        fun answer(yes: Boolean) { said.complete(yes) }
    }

    /** By chat, so a question that outlives its screen is still there when it opens again. */
    internal val questions = mutableStateMapOf<String, Question>()

    private suspend fun confirm(sessionId: String, names: List<String>): Boolean {
        val said = CompletableDeferred<Boolean>()
        questions[sessionId] = Question(names, said)
        try {
            return said.await()
        } finally {
            questions.remove(sessionId)
        }
    }

    private val command = Regex("""^/compact(?:\s|$)""", RegexOption.IGNORE_CASE)
    private val running = mutableSetOf<String>()

    fun read(text: String, files: Int = 0): Command? {
        val said = text.trim()
        if (!command.containsMatchIn(said)) return null
        return if (said.equals("/compact", ignoreCase = true) && files == 0) Command.Alone else Command.Mixed
    }

    /** The `/` menu with the app's own row first, in place of the agent's command of that name. */
    fun offered(commands: List<AgentCommand>, description: String): List<AgentCommand> =
        listOf(AgentCommand("compact", description)) + commands.filterNot { it.name.equals("compact", ignoreCase = true) }

    fun decode(body: String): List<Outcome> = JsonValue.parse(body.trim())?.get("results")?.arrayValue
        ?.map { Outcome(it["title"]?.stringValue, it["result"]?.stringValue.orEmpty(), it["renewal"]?.stringValue) }
        ?: throw ai.nuphos.android.data.NuphosApi.Failure.InvalidResponse

    fun text(result: String): Int = when (result) {
        "compacted" -> R.string.mexerica_compact_done
        "renewed" -> R.string.mexerica_compact_renewed
        "nothing" -> R.string.mexerica_compact_nothing
        "busy" -> R.string.mexerica_compact_busy
        "offline" -> R.string.mexerica_compact_offline
        "unconfirmed" -> R.string.mexerica_compact_unconfirmed
        else -> R.string.mexerica_compact_failed
    }

    fun reason(error: Exception): Int = when (error) {
        is AgentChatApi.Conflict.Other -> when (error.code) {
            "conversation_not_found" -> R.string.mexerica_compact_nothing
            "compaction_no_session" -> R.string.mexerica_compact_no_ai
            "compaction_not_owner" -> R.string.mexerica_compact_not_owner
            // A server from before this route.
            "route_not_found" -> R.string.mexerica_compact_old_server
            else -> R.string.mexerica_compact_failed
        }
        is IOException -> R.string.mexerica_compact_connection
        else -> R.string.mexerica_compact_failed
    }

    internal fun body(renew: List<String>): JsonValue =
        if (renew.isEmpty()) JsonValue.obj() else JsonValue.obj("renew" to JsonValue.Arr(renew.map { JsonValue.Str(it) }))

    private suspend fun request(token: String, teamId: String, sessionId: String, renew: List<String>): List<Outcome> {
        val id = URLEncoder.encode(sessionId, "UTF-8").replace("+", "%20")
        // The server writes a blank every few seconds while the AI writes its summary.
        return decode(AgentChatApi.send("POST", "agent/conversations/$id/compact", token, listOf("teamId" to teamId),
            body(renew), encodedPath = true, timeoutSeconds = 60))
    }

    /**
     * Around a composer's send: true when the command ran, false when it was refused and the text stays.
     * Without a [sessionId] the conversation is still to start.
     */
    fun send(
        submission: ComposerSubmission,
        scope: CoroutineScope,
        token: String,
        teamId: String?,
        sessionId: String?,
        say: (Int, String?) -> Unit,
        ask: suspend (String, String, String, List<String>) -> List<Outcome> = ::request,
        send: (ComposerSubmission) -> Boolean,
    ): Boolean {
        when (read(submission.text, submission.attachments.size)) {
            null -> return send(submission)
            Command.Mixed -> {
                say(R.string.mexerica_compact_alone, null)
                return false
            }
            Command.Alone -> Unit
        }
        if (sessionId == null || teamId == null) {
            say(R.string.mexerica_compact_nothing, null)
            return true
        }
        say(R.string.mexerica_compact_running, null)
        if (!running.add(sessionId)) return true
        scope.launch {
            try {
                var outcomes = ask(token, teamId, sessionId, emptyList())
                val group = outcomes.size > 1
                // Asked again when the session changed, or the answer took too long.
                while (true) {
                    val (asking, done) = outcomes.partition { it.result == "confirm" }
                    done.forEach { say(text(it.result), it.title?.takeIf { group }) }
                    if (asking.isEmpty()) break
                    if (!confirm(sessionId, if (group) asking.mapNotNull { it.title } else emptyList())) {
                        say(R.string.mexerica_compact_unchanged, null)
                        break
                    }
                    outcomes = ask(token, teamId, sessionId, asking.mapNotNull { it.renewal })
                }
            } catch (failure: Exception) {
                if (failure is CancellationException) throw failure
                say(reason(failure), null)
            } finally {
                running.remove(sessionId)
            }
        }
        return true
    }

    /** Shows [text] for a moment, after the Bot's [name] when a group has more than one. */
    fun toast(context: Context): (Int, String?) -> Unit = { text, name ->
        val said = context.getString(text)
        Toast.makeText(context, if (name == null) said else "$name: $said", Toast.LENGTH_LONG).show()
    }
}
