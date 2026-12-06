package ai.nuphos.android.mexerica

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import kotlinx.coroutines.CancellationException

/**
 * Team connections and share requests (MEP-96), the routes Desktop's `composio-team.ts` calls. A refusal is thrown as
 * [AgentChatApi.Conflict.Other] with the server's code; a server or team without them reads as null.
 */
class TeamApi(
    private val http: suspend (method: String, path: String, query: List<Pair<String, String>>, body: JsonValue?) -> String,
) {
    constructor(token: String) : this({ method, path, query, body -> AgentChatApi.send(method, path, token, query, body) })

    private suspend fun json(method: String, path: String, body: JsonValue? = null) =
        http(method, path, emptyList(), body).let { if (it.isBlank()) JsonValue.Null else JsonValue.parse(it) }

    private suspend fun <T> unlessUnavailable(read: suspend () -> T?): T? = try {
        read()
    } catch (e: CancellationException) { throw e } catch (e: Exception) {
        if ((e as? AgentChatApi.Conflict.Other)?.code in TeamContract.UNAVAILABLE) null else throw e
    }

    private fun base(teamId: String) = "teams/${segment(teamId)}/composio-connections/team"

    suspend fun connections(teamId: String): List<TeamConnection>? =
        unlessUnavailable { TeamContract.parseConnections(json("GET", base(teamId))) }

    /** Saved against the revision the screen read; a list changed since is refused (409 `composio_team_list_changed`). */
    suspend fun setMembers(teamId: String, id: String, members: List<String>, listRevision: Long) {
        json("PATCH", "${base(teamId)}/${segment(id)}/members", JsonValue.obj(
            "memberAllowList" to JsonValue.Arr(members.map(JsonValue::Str)),
            "listRevision" to JsonValue.Number(listRevision.toDouble()),
        ))
    }

    suspend fun remove(teamId: String, id: String) { json("DELETE", "${base(teamId)}/${segment(id)}") }

    suspend fun requests(teamId: String): List<ShareRequest>? =
        unlessUnavailable { TeamContract.parseRequests(json("GET", "${base(teamId)}/requests")) }

    suspend fun requestShare(teamId: String, id: String) {
        json("POST", "${base(teamId)}/requests", JsonValue.obj("id" to JsonValue.Str(id)))
    }

    suspend fun approve(teamId: String, connectionId: String, revision: Long, name: String?) {
        json("POST", "${base(teamId)}/requests/${segment(connectionId)}/approve", JsonValue.Obj(buildMap {
            put("revision", JsonValue.Number(revision.toDouble()))
            if (name != null) put("name", JsonValue.Str(name))
        }))
    }

    /** An administrator refuses a request, or its owner withdraws it. */
    suspend fun decline(teamId: String, connectionId: String) { json("DELETE", "${base(teamId)}/requests/${segment(connectionId)}") }

    /** Back to its owner's private connections. */
    suspend fun makePrivate(teamId: String, connectionId: String) { json("POST", "${base(teamId)}/requests/${segment(connectionId)}/unshare") }

    private fun segment(value: String): String {
        require(value.isNotEmpty() && '/' !in value)
        return value
    }
}
