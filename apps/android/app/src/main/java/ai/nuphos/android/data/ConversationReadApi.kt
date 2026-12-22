// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.data

import ai.nuphos.android.session.HistoryStatus

object ConversationReadApi {
    data class State(val activitySeq: Long, val readSeq: Long, val unread: Boolean, val markVersion: Long = 0)
    /** [markVersion]: the unread mark this device knew of; the server keeps a newer one. */
    fun payload(teamId: String, seq: Long, markVersion: Long? = null): JsonValue {
        require(teamId.isNotBlank() && seq in 0..9007199254740991L)
        val mark = markVersion?.let { arrayOf("markVersion" to JsonValue.Number(it.toDouble())) }.orEmpty()
        return JsonValue.obj("teamId" to JsonValue.Str(teamId), "seq" to JsonValue.Number(seq.toDouble()), *mark)
    }
    suspend fun mark(token: String, teamId: String, sessionId: String, seq: Long, markVersion: Long): State {
        val json = JsonValue.parse(AgentChatApi.send("POST", "agent/conversations/${android.net.Uri.encode(sessionId)}/read", token, body = payload(teamId, seq, markVersion)))
        val activity = HistoryStatus.sequence(json?.get("activitySeq")) ?: throw NuphosApi.Failure.InvalidResponse
        val read = HistoryStatus.sequence(json?.get("readSeq")) ?: throw NuphosApi.Failure.InvalidResponse
        val unread = json?.get("unread")?.boolValue ?: throw NuphosApi.Failure.InvalidResponse
        if (read > activity || unread != (activity > read)) throw NuphosApi.Failure.InvalidResponse
        return State(activity, read, unread, HistoryStatus.sequence(json?.get("readMarkVersion")) ?: 0)
    }
}
