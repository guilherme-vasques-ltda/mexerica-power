// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.data

import ai.nuphos.android.model.TeamInvitation
import ai.nuphos.android.model.TeamInvitationsEnvelope

private typealias Send = suspend (String, String, String, List<Pair<String, String>>, JsonValue?) -> String

/** What the person invited does with their own invitations. */
interface InvitationsTransport {
    /** The invitations still waiting for an answer, newest first. */
    suspend fun pending(): List<TeamInvitation>
    /** True if the account was already in the team. */
    suspend fun accept(id: String): Boolean
    suspend fun reject(id: String)
}

/** `GET /invitations` and `POST /invitations/:id/accept|reject`, with the account token. */
class InvitationsApi(
    private val token: String,
    private val send: Send = AgentChatApi::send,
) : InvitationsTransport {
    override suspend fun pending() = pendingInvitationPages { query ->
        val raw = send("GET", "invitations", token, query, null)
        runCatching { Http.json.decodeFromString<TeamInvitationsEnvelope>(raw) }
            .getOrElse { throw NuphosApi.Failure.InvalidResponse }
    }

    override suspend fun accept(id: String): Boolean {
        val response = send("POST", "invitations/$id/accept", token, emptyList(), null)
        return JsonValue.parse(response)?.get("invitation")?.get("alreadyMember")?.boolValue == true
    }

    override suspend fun reject(id: String) {
        send("POST", "invitations/$id/reject", token, emptyList(), null)
    }
}

/** Older servers return a single page with answered rows. Never return half a list on failure. */
internal suspend fun pendingInvitationPages(page: suspend (List<Pair<String, String>>) -> TeamInvitationsEnvelope): List<TeamInvitation> {
    val rows = mutableListOf<TeamInvitation>()
    val seen = mutableSetOf<String>()
    var cursor: String? = null
    do {
        val query = mutableListOf("pending" to "true")
        cursor?.let { query += "cursor" to it }
        val envelope = page(query)
        rows += envelope.invitations.filter { it.isPending }
        cursor = envelope.nextCursor?.takeIf { it.isNotBlank() }
        if (cursor != null && !seen.add(cursor)) throw NuphosApi.Failure.InvalidResponse
    } while (cursor != null)
    return rows.distinctBy { it.id }
}
