package ai.nuphos.android.mexerica.berga

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import kotlinx.coroutines.CancellationException

/** The Berga routes the phone uses. An interface so the state and its tests share one shape. */
interface BergaSource {
    suspend fun supported(): Boolean
    suspend fun waiting(): BergaWaiting
    /** The person's private Berga conversation, made on the first open. */
    suspend fun openChat(locale: String): String
    suspend fun answer(proposalId: String, accept: Boolean): String?
}

/** `/teams/:teamId/berga`, the same routes Desktop uses, over the app's own transport. */
class BergaApi(
    private val teamId: String,
    private val http: suspend (method: String, path: String, body: JsonValue?) -> String,
) : BergaSource {
    constructor(token: String, teamId: String) : this(teamId, { method, path, body -> AgentChatApi.send(method, path, token, body = body) })

    private val base get() = "teams/${java.net.URLEncoder.encode(teamId, "UTF-8")}/berga"

    private suspend fun json(method: String, path: String, body: JsonValue? = null): JsonValue? =
        http(method, "$base/$path", body).let { if (it.isBlank()) null else JsonValue.parse(it) }

    /** Any failure, a 404 from an older server included, hides Berga. */
    override suspend fun supported(): Boolean = try {
        BergaContract.supported(json("GET", "capabilities"))
    } catch (e: CancellationException) { throw e } catch (e: Exception) { false }

    override suspend fun waiting(): BergaWaiting = BergaContract.parseTower(json("GET", "tower"))

    override suspend fun openChat(locale: String): String =
        BergaContract.parseChat(json("POST", "chat", JsonValue.obj("locale" to JsonValue.Str(locale.take(35)))))

    override suspend fun answer(proposalId: String, accept: Boolean): String? {
        require(BergaContract.validId(proposalId)) { "Invalid id" }
        val path = "proposals/$proposalId/answer"
        return BergaContract.parseAnswer(json("POST", path, JsonValue.obj("accept" to JsonValue.Bool(accept))))
    }
}
