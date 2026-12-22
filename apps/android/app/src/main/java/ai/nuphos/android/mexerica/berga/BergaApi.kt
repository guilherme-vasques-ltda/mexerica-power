package ai.nuphos.android.mexerica.berga

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue

/** The Berga routes the phone uses. An interface so the state and its tests share one shape. */
interface BergaSource {
    suspend fun supported(): Boolean
    suspend fun waiting(cursor: String? = null): BergaWaiting
    suspend fun change(request: BergaRequest, action: BergaAction): Boolean
    /** The person's private Berga conversation, made on the first open. */
    suspend fun openChat(locale: String): String
    suspend fun answer(proposalId: String, accept: Boolean): String?
}

/** `/teams/:teamId/berga`, the same routes Desktop uses, over the app's own transport. */
class BergaApi(
    private val teamId: String,
    private val http: suspend (method: String, path: String, body: JsonValue?, query: List<Pair<String, String>>) -> String,
) : BergaSource {
    constructor(token: String, teamId: String) : this(teamId, { method, path, body, query ->
        AgentChatApi.send(method, path, token, body = body, query = query)
    })

    private val base get() = "teams/${java.net.URLEncoder.encode(teamId, "UTF-8")}/berga"
    private var allowPause = false

    private suspend fun json(method: String, path: String, body: JsonValue? = null, cursor: String? = null): JsonValue? =
        http(method, "$base/$path", body, listOfNotNull(cursor?.let { "cursor" to it }))
            .let { if (it.isBlank()) null else JsonValue.parse(it) }

    override suspend fun supported(): Boolean {
        val reply = json("GET", "capabilities")
        val enabled = BergaContract.supported(reply)
        allowPause = enabled && reply?.get("requestPause")?.numberValue == 1.0
        return enabled
    }

    override suspend fun waiting(cursor: String?): BergaWaiting =
        BergaContract.parseTower(json("GET", "tower", cursor = cursor), allowPause)

    override suspend fun change(request: BergaRequest, action: BergaAction): Boolean {
        require(allowPause && BergaContract.validId(request.id) && request.allows(action))
        val body = if (action == BergaAction.Stop) JsonValue.obj()
            else JsonValue.obj("expectedRevision" to JsonValue.Number(request.revision.toDouble()))
        val response = requireNotNull(json("POST", "requests/${request.id}/${action.path}", body))
        require(response["id"]?.stringValue == request.id)
        val state = response[if (action == BergaAction.Stop) "status" else "state"]?.stringValue
        return requireNotNull(state) != "no_slot"
    }

    override suspend fun openChat(locale: String): String =
        BergaContract.parseChat(json("POST", "chat", JsonValue.obj("locale" to JsonValue.Str(locale.take(35)))))

    override suspend fun answer(proposalId: String, accept: Boolean): String? {
        require(BergaContract.validId(proposalId)) { "Invalid id" }
        val path = "proposals/$proposalId/answer"
        return BergaContract.parseAnswer(json("POST", path, JsonValue.obj("accept" to JsonValue.Bool(accept))))
    }
}
