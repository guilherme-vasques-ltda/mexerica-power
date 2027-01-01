package ai.nuphos.android.mexerica.home

import ai.nuphos.android.data.VaultDevice
import ai.nuphos.android.mexerica.projects.ProjectOrder
import ai.nuphos.android.mexerica.settings.SettingsPage
import ai.nuphos.android.mexerica.settings.SettingsRow
import ai.nuphos.android.model.AgentConversation
import ai.nuphos.android.model.InputRequest
import ai.nuphos.android.session.BotQuestion
import ai.nuphos.android.session.ConversationNesting
import ai.nuphos.android.ui.inbox.QuickTaps
import ai.nuphos.android.ui.inbox.quickOptions
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

/** The rules behind the phone's lists: what counts as work, how it is grouped, and what waits for the person. */
class NewLookTest {
    private val start = Instant.parse("2026-12-23T12:00:00Z")

    private fun job(id: String, minutes: Long, parent: String? = null, project: String? = null) = AgentConversation(sessionId = id, title = id,
        lastActiveAt = start.plusSeconds(minutes * 60), parentSessionId = parent, mexericaProjectId = project)

    @Test fun aBotsJobShowsOnlyWhileItIsUnderWay() {
        val rows = listOf(job("mine", 1), job("bots-running", 2), job("bots-finished", 3))
        val status = { row: AgentConversation -> if (row.sessionId == "bots-running") WorkStatus.Running else WorkStatus.Finished }
        val shown = WorkList.work(rows, mapOf("bots-running" to "bot", "bots-finished" to "bot"), status)
        assertEquals(listOf("bots-running", "mine"), shown.map { it.sessionId })
    }

    @Test fun aFamilyGoesUnderItsMostUrgentState() {
        val rows = ConversationNesting.nest(listOf(job("parent", 3), job("child", 2, parent = "parent"), job("alone", 1)), folded = emptySet()).rows
        val groups = WorkList.byStatus(rows) { if (it.sessionId == "child") WorkStatus.Waiting else WorkStatus.Finished }
        assertEquals(listOf("parent", "child"), groups.getValue(WorkStatus.Waiting).map { it.conversation.sessionId })
        assertEquals(listOf("alone"), groups.getValue(WorkStatus.Finished).map { it.conversation.sessionId })
        val folded = ConversationNesting.nest(rows.map { it.conversation }, folded = setOf("parent")).rows
        assertEquals(setOf("parent"), WorkList.byStatus(folded) { if (it.sessionId == "child") WorkStatus.Waiting else WorkStatus.Finished }
            .getValue(WorkStatus.Waiting).map { it.conversation.sessionId }.toSet())
    }

    @Test fun aProjectKeepsEveryActiveJobAndTheLastFinishedOnes() {
        val rows = (1..6).map { job("done$it", 10L - it, project = "p") } + job("running", 0, project = "p") + job("free", 0)
        val shown = WorkList.recent(rows) { it.sessionId == "running" }.map { it.sessionId }
        assertEquals(listOf("done1", "done2", "done3", "running", "free"), shown)
    }

    @Test fun pinnedProjectsLeadThenThePersonsOrderThenTheServers() {
        val saved = ProjectOrder.Saved(order = listOf("c", "a"), pinned = listOf("d"))
        assertEquals(listOf("d", "c", "a", "b", "e"), ProjectOrder.arrange(listOf("a", "b", "c", "d", "e"), saved) { it })
    }

    @Test fun projectOrderIsKeptForEachTeam() {
        val order = ProjectOrder(null)
        order.place(listOf("b", "a"), "one")
        order.togglePin("a", "one")
        assertTrue(order.isPinned("a", "one"))
        assertFalse(order.isPinned("a", "two"))
        order.togglePin("a", "one")
        assertFalse(order.isPinned("a", "one"))
    }

    @Test fun aNewDeviceWaitsOnlyForSomeoneWhoCanLetItIn() {
        val phone = VaultDevice("phone", "Phone", "k", "enrolled")
        val laptop = VaultDevice("laptop", "Laptop", "k", "pending")
        assertEquals(listOf(laptop), VaultWaiting.of(listOf(phone, laptop), "phone"))
        assertEquals(emptyList<VaultDevice>(), VaultWaiting.of(listOf(phone, laptop), "laptop"))
        assertEquals(emptyList<VaultDevice>(), VaultWaiting.of(listOf(phone, laptop), "unknown"))
    }

    @Test fun onlyAShortPlainQuestionIsAnsweredFromTheList() {
        fun options(request: InputRequest) = BotQuestion("s", "Job", request).quickOptions
        assertEquals(listOf("Yes", "No"), options(InputRequest("q", options = listOf("Yes", "No"))))
        assertEquals(emptyList<String>(), options(InputRequest("q", options = listOf("1", "2", "3", "4"))))
        assertEquals(emptyList<String>(), options(InputRequest("q", options = listOf("Yes", "No"), body = "Read this first")))
        assertEquals(emptyList<String>(), options(InputRequest("q", options = listOf("Approve", "Reject"), planId = "p")))
        assertEquals(emptyList<String>(), options(InputRequest("q", options = listOf("Yes", "No"), files = listOf("f"))))
        assertEquals(emptyList<String>(), options(InputRequest("q")))
    }

    @Test fun aDoubleTapAnswersOneQuestionOnly() {
        val taps = QuickTaps()
        assertTrue(taps.take(1_000))
        assertFalse(taps.take(1_200))
        assertTrue(taps.take(1_700))
    }

    @Test fun aSettingIsFoundByItsNameOrByWhatItsPageHolds() {
        val row = SettingsRow(SettingsPage.Appearance, "Aparência", listOf("Tema", "Idioma"))
        assertTrue(row.found(""))
        assertTrue(row.found("aparencia"))
        assertTrue(row.found("idioma"))
        assertFalse(row.found("cofre"))
    }

    @Test fun everySettingsPageHasItsPlaceInTheList() {
        assertEquals(SettingsPage.entries.toSet(), SettingsPage.groups.flatMap { it.rows }.toSet())
        assertEquals(SettingsPage.entries.size, SettingsPage.groups.flatMap { it.rows }.size)
    }
}
