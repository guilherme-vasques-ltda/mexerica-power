package ai.nuphos.android.mexerica.listchanges

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class ListChangesTest {
    private val reads = mutableListOf<Long>()
    private var busy = false
    private var push: (String) -> Unit = {}

    private fun TestScope.poll(changes: suspend (() -> Unit, (String) -> Unit) -> Boolean) = backgroundScope.launch {
        val lists = ListChanges(now = { testScheduler.currentTime }, changes = changes)
        launch { lists.follow() }
        while (true) { reads += testScheduler.currentTime; lists.pause { busy } }
    }

    private val up: suspend (() -> Unit, (String) -> Unit) -> Boolean = { opened, changed ->
        push = changed; opened(); awaitCancellation()
    }

    private fun gaps() = reads.zipWithNext { a, b -> b - a }

    @Test fun aQuietAccountIsReadNowAndThenAndAChangeAtOnce() = runTest {
        poll(up)
        advanceTimeBy(60_000)
        assertEquals("closely at first", 3_000L, gaps().first())
        assertEquals("then now and then", ListChanges.SLOW_MS, gaps().last())
        // In the middle of the long wait.
        advanceTimeBy(reads.last() + ListChanges.SLOW_MS + 5_000 - testScheduler.currentTime)
        val before = reads.size
        push("ses_1")
        testScheduler.runCurrent()
        assertEquals("a change waited", before + 1, reads.size)
        assertEquals(testScheduler.currentTime, reads.last())
        advanceTimeBy(12_100)
        assertTrue("closely after a change: ${gaps()}", gaps().takeLast(4).all { it == 3_000L })
    }

    @Test fun aChangeHeardWhileTheListsWereJustReadWaitsNoLongerThanBefore() = runTest {
        poll(up)
        advanceTimeBy(60_000)
        advanceTimeBy(reads.last() + ListChanges.SLOW_MS + 500 - testScheduler.currentTime)
        val at = testScheduler.currentTime
        push("ses_1")
        advanceTimeBy(3_000)
        assertTrue("waited ${reads.last() - at}", reads.last() > at && reads.last() - at <= 3_000)
    }

    @Test fun somethingRunningIsReadAsOftenAsEver() = runTest {
        busy = true
        poll(up)
        advanceTimeBy(60_000)
        assertTrue(gaps().all { it == 3_000L })
    }

    @Test fun withoutTheStreamTheListsAreReadAsOftenAsEver() = runTest {
        poll { _, _ -> false }
        advanceTimeBy(60_000)
        assertTrue(gaps().all { it == 3_000L })
    }

    @Test fun aStreamThatEndsBringsTheOldPaceBack() = runTest {
        val cut = CompletableDeferred<Unit>()
        poll { opened, _ -> if (cut.isCompleted) error("down"); opened(); cut.await(); true }
        advanceTimeBy(60_000)
        assertEquals(ListChanges.SLOW_MS, gaps().last())
        cut.complete(Unit)
        testScheduler.runCurrent()
        val before = reads.size
        advanceTimeBy(40_000)
        assertTrue("${gaps()}", gaps().drop(before).all { it == 3_000L })
    }

    @Test fun aChatAtRestWakesEveryReadThatWaits() = runTest {
        val pace = ListChanges(now = { testScheduler.currentTime })
        val woken = mutableListOf<Long>()
        pace.heard(up = true)
        advanceTimeBy(ListChanges.WARM_MS)
        for (quick in listOf(3_000L, 4_000L)) backgroundScope.launch { pace.pause(quick) { false }; woken += testScheduler.currentTime }
        advanceTimeBy(5_000)
        assertTrue(woken.isEmpty())
        pace.heard()
        testScheduler.runCurrent()
        assertEquals(List(2) { testScheduler.currentTime }, woken)
    }
}
