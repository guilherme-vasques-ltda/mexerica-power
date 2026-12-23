package ai.nuphos.android.mexerica.questionexplain

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import kotlinx.serialization.Serializable

/**
 * The plainer words a person asked for on a question card (MEP-1740). It is never an answer: the
 * question stays open with the same options, whatever it says.
 */
@Serializable
data class QuestionExplanation(
    /** `available`, `pending` or `used` from the server; [FAILED] only here, when it could not be asked. */
    val status: String = "",
    val text: String? = null,
) {
    val pending: Boolean get() = status == PENDING
    val failed: Boolean get() = status == FAILED
    /** A status this app does not know offers nothing to tap. */
    val askable: Boolean get() = status == "available" || failed

    companion object {
        const val PENDING = "pending"
        const val FAILED = "failed"
    }
}

object QuestionExplainApi {
    /**
     * `POST …/decisions/:requestId/explain`: asks the Bot for an open question in other words. It
     * sends no answer, and a second one while the first is on its way does nothing.
     */
    suspend fun ask(token: String, teamId: String, sessionId: String, requestId: String) {
        AgentChatApi.send("POST",
            "agent/conversations/${android.net.Uri.encode(sessionId)}/decisions/${android.net.Uri.encode(requestId)}/explain",
            token, query = listOf("teamId" to teamId), body = JsonValue.Obj(emptyMap()))
    }
}
