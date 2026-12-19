package ai.nuphos.android.mexerica.officialmcp

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.NuphosApi

/**
 * The person's own sign-ins to the official MCP servers (MEP-1032), on the team's `official-mcp` routes. The app
 * sends the sign-in's instance proof and our one-time code; no provider token ever reaches it.
 */
class OfficialMcpApi(
    private val http: suspend (method: String, path: String, query: List<Pair<String, String>>, body: JsonValue?) -> String,
) {
    constructor(token: String) : this({ method, path, query, body -> AgentChatApi.send(method, path, token, query, body) })

    private suspend fun json(method: String, path: String, body: JsonValue? = null) =
        http(method, path, emptyList(), body).let { if (it.isBlank()) JsonValue.Null else JsonValue.parse(it) }

    private fun base(teamId: String) = "teams/${segment(teamId)}/official-mcp"

    /** Null on a server without the routes (404): the cards stay hidden there. */
    suspend fun list(teamId: String): List<OfficialMcpProvider>? = try {
        OfficialMcpContract.parseList(json("GET", base(teamId)))
    } catch (e: AgentChatApi.Conflict.Other) {
        if (e.status == 404) null else throw e
    }

    /** The provider's sign-in page; refused when it is not on the provider's own host. */
    suspend fun start(teamId: String, provider: String, initiator: String, acceptBroad: Boolean): String {
        val started = json("POST", "${base(teamId)}/${segment(provider)}/start", JsonValue.Obj(buildMap {
            put("initiator", JsonValue.Str(initiator))
            if (acceptBroad) put("acceptBroad", JsonValue.Bool(true))
        }))
        return started?.get("authorizeUrl")?.stringValue?.takeIf { OfficialMcpContract.isAuthorizeLink(provider, it) }
            ?: throw NuphosApi.Failure.InvalidResponse
    }

    suspend fun complete(teamId: String, provider: String, state: String, code: String, initiator: String): OfficialMcpConnection =
        OfficialMcpContract.parseConnection(json("POST", "${base(teamId)}/${segment(provider)}/complete", JsonValue.obj(
            "state" to JsonValue.Str(state), "code" to JsonValue.Str(code), "initiator" to JsonValue.Str(initiator),
        ))) ?: throw NuphosApi.Failure.InvalidResponse

    /** False when the provider could not revoke the access: the person is told to revoke it on the provider's site too. */
    suspend fun disconnect(teamId: String, provider: String): Boolean =
        json("DELETE", "${base(teamId)}/${segment(provider)}")?.get("revoked")?.boolValue ?: throw NuphosApi.Failure.InvalidResponse

    private fun segment(value: String): String {
        require(value.isNotEmpty() && '/' !in value)
        return value
    }
}
