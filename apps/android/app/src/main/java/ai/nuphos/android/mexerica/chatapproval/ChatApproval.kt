package ai.nuphos.android.mexerica.chatapproval

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.Instants
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.mexerica.planstatus.PlanStatusAnswer
import ai.nuphos.android.mexerica.planstatus.PlanStatusApi
import ai.nuphos.android.mexerica.planstatus.PlanStatusContract
import ai.nuphos.android.mexerica.planstatus.PlanStatusRequest
import ai.nuphos.android.session.ChannelSession
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.time.Instant
import java.util.UUID
import kotlinx.coroutines.CancellationException

/** A tool call an Agent's turn waits on, answered in the chat with it, as on Desktop (MEP-2780). */
data class ChatApproval(
    val waitId: String,
    val toolCallId: String,
    val toolName: String,
    /** What the call was given: its title and input. */
    val call: JsonValue,
    val askedAt: Instant,
    val explainable: Boolean,
    /** The durations the server offers when the call reads a plan's progress. */
    val planStatus: PlanStatusRequest?,
) {
    /** The requests the viewer may answer, oldest first, and those whose call must be read first. */
    data class Waiting(val list: List<ChatApproval>, val unread: List<String>)

    private data class Card(val waitId: String, val toolCallId: String, val toolName: String, val askedAt: Instant,
                            val open: Boolean, val explainable: Boolean)

    companion object {
        /**
         * The server's record outlives a gap in the runtime's status, as while the server is replaced; [known]
         * holds the calls seen before it. Nothing is shown without what it would do.
         */
        fun waiting(detail: JsonValue, known: Map<String, JsonValue> = emptyMap()): Waiting {
            val cards = detail["approvalCards"]?.arrayValue.orEmpty().mapNotNull { card ->
                Card(
                    waitId = card["waitId"]?.stringValue ?: return@mapNotNull null,
                    toolCallId = card["toolCallId"]?.stringValue ?: return@mapNotNull null,
                    toolName = card["toolName"]?.stringValue.orEmpty(),
                    askedAt = Instants.parse(card["askedAt"]?.stringValue) ?: Instant.EPOCH,
                    open = card["status"]?.stringValue == "waiting" && card["canAnswer"]?.boolValue == true,
                    explainable = card["explainable"]?.boolValue == true,
                )
            }
            val snapshot = detail["runtimeState"]
            val list = mutableListOf<ChatApproval>()
            val unread = mutableListOf<String>()
            val seen = mutableSetOf<String>()
            fun add(waitId: String, toolCallId: String, live: JsonValue?, askedAt: Instant, card: Card?) {
                if (!seen.add(waitId)) return
                val call = live ?: known[waitId]
                if (call == null) { unread += waitId; return }
                list += ChatApproval(waitId, toolCallId, card?.toolName ?: call["title"]?.stringValue.orEmpty(), call, askedAt,
                    card?.explainable == true, PlanStatusContract.request(snapshot, toolCallId))
            }
            snapshot?.get("requests")?.arrayValue.orEmpty().filter { it["kind"]?.stringValue == "agent-permission" }.forEach { request ->
                val waitId = request["waitId"]?.stringValue ?: return@forEach
                val ref = request["ref"]?.stringValue?.takeIf { it.isNotEmpty() } ?: return@forEach
                val card = cards.firstOrNull { it.waitId == waitId }
                if (!(card?.open ?: (detail["isOwner"]?.boolValue == true))) return@forEach
                val at = request["createdAt"]?.numberValue?.let { Instant.ofEpochMilli(it.toLong()) }
                add(waitId, ref, request["toolCall"], at ?: card?.askedAt ?: Instant.EPOCH, card)
            }
            cards.filter { it.open }.forEach { add(it.waitId, it.toolCallId, null, it.askedAt, it) }
            return Waiting(list.sortedBy { it.askedAt }, unread)
        }
    }
}

/** What an Agent's own turn waits on, in the chat with it. */
class ChatApprovals(private val source: Source) {
    interface Source {
        /** The Agent's conversation, as the server last recorded it. */
        suspend fun waiting(agentId: String): JsonValue = JsonValue.Obj(emptyMap())
        /** What a request kept by the server asks; fails once it is over. */
        suspend fun call(agentId: String, waitId: String): JsonValue = error("No pending approval")
        suspend fun decide(agentId: String, approval: ChatApproval, answer: PlanStatusAnswer, resolutionId: String) {}
    }

    private var waiting by mutableStateOf<List<ChatApproval>>(emptyList())
    /** Answered here; hidden until the server no longer lists them. */
    private var answered by mutableStateOf(emptySet<String>())
    var sending by mutableStateOf(emptySet<String>())
        private set
    var failures by mutableStateOf(emptyMap<String, String>())
        private set
    private var calls = emptyMap<String, JsonValue>()
    /** The same answer sent again is the same decision for the server. */
    private var resolutions = emptyMap<String, Pair<PlanStatusAnswer, String>>()

    val list: List<ChatApproval> get() = waiting.filter { it.waitId !in answered }

    /** A failed read keeps what is shown; the next one tries again. */
    suspend fun refresh(agentId: String) {
        val detail = attempt { source.waiting(agentId) } ?: return
        var read = ChatApproval.waiting(detail, calls)
        if (read.unread.isNotEmpty()) {
            for (waitId in read.unread) attempt { source.call(agentId, waitId) }?.let { calls = calls + (waitId to it) }
            read = ChatApproval.waiting(detail, calls)
        }
        val open = (read.list.map { it.waitId } + read.unread).toSet()
        calls = calls.filterKeys { it in open } + read.list.associate { it.waitId to it.call }
        resolutions = resolutions.filterKeys { it in open }
        failures = failures.filterKeys { it in open }
        answered = answered intersect open
        waiting = read.list
    }

    suspend fun decide(agentId: String, approval: ChatApproval, answer: PlanStatusAnswer) {
        val id = approval.waitId
        if (id in sending || id in answered) return
        sending = sending + id
        failures = failures - id
        val resolution = resolutions[id]?.takeIf { it.first == answer } ?: (answer to UUID.randomUUID().toString())
        resolutions = resolutions + (id to resolution)
        try {
            source.decide(agentId, approval, answer, resolution.second)
            answered = answered + id
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            failures = failures + (id to ChannelSession.postFailureMessage(e))
        } finally {
            sending = sending - id
        }
    }

    private suspend fun <T> attempt(read: suspend () -> T): T? =
        try { read() } catch (e: CancellationException) { throw e } catch (_: Exception) { null }
}

class ChatApprovalApi(private val token: String, private val teamId: String) : ChatApprovals.Source {
    /** Without probing the computer: what is waiting is what the server last recorded. */
    override suspend fun waiting(agentId: String): JsonValue =
        read("agent/conversations/$agentId", listOf("tail" to "1", "runtimeState" to "omit"))

    override suspend fun call(agentId: String, waitId: String): JsonValue =
        read("agent/conversations/$agentId/tool-approvals/$waitId")["call"] ?: error("No pending approval")

    override suspend fun decide(agentId: String, approval: ChatApproval, answer: PlanStatusAnswer, resolutionId: String) =
        PlanStatusApi(token).decide(teamId, agentId, approval.toolCallId, approval.waitId, answer, resolutionId)

    private suspend fun read(path: String, query: List<Pair<String, String>> = emptyList()): JsonValue =
        JsonValue.parse(AgentChatApi.send("GET", path, token, listOf("teamId" to teamId) + query)) ?: error("No answer")
}
