package ai.nuphos.android.mexerica.actalone

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import java.time.Instant

/** `Changed`: something else changed it since, so nothing was touched. `Gone`: no longer kept. */
enum class ActionState { Done, Undone, Changed, Gone }

interface ActAloneSource {
    suspend fun offered(): Boolean
    suspend fun settings(): AloneSettings
    suspend fun turnOff(off: Boolean): AloneSettings
    suspend fun askFirst(kind: AloneKind, ask: Boolean): AloneSettings
    suspend fun state(id: String): ActionState
    suspend fun undo(id: String): ActionState
    suspend fun changes(since: Instant, cursor: String? = null): AlonePage
}

/** `/teams/:teamId/berga`, the same routes Desktop uses, over the app's own transport. */
class ActAloneApi(
    private val teamId: String,
    private val http: suspend (method: String, path: String, body: JsonValue?, query: List<Pair<String, String>>) -> String,
) : ActAloneSource {
    constructor(token: String, teamId: String) : this(teamId, { method, path, body, query ->
        AgentChatApi.send(method, path, token, body = body, query = query)
    })

    private suspend fun json(method: String, path: String, body: JsonValue? = null, query: List<Pair<String, String>> = emptyList()): JsonValue? =
        http(method, "teams/${java.net.URLEncoder.encode(teamId, "UTF-8")}/berga/$path", body, query)
            .let { if (it.isBlank()) null else JsonValue.parse(it) }

    override suspend fun offered(): Boolean = ActAloneContract.offered(json("GET", "capabilities"))

    override suspend fun settings(): AloneSettings = ActAloneContract.settings(json("GET", "alone"))

    override suspend fun turnOff(off: Boolean): AloneSettings =
        ActAloneContract.settings(json("PUT", "alone", JsonValue.obj("off" to JsonValue.Bool(off))))

    override suspend fun askFirst(kind: AloneKind, ask: Boolean): AloneSettings =
        ActAloneContract.settings(json("PUT", "alone", JsonValue.obj("kind" to JsonValue.Str(kind.raw), "ask" to JsonValue.Bool(ask))))

    override suspend fun state(id: String): ActionState = answered(404 to ActionState.Gone) {
        if (json("GET", action(id))?.get("state")?.stringValue == "undone") ActionState.Undone else ActionState.Done
    }

    override suspend fun undo(id: String): ActionState = answered(404 to ActionState.Gone, 409 to ActionState.Changed) {
        json("POST", "${action(id)}/undo", JsonValue.obj())
        ActionState.Undone
    }

    override suspend fun changes(since: Instant, cursor: String?): AlonePage = ActAloneContract.page(
        json("GET", "history", query = listOfNotNull("since" to since.toString(), "kind" to ActAloneContract.CHANGE, cursor?.let { "cursor" to it })),
    )

    private fun action(id: String): String {
        require(ActAloneContract.validId(id)) { "Invalid id" }
        return "actions/$id"
    }

    private suspend fun answered(vararg known: Pair<Int, ActionState>, call: suspend () -> ActionState): ActionState = try {
        call()
    } catch (e: AgentChatApi.Conflict.Other) {
        known.toMap()[e.status] ?: throw e
    }
}
