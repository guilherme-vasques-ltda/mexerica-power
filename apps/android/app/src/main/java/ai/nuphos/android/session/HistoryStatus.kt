// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.session

import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.R
import ai.nuphos.android.model.AgentConversation
import ai.nuphos.android.model.Words

object HistoryStatus {
    fun sequence(value: JsonValue?): Long? = value?.numberValue?.takeIf {
        it.isFinite() && it >= 0 && it <= 9007199254740991.0 && it % 1.0 == 0.0
    }?.toLong()
    fun unread(row: AgentConversation) = row.isOwner == true && row.unread?.boolValue == true
    data class Observation(val runtime: RuntimeObservation, val activeRun: Boolean) {
        fun accepts(next: Observation) = runtime.accepts(next.runtime)
        /** What the row shows, before any language: comparisons use this, never the translated label. */
        enum class Kind { RUNNING, PAUSED, BACKGROUND_TOOLS }
        fun kind(now: Double): Kind? {
            if (!runtime.fresh(now) || runtime.snapshot["schemaVersion"]?.numberValue != 2.0) return null
            val state = runtime.snapshot["state"]?.stringValue
            if (state !in setOf("active", "idle", "dormant", "interrupted")) return null
            return when {
                runtime.phase == "resume_disconnected" -> Kind.PAUSED
                state == "active" || activeRun -> Kind.RUNNING
                runtime.phase == "background_tools" -> Kind.BACKGROUND_TOOLS
                else -> null
            }
        }
        fun label(now: Double): String? = when (kind(now)) {
            Kind.RUNNING -> Words(R.string.convtext_status_running)
            Kind.PAUSED -> Words(R.string.convtext_status_paused)
            Kind.BACKGROUND_TOOLS -> Words(R.string.convtext_status_background_tools)
            null -> null
        }
    }
    fun observe(row: AgentConversation, at: Double) = Observation(
        RuntimeObservation(row.runtimeState ?: JsonValue.obj(), at), row.activeRun?.get("streamId")?.stringValue?.isNotBlank() == true)
    /** Only current-target owner values observed from the server can survive a delayed page. */
    fun mergeList(incoming: AgentConversation, current: AgentConversation?, teamId: String): AgentConversation {
        if (incoming.isOwner != true || current?.isOwner != true || incoming.sessionId != current.sessionId ||
            (incoming.teamId ?: teamId) != teamId || (current.teamId ?: teamId) != teamId) return incoming
        fun valid(row: AgentConversation): Pair<Long, Long>? {
            val activity = sequence(row.activitySeq) ?: return null
            val read = sequence(row.readSeq) ?: return null
            return if (read <= activity) activity to read else null
        }
        val known = valid(current) ?: return incoming
        val next = valid(incoming)
        val activity = maxOf(known.first, next?.first ?: 0)
        val knownMark = sequence(current.readMarkVersion) ?: 0
        val nextMark = sequence(incoming.readMarkVersion) ?: 0
        // Only a newer "mark as unread" brings the marker back; a page from before it says nothing.
        val read = when {
            next == null || nextMark < knownMark -> known.second
            nextMark > knownMark -> next.second
            else -> maxOf(known.second, next.second)
        }
        return incoming.copy(readMarkVersion = JsonValue.Number(maxOf(knownMark, nextMark).toDouble()).takeIf { maxOf(knownMark, nextMark) > 0 }, activitySeq = JsonValue.Number(activity.toDouble()), readSeq = JsonValue.Number(read.toDouble()), unread = JsonValue.Bool(activity > read))
    }
    fun mergeRead(row: AgentConversation, requested: Long, activity: Long, read: Long, markVersion: Long = 0): AgentConversation {
        if (row.isOwner != true) return row
        val knownActivity = sequence(row.activitySeq) ?: return row
        val mergedActivity = maxOf(knownActivity, activity)
        val knownMark = sequence(row.readMarkVersion) ?: 0
        val knownRead = sequence(row.readSeq) ?: 0
        val mergedRead = when {
            markVersion > knownMark -> minOf(read, activity)
            markVersion < knownMark -> knownRead
            else -> maxOf(knownRead, minOf(requested, read, activity))
        }
        return row.copy(readMarkVersion = JsonValue.Number(maxOf(knownMark, markVersion).toDouble()).takeIf { maxOf(knownMark, markVersion) > 0 }, activitySeq = JsonValue.Number(mergedActivity.toDouble()), readSeq = JsonValue.Number(mergedRead.toDouble()), unread = JsonValue.Bool(mergedActivity > mergedRead))
    }
}

/** A displayed transcript permits at most one retry, within its visible lifetime. */
class ConversationReads {
    data class Target(val account: String, val teamId: String, val sessionId: String)
    data class Ticket(val target: Target, val generation: Long, val seq: Long, val visibility: Long, val markVersion: Long = 0)
    private var target: Target? = null
    private var visibility = 0L
    private var pending: Ticket? = null
    private var marker: Pair<Long, Long>? = null
    private var attempts = 0
    private var acknowledged = false
    fun visible(value: Target) { if (target != value) { hidden(); target = value } }
    fun hidden() { visibility++; target = null; pending = null; marker = null; attempts = 0; acknowledged = false }
    fun begin(value: Target, generation: Long, seq: Long?, markVersion: Long = 0): Ticket? {
        if (target != value || seq == null || seq < 0 || seq > 9007199254740991L) return null
        if (marker != generation to seq) { marker = generation to seq; attempts = 0; acknowledged = false; pending = null }
        if (pending != null || acknowledged || attempts >= 2) return null
        return Ticket(value, generation, seq, visibility, markVersion).also { pending = it; attempts++ }
    }
    fun accepts(ticket: Ticket, current: Target, generation: Long, allowed: Boolean) =
        allowed && target == current && ticket.target == current && ticket.visibility == visibility && ticket.generation == generation && pending == ticket
    fun failed(ticket: Ticket) { if (pending == ticket) pending = null }
    /** The server kept an unread mark this transcript did not know of: the next one, which does, reads it. */
    fun refused(ticket: Ticket) { if (pending == ticket) { pending = null; attempts = 0 } }
    fun completed(ticket: Ticket) { if (pending == ticket) { pending = null; acknowledged = true } }
}
