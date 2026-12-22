package ai.nuphos.android.mexerica.berga

import ai.nuphos.android.data.JsonValue

/** A proposal from Berga that waits on the person: a new specialist, or a handoff between Bots. */
data class BergaProposal(
    val id: String,
    /** The Bot suggested, or the one the handoff goes to. */
    val name: String,
    /** What it would do, or what the handoff asks. */
    val role: String,
    val handoff: Boolean,
    val originSessionId: String?,
)

/** Work that needs the person (an open question), and the conversation that shows it. */
data class BergaAttention(val key: String, val title: String, val sessionId: String, val pagedItem: Boolean = false)

/** What the Bots list shows of Berga: the proposals to answer and the work that needs the person. */
data class BergaWaiting(val proposals: List<BergaProposal>, val attention: List<BergaAttention>,
                        val requests: List<BergaRequest> = emptyList(), val nextCursor: String? = null) {
    val hasMore: Boolean get() = nextCursor != null
    /** The count Desktop's Berga row shows: proposals, plus work and requests that need the person. */
    val count: Int get() = proposals.size + attention.size
    val hasContent: Boolean get() = count > 0 || requests.isNotEmpty()

    fun appending(page: BergaWaiting): BergaWaiting {
        require(page.nextCursor != nextCursor)
        val current = page.attention.mapTo(mutableSetOf()) { it.key }
        val tasks = attention.filter { it.pagedItem && it.key !in current }
        return page.copy(attention = tasks + page.attention)
    }

    companion object {
        val None = BergaWaiting(emptyList(), emptyList())
    }
}

/**
 * The wire shapes of `/teams/:teamId/berga` the phone reads, as Desktop's `contract.ts` parses them:
 * a row without its id is dropped, never guessed, and an unknown field is ignored.
 */
object BergaContract {
    private val id = Regex("^[\\w.:-]{1,128}$")

    /** Berga shows only on a server that announces version 1; an older one announces nothing. */
    fun supported(json: JsonValue?): Boolean = json?.get("berga")?.numberValue == 1.0

    fun validId(value: String?): Boolean = value != null && id.matches(value)

    private fun JsonValue.text(key: String): String? = this[key]?.stringValue?.takeIf { it.isNotEmpty() }

    fun parseTower(json: JsonValue?, allowPause: Boolean = false): BergaWaiting {
        if (json?.get("items")?.arrayValue == null) throw IllegalStateException("Invalid tower")
        val proposals = json["proposals"]?.arrayValue.orEmpty().mapNotNull { raw ->
            val proposalId = raw.text("id")?.takeIf(::validId) ?: return@mapNotNull null
            BergaProposal(proposalId, raw.text("name").orEmpty(), raw.text("role").orEmpty(),
                handoff = raw["kind"]?.stringValue == "handoff", originSessionId = raw.text("originSessionId"))
        }
        val requests = json["requests"]?.arrayValue.orEmpty()
        // A Task that is a request's step is counted once, with its request, as Desktop's tower does.
        val steps = requests.flatMap { request -> request["steps"]?.arrayValue.orEmpty().mapNotNull { it.text("sessionId") } }.toSet()
        val items = json["items"]?.arrayValue.orEmpty().mapNotNull { raw ->
            val sessionId = raw.text("sessionId") ?: return@mapNotNull null
            if (raw["status"]?.stringValue != ATTENTION || sessionId in steps) return@mapNotNull null
            BergaAttention("task:$sessionId", raw.text("title").orEmpty(), sessionId, pagedItem = true)
        }
        val waitingRequests = requests.mapNotNull { raw ->
            val requestId = raw.text("id") ?: return@mapNotNull null
            if (raw["status"]?.stringValue != ATTENTION) return@mapNotNull null
            val stepSteps = raw["steps"]?.arrayValue.orEmpty()
            // The step that asks, else the first one with a conversation, else where the request began.
            val open = stepSteps.firstOrNull { it["status"]?.stringValue == ATTENTION }?.text("sessionId")
                ?: stepSteps.firstNotNullOfOrNull { it.text("sessionId") }
                ?: raw.text("originSessionId")
                ?: return@mapNotNull null
            BergaAttention("request:$requestId", raw.text("title").orEmpty(), open)
        }
        val interruptedSteps = requests.flatMap { it["steps"]?.arrayValue.orEmpty() }.mapNotNull { raw ->
            if (raw["canOpenInterruptedTask"]?.boolValue != true) return@mapNotNull null
            val sessionId = raw.text("sessionId")?.takeIf(::validId) ?: return@mapNotNull null
            if (sessionId == "." || sessionId == "..") return@mapNotNull null
            BergaAttention("task:$sessionId", raw.text("title").orEmpty(), sessionId)
        }
        val controlled = if (allowPause && json["requestPause"]?.numberValue == 1.0)
            requests.mapNotNull(::parseBergaRequest) else emptyList()
        val attention = (items + waitingRequests + interruptedSteps).distinctBy { it.key }
        return BergaWaiting(proposals, attention, controlled, nextCursor = json.text("nextCursor"))
    }

    fun parseChat(json: JsonValue?): String = json?.text("sessionId") ?: throw IllegalStateException("No session")

    /** The conversation an approval opened, when the server names one. */
    fun parseAnswer(json: JsonValue?): String? = json?.text("sessionId")

    /** The server's answer when no computer can run Berga yet. */
    const val NEEDS_COMPUTER_STATUS = 409
    private const val ATTENTION = "attention"
}
