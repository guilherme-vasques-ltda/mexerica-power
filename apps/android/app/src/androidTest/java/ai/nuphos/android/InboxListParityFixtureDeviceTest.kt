// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android

import ai.nuphos.android.data.Http
import ai.nuphos.android.data.TransferDownloadGroup
import ai.nuphos.android.model.AgentConversation
import ai.nuphos.android.model.AgentConversationDetail
import ai.nuphos.android.model.ChannelAgent
import ai.nuphos.android.model.InputRequest
import ai.nuphos.android.session.ChannelSession
import ai.nuphos.android.session.OpenQuestions
import ai.nuphos.android.ui.LocalAgentStore
import ai.nuphos.android.ui.LocalAuthSession
import ai.nuphos.android.ui.inbox.InboxNoTeam
import ai.nuphos.android.ui.inbox.InboxPage
import ai.nuphos.android.ui.theme.BodyDark
import ai.nuphos.android.ui.theme.BodyLight
import ai.nuphos.android.ui.theme.CanvasDark
import ai.nuphos.android.ui.theme.CanvasLight
import ai.nuphos.android.ui.theme.MutedDark
import ai.nuphos.android.ui.theme.MutedLight
import ai.nuphos.android.ui.theme.NuphosTheme
import ai.nuphos.android.ui.theme.SurfaceDark
import ai.nuphos.android.ui.theme.SurfaceLight
import android.graphics.Bitmap
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.graphics.toPixelMap
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.navigation.compose.rememberNavController
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/**
 * The Inbox list and its empty pages, laid out with iOS `InboxPage.swift`'s numbers: one card per Bot or
 * Task, one line per question, the header's face and name, the Snoozed section's inset, and `PageEmptyState` /
 * `SetupEmptyState`.
 * Synthetic questions only; no account, network or preference. `-e darkTheme true` runs the dark theme.
 */
@RunWith(AndroidJUnit4::class)
class InboxListParityFixtureDeviceTest {
    @get:Rule val compose = createComposeRule()
    private val inst = InstrumentationRegistry.getInstrumentation()
    private val dark = InstrumentationRegistry.getArguments().getString("darkTheme") == "true"

    private class Source(val asked: List<AgentConversation>) : ChannelSession.Transport {
        override suspend fun detail(tail: Int): AgentConversationDetail = Http.json.decodeFromString("""{"kind":"channel","messages":[]}""")
        override suspend fun agents() = emptyList<ChannelAgent>()
        override suspend fun attachment(groupId: String): TransferDownloadGroup = error("No files in this fixture")
        override suspend fun upload(attachments: List<ai.nuphos.android.model.ComposerAttachment>): String = error("Not posting in this fixture")
        override suspend fun post(text: String, id: String, upload: String?, replyTo: String?) = error("Not posting in this fixture")
        override suspend fun pending() = asked
    }

    /** More options than the list answers in one tap, so every row is only its question. */
    private fun question(id: String, text: String, at: String) =
        InputRequest(id, "preference", text, listOf("Yes", "No", "Later", "Ask again"), at)

    /** A Bot that asked twice through two Tasks, and a Task of its own that asked once, last: its group leads. */
    private val asked = listOf(
        AgentConversation(sessionId = "docs", title = "Docs deploy", isOwner = true, parentSessionId = "bot-1",
            inputRequests = listOf(question("q-region", "Which region should the docs site deploy to?", "2026-11-17T09:00:00Z"))),
        AgentConversation(sessionId = "notes", title = "Release notes", isOwner = true, parentSessionId = "bot-1",
            inputRequests = listOf(question("q-notes", "Publish the 4.2 release notes now?", "2026-11-17T09:02:00Z"))),
        AgentConversation(sessionId = "bot-1", title = "Release Lead", isOwner = true, avatar = "05"),
        AgentConversation(sessionId = "task-1", title = "Rotate staging certificates", isOwner = true, agentRuntime = "codex",
            inputRequests = listOf(question("q-cert", "Rotate the staging certificate tonight?", "2026-11-17T09:05:00Z"))),
    )

    private fun show(questions: List<AgentConversation>): OpenQuestions {
        val inbox = OpenQuestions(Source(questions))
        runBlocking { inbox.refresh() }
        val store = ai.nuphos.android.session.AgentStore("synthetic-no-credentials", inst.targetContext)
        val auth = (inst.targetContext.applicationContext as NuphosApplication).authSession
        compose.setContent {
            NuphosTheme(darkTheme = dark) {
                CompositionLocalProvider(LocalAgentStore provides store, LocalAuthSession provides auth) {
                    InboxPage(inbox, rememberNavController(), allowed = { true })
                }
            }
        }
        compose.waitForIdle()
        return inbox
    }

    private fun px(value: Dp) = with(compose.density) { value.toPx() }
    private fun SemanticsNodeInteraction.bounds(): Rect = fetchSemanticsNode().boundsInRoot
    private fun SemanticsNodeInteraction.style(): TextStyle {
        val results = mutableListOf<TextLayoutResult>()
        fetchSemanticsNode().config[SemanticsActions.GetTextLayoutResult].action!!.invoke(results)
        return results.single().layoutInput.style
    }
    private fun all(tag: String) = compose.onAllNodesWithTag(tag, useUnmergedTree = true).fetchSemanticsNodes().map { it.boundsInRoot }
    /** iOS `Theme.surface`, `Theme.canvas` as Android draws it, `Theme.heading`, `Theme.body` and `Theme.muted`. */
    private val surface get() = if (dark) SurfaceDark else SurfaceLight
    private val canvas get() = if (dark) CanvasDark else CanvasLight
    private val body get() = if (dark) BodyDark else BodyLight
    private val muted get() = if (dark) MutedDark else MutedLight

    @Test fun eachSourceIsOneCardOfOneLineRows() {
        show(asked)
        val page = compose.onNodeWithTag("inbox").bounds()
        val headers = all("inbox-source")
        val rows = all("inbox-question")
        assertEquals("Two groups", 2, headers.size)
        assertEquals("Three questions", 3, rows.size)

        // How many wait 16 under the bar, the first header 12 under it, 16 from each side; the header's face 4 further in.
        val summary = compose.onNodeWithTag("inbox-summary").bounds()
        assertEquals("16 above the summary", px(16.dp), summary.top - page.top, 1f)
        assertEquals("12 above the first header", px(12.dp), headers[0].top - summary.bottom, 1f)
        for (row in rows) {
            assertEquals("16 from the leading edge", px(16.dp), row.left - page.left, 1f)
            assertEquals("16 from the trailing edge", px(16.dp), page.right - row.right, 1f)
            assertTrue("At least 46 tall", row.height >= px(46.dp) - 1f)
        }
        val faces = all("agent-identity-avatar")
        assertEquals(px(18.dp), faces[0].width, 1f)
        assertEquals("The face 20 from the edge", px(20.dp), faces[0].left - page.left, 1f)

        // 6 under a header, 18 between cards, the rows of a card touching.
        assertEquals("6 under the header", px(6.dp), rows[0].top - headers[0].bottom, 1f)
        assertEquals("18 between groups", px(18.dp), headers[1].top - rows[0].bottom, 1f)
        assertEquals("6 under the second header", px(6.dp), rows[1].top - headers[1].bottom, 1f)
        assertEquals("Rows touch inside a card", rows[1].bottom, rows[2].top, 1f)

        // One hairline per card, under every row but the last, 14 in from the card's edge.
        val separators = all("inbox-separator")
        assertEquals(1, separators.size)
        assertEquals(px(0.5.dp), separators[0].height, 1f)
        assertEquals(px(30.dp), separators[0].left - page.left, 1f)
        assertEquals(rows[1].bottom, separators[0].bottom, 1f)

        // The header: 13 semibold in the body colour.
        val header = compose.onNodeWithText("Release Lead")
        assertEquals(13.sp, header.style().fontSize)
        assertEquals(FontWeight.SemiBold, header.style().fontWeight)
        assertEquals(body, header.style().color)

        // The row: the question in the body style, what it is about under it, and the question mark at its end.
        val line = compose.onAllNodesWithTag("inbox-question-text", useUnmergedTree = true)
        val texts = (0..2).map { line[it].fetchSemanticsNode().config[androidx.compose.ui.semantics.SemanticsProperties.Text].single().text }
        assertEquals("Rotate the staging certificate tonight?", texts[0])
        assertEquals("Which region should the docs site deploy to?", texts[1])
        val about = compose.onAllNodesWithTag("inbox-question-about", useUnmergedTree = true)
        assertEquals(muted, about[1].style().color)
        assertTrue(about[1].fetchSemanticsNode().config[androidx.compose.ui.semantics.SemanticsProperties.Text].single().text.startsWith("Docs deploy"))
        val marks = all("inbox-mark")
        assertEquals(3, marks.size)
        assertEquals("The mark ends 14 inside the card", px(30.dp), page.right - marks[0].right, 1f)

        // The card is `Theme.surface` on the canvas, with round outer corners and square inner ones.
        val firstRow = compose.onAllNodesWithTag("inbox-question")[1].captureToImage().toPixelMap()
        assertEquals(surface.toArgb(), firstRow[firstRow.width / 2, px(4.dp).toInt()].toArgb())
        assertEquals("A round top corner", canvas.toArgb(), firstRow[0, 0].toArgb())
        assertEquals("A square bottom corner inside the card", surface.toArgb(), firstRow[0, firstRow.height - 1].toArgb())
        val lastRow = compose.onAllNodesWithTag("inbox-question")[2].captureToImage().toPixelMap()
        assertEquals("A square top corner inside the card", surface.toArgb(), lastRow[0, 0].toArgb())
        assertEquals("A round bottom corner", canvas.toArgb(), lastRow[0, lastRow.height - 1].toArgb())
        capture("inbox-list")

        // Picking a row still opens its question.
        compose.onNodeWithText("Which region should the docs site deploy to?", substring = true).performClick()
        compose.onNodeWithTag("inbox-detail").assertIsDisplayed()
    }

    @Test fun theSnoozedSectionSitsInTheSameCards() {
        val later = java.time.Instant.now().plus(java.time.Duration.ofDays(1)).toString()
        show(asked + AgentConversation(sessionId = "task-2", title = "Tag the release", isOwner = true, agentRuntime = "codex",
            inputRequests = listOf(question("q-later", "Tag the release now?", "2026-11-17T09:10:00Z").copy(snoozedUntil = later))))
        val page = compose.onNodeWithTag("inbox").bounds()
        compose.onNodeWithTag("inbox-list").performScrollToNode(hasTestTag("inbox-snoozed"))
        val row = compose.onNodeWithTag("inbox-snoozed-question").bounds()
        assertEquals("14 inside a card 16 from the edge", px(30.dp), row.left - page.left, 1f)
        compose.onNodeWithText("Tag the release now?").assertIsDisplayed()
        compose.onNodeWithTag("inbox-unsnooze").assertIsDisplayed()
    }

    @Test fun anEmptyInboxIsThePageEmptyState() {
        show(emptyList())
        compose.onNodeWithTag("inbox.empty").assertIsDisplayed()
        val title = compose.onNodeWithText(inst.targetContext.getString(R.string.shell_inbox_empty_title))
        assertEquals(20.sp, title.style().fontSize)
        assertEquals(FontWeight.SemiBold, title.style().fontWeight)
        val message = compose.onNodeWithText(inst.targetContext.getString(R.string.shell_inbox_empty_body))
        assertEquals(16.sp, message.style().fontSize)
        assertEquals(body, message.style().color)
        assertEquals("16 between the title and the message", px(16.dp), message.bounds().top - title.bounds().bottom, 1f)
        compose.onNodeWithTag("inbox-list").assertDoesNotExist()
        capture("inbox-empty")
    }

    @Test fun withoutATeamTheInboxOffersSetup() {
        var asked = 0
        compose.setContent { NuphosTheme(darkTheme = dark) { InboxNoTeam(onSetup = { asked++ }) } }
        val words = inst.targetContext
        compose.onNodeWithText(words.getString(R.string.shell_inbox_no_team_title)).assertIsDisplayed()
        compose.onNodeWithText(words.getString(R.string.shell_inbox_no_team_body)).assertIsDisplayed()
        val button = compose.onNodeWithTag("inbox.no-team.action")
        assertTrue("48 tall", button.bounds().height >= px(48.dp) - 1f)
        capture("inbox-no-team")
        button.performClick()
        compose.runOnIdle { assertEquals(1, asked) }
    }

    private fun capture(name: String) {
        compose.waitForIdle()
        Thread.sleep(500)
        val dir = inst.targetContext.getExternalFilesDir(null)!!.apply { mkdirs() }
        val bitmap = inst.uiAutomation.takeScreenshot() ?: error("Screenshot unavailable")
        try { File(dir, "$name-${if (dark) "dark" else "light"}.png").outputStream().use { check(bitmap.compress(Bitmap.CompressFormat.PNG, 100, it)) } }
        finally { bitmap.recycle() }
    }
}
