package ai.nuphos.android.mexerica.tasks

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.Http
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.AgentConversationsPage
import java.net.URLEncoder
import kotlinx.serialization.Serializable

@Serializable
data class TaskCompletionPreference(val automaticTaskCompletion: Boolean? = null) {
    val supported: Boolean get() = automaticTaskCompletion != null
}

@Serializable
data class TaskCompletionLifecycle(
    val settledAt: String? = null,
    val automaticCompletion: AutomaticCompletion? = null,
) {
    @Serializable
    data class AutomaticCompletion(val completedAt: String? = null, val never: Boolean)
}

sealed interface TaskCompletionAction {
    data class Undo(val completedAt: String) : TaskCompletionAction
    data object Never : TaskCompletionAction
    data object Allow : TaskCompletionAction

    fun body(): JsonValue = when (this) {
        is Undo -> JsonValue.obj("automaticCompletion" to JsonValue.Str("undo"), "completedAt" to JsonValue.Str(completedAt))
        Never -> JsonValue.obj("automaticCompletion" to JsonValue.Str("never"))
        Allow -> JsonValue.obj("automaticCompletion" to JsonValue.Str("allow"))
    }
}

internal typealias TaskCompletionSend = suspend (String, String, String, List<Pair<String, String>>, JsonValue?) -> String

object TaskCompletionApi {
    enum class Filter(val value: String) { ACTIVE("active"), SETTLED("settled"), SNOOZED("snoozed") }

    private val sendRequest: TaskCompletionSend = { method, path, token, query, body ->
        AgentChatApi.send(method, path, token, query, body, encodedPath = true)
    }

    @Serializable
    private data class Envelope(val lifecycle: TaskCompletionLifecycle)

    suspend fun preference(token: String,
        send: TaskCompletionSend = sendRequest,
    ): TaskCompletionPreference = Http.json.decodeFromString(
        send("GET", "auth/me", token, listOf("taskCompletion" to "true"), null),
    )

    suspend fun setEnabled(token: String, enabled: Boolean,
        send: TaskCompletionSend = sendRequest,
    ): TaskCompletionPreference {
        val current = preference(token, send)
        if (!current.supported) return current
        return Http.json.decodeFromString(send("PATCH", "auth/me", token, emptyList(),
            JsonValue.obj("automaticTaskCompletion" to JsonValue.Bool(enabled))))
    }

    suspend fun lifecycle(token: String, teamId: String, sessionId: String,
        action: TaskCompletionAction? = null, send: TaskCompletionSend = sendRequest,
    ): TaskCompletionLifecycle? {
        if (!preference(token, send).supported) return null
        val id = URLEncoder.encode(sessionId, "UTF-8").replace("+", "%20")
        return Http.json.decodeFromString<Envelope>(send(if (action == null) "GET" else "PUT",
            "agent/conversations/$id/lifecycle", token, listOf("teamId" to teamId, "taskCompletion" to "true"),
            action?.body())).lifecycle
    }

    suspend fun conversations(token: String, teamId: String, scope: String, filter: Filter, cursor: String? = null,
        send: TaskCompletionSend = sendRequest,
    ): AgentConversationsPage? {
        if (!preference(token, send).supported) return null
        val query = listOf("teamId" to teamId, "scope" to scope, "archived" to "exclude",
            "lifecycle" to filter.value, "taskCompletion" to "true") +
            listOfNotNull(cursor?.let { "cursor" to it })
        return Http.json.decodeFromString(send("GET", "agent/conversations", token, query, null))
    }
}
