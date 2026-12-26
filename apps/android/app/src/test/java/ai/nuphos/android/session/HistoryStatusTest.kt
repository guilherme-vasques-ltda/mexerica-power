// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.session

import ai.nuphos.android.session.HistoryStatus.Observation.Kind
import ai.nuphos.android.data.Http
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.AgentConversation
import org.junit.Assert.*
import org.junit.Test

class HistoryStatusTest {
    private fun row(state: String = "active", phase: String = "working", epoch: String = "a", revision: Int = 2) =
        Http.json.decodeFromString(AgentConversation.serializer(), """{"sessionId":"s","isOwner":true,"activitySeq":4,"readSeq":1,"unread":true,"activeRun":{"streamId":"run"},"runtimeState":{"schemaVersion":2,"state":"$state","phase":"$phase","epoch":"$epoch","revision":$revision}}""")
    @Test fun decodeAndKnownStatusesExpireWithoutInventingUnknown() {
        val row = row()
        assertEquals(4L, HistoryStatus.sequence(row.activitySeq))
        assertEquals(Kind.RUNNING, HistoryStatus.observe(row, 10.0).kind(21.999))
        assertNull(HistoryStatus.observe(row, 10.0).kind(22.0))
        assertEquals(Kind.PAUSED, HistoryStatus.observe(row(phase = "resume_disconnected"), 10.0).kind(11.0))
        assertEquals(Kind.BACKGROUND_TOOLS, HistoryStatus.observe(row("idle", "background_tools").copy(activeRun = null), 10.0).kind(11.0))
        assertNull(HistoryStatus.observe(row("unknown"), 10.0).kind(11.0))
        assertFalse(HistoryStatus.unread(row.copy(isOwner = false)))
        assertNull(HistoryStatus.sequence(JsonValue.Number(1.5)))
        assertNull(HistoryStatus.sequence(JsonValue.Number(9007199254740992.0)))
    }
    @Test fun activeExecutionOutranksCompetingBackgroundAndUnread() {
        val competing = row(phase = "background_tools")
        assertTrue(HistoryStatus.unread(competing))
        assertEquals(Kind.RUNNING, HistoryStatus.observe(competing, 10.0).kind(11.0))
        assertEquals(Kind.PAUSED, HistoryStatus.observe(row(phase = "resume_disconnected"), 10.0).kind(11.0))
    }
    @Test fun runtimeOrderingRetainsEpochAndRevisionRules() {
        val current = HistoryStatus.observe(row(), 10.0)
        assertFalse(current.accepts(HistoryStatus.observe(row(revision = 1), 11.0)))
        assertFalse(current.accepts(HistoryStatus.observe(row(epoch = "old"), 9.0)))
        assertTrue(current.accepts(HistoryStatus.observe(row(epoch = "new", revision = 1), 11.0)))
    }
    @Test fun oldAcknowledgementDoesNotEraseNewerActivity() {
        val current = row().copy(activitySeq = JsonValue.Number(8.0))
        val merged = HistoryStatus.mergeRead(current, 4, 4, 4)
        assertTrue(HistoryStatus.unread(merged))
        assertEquals(4L, HistoryStatus.sequence(merged.readSeq))
        assertEquals(8L, HistoryStatus.sequence(merged.activitySeq))
    }
    @Test fun delayedOwnerListPreservesConfirmedReadAndNewerActivity() {
        val incoming = row().copy(teamId = "team")
        val confirmed = HistoryStatus.mergeRead(incoming, 4, 4, 4)
        val merged = HistoryStatus.mergeList(incoming, confirmed, "team")
        assertEquals(4L, HistoryStatus.sequence(merged.readSeq))
        assertFalse(HistoryStatus.unread(merged))
        val newer = confirmed.copy(activitySeq = JsonValue.Number(8.0), unread = JsonValue.Bool(true))
        val retained = HistoryStatus.mergeList(incoming, newer, "team")
        assertEquals(8L, HistoryStatus.sequence(retained.activitySeq))
        assertEquals(4L, HistoryStatus.sequence(retained.readSeq))
        assertTrue(HistoryStatus.unread(retained))
    }
    @Test fun ownerListMergeNeverCrossesTargetsOrGrantsNonownerFields() {
        val incoming = row().copy(teamId = "team")
        val confirmed = HistoryStatus.mergeRead(incoming, 4, 4, 4)
        assertEquals(incoming, HistoryStatus.mergeList(incoming, confirmed.copy(teamId = "other"), "team"))
        assertEquals(incoming, HistoryStatus.mergeList(incoming, confirmed.copy(sessionId = "other"), "team"))
        assertEquals(incoming, HistoryStatus.mergeList(incoming, confirmed.copy(isOwner = false), "team"))
        val shared = incoming.copy(isOwner = false, activitySeq = null, readSeq = null, unread = JsonValue.Bool(false))
        assertEquals(shared, HistoryStatus.mergeList(shared, confirmed, "team"))
        val invalid = incoming.copy(activitySeq = JsonValue.Number(1.5), readSeq = JsonValue.Number(-1.0))
        assertEquals(4L, HistoryStatus.sequence(HistoryStatus.mergeList(invalid, confirmed, "team").readSeq))
        assertEquals(incoming, HistoryStatus.mergeList(incoming, invalid, "team"))
        assertEquals(incoming, HistoryStatus.mergeList(incoming, confirmed.copy(readSeq = JsonValue.Number(9007199254740992.0)), "team"))
    }
    @Test fun displayedCoordinatorRejectsHiddenLateAndFutureAndBoundsRetries() {
        val reads = ConversationReads()
        val target = ConversationReads.Target("account", "team", "session")
        reads.visible(target)
        assertNull(reads.begin(target, 1, null))
        val first = reads.begin(target, 1, 4)!!
        assertNull(reads.begin(target, 1, 4))
        reads.failed(first)
        val retry = reads.begin(target, 1, 4)!!
        reads.failed(retry)
        assertNull(reads.begin(target, 1, 4))
        val next = reads.begin(target, 2, 5)!!
        reads.hidden()
        assertFalse(reads.accepts(next, target, 2, true))
        reads.visible(target.copy(teamId = "other"))
        assertNull(reads.begin(target, 2, 5))
    }

    private fun number(value: Long) = JsonValue.Number(value.toDouble())
    @Test fun onlyANewerUnreadMarkBringsTheMarkerBack() {
        val read = row().copy(activitySeq = number(4), readSeq = number(4), unread = JsonValue.Bool(false))
        val marked = read.copy(readSeq = number(3), unread = JsonValue.Bool(true), readMarkVersion = number(1))
        val merged = HistoryStatus.mergeList(marked, read, "team")
        assertTrue(HistoryStatus.unread(merged))
        assertEquals(3L, HistoryStatus.sequence(merged.readSeq))
        // A page from before the mark brings nothing back.
        assertTrue(HistoryStatus.unread(HistoryStatus.mergeList(read, merged, "team")))
        // Reading it, knowing the mark, ends it; the same mark does not come back.
        val again = HistoryStatus.mergeRead(merged, 4, 4, 4, markVersion = 1)
        assertFalse(HistoryStatus.unread(again))
        assertFalse(HistoryStatus.unread(HistoryStatus.mergeList(marked, again, "team")))
        // A refused read answers with the newer mark.
        assertTrue(HistoryStatus.unread(HistoryStatus.mergeRead(again, 4, 4, 3, markVersion = 2)))
        assertNull(HistoryStatus.mergeList(read, read, "team").readMarkVersion)
    }
    @Test fun aReadTheServerRefusedIsSentAgainOnceTheMarkIsKnown() {
        val reads = ConversationReads()
        val target = ConversationReads.Target("a", "team", "s")
        reads.visible(target)
        val stale = reads.begin(target, 1, 4, 0)!!
        reads.refused(stale)
        val fresh = reads.begin(target, 1, 4, 1)!!
        assertEquals(1L, fresh.markVersion)
        reads.completed(fresh)
        assertNull("Marked elsewhere while it stays open, it is not read again", reads.begin(target, 1, 4, 2))
    }
}
