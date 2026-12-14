package ai.nuphos.android.mexerica.berga

import androidx.compose.foundation.layout.Column
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.platform.app.InstrumentationRegistry
import ai.nuphos.android.R
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/** Berga's row on the Bots list and its list of requests, drawn and tapped on a device (MEP-657). */
@RunWith(AndroidJUnit4::class)
class BergaRowDeviceTest {
    @get:Rule val compose = createComposeRule()

    private val handoff = BergaProposal("p1", "Agenda", "Marca reuniões", handoff = true, originSessionId = "b1")
    private val specialist = BergaProposal("p2", "Financeiro", "Confere notas", handoff = false, originSessionId = null)

    @Test fun theRowNamesBergaAndCountsWhatWaits() {
        var opened = 0
        var listed = 0
        compose.setContent { Column { BergaRow(pending = 3, needsComputer = false, opening = false, onOpen = { opened++ }, onOpenRequests = { listed++ }) } }
        compose.onNodeWithTag("berga-name").assertTextEquals("Berga")
        compose.onNodeWithTag("berga-count").assertIsDisplayed()
        compose.onNodeWithTag("berga-open").performClick()
        compose.onNodeWithTag("berga-count").performClick()
        assertEquals(1, opened)
        assertEquals(1, listed)
    }

    @Test fun nothingWaitingShowsNoCount() {
        compose.setContent { Column { BergaRow(pending = 0, needsComputer = false, opening = false, onOpen = {}, onOpenRequests = {}) } }
        compose.onNodeWithTag("berga-name").assertIsDisplayed()
        assertTrue(compose.onAllNodes(androidx.compose.ui.test.hasTestTag("berga-count")).fetchSemanticsNodes().isEmpty())
    }

    @Test fun aPausedRequestWithoutDecisionsOpensAndResumesOnlyAfterConfirmation() {
        val request = BergaRequest("r1", "Report", RequestState.Paused, 3, 1, 2, 1, 0, 0, 0, 0)
        val actions = mutableListOf<BergaAction>()
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        var listed = false
        compose.setContent {
            Column {
                BergaRow(0, false, false, onOpen = {}, onOpenRequests = { listed = true }, hasRequests = true)
                BergaRequestCard(request, false) { _, action -> actions += action }
            }
        }
        compose.onNodeWithTag("berga-orders").performClick()
        assertTrue(listed)
        compose.onNodeWithTag("berga-request:r1").performClick()
        val resume = context.getString(R.string.mexerica_berga_resume)
        compose.onNodeWithText(resume).performClick()
        compose.onNodeWithText(context.getString(R.string.mexerica_berga_permissions), substring = true).assertIsDisplayed()
        assertTrue(actions.isEmpty())
        compose.onNodeWithText(context.getString(R.string.mexerica_berga_back)).performClick()
        assertTrue(actions.isEmpty())
        compose.onNodeWithText(resume).performClick()
        compose.onNodeWithTag("berga-confirm-request").performClick()
        assertEquals(listOf(BergaAction.Resume), actions)
    }

    @Test fun eachProposalIsApprovedOrDeclinedAndWorkOpensItsConversation() {
        val answers = mutableListOf<Pair<String, Boolean>>()
        val opened = mutableListOf<String>()
        val waiting = BergaWaiting(listOf(handoff, specialist), listOf(BergaAttention("task:t1", "Contrato", "t1")))
        compose.setContent { BergaRequests(waiting, answering = null, answer = { p, accept -> answers += p.id to accept }, open = { opened += it }) }
        compose.onNodeWithTag("berga-approve:p1").performClick()
        compose.onNodeWithTag("berga-decline:p2").performClick()
        compose.onNodeWithTag("berga-attention:task:t1").performClick()
        assertEquals(listOf("p1" to true, "p2" to false), answers)
        assertEquals(listOf("t1"), opened)
    }
}
