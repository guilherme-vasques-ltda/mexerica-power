package ai.nuphos.android.mexerica.mail

import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.ui.theme.NuphosTheme
import android.graphics.Bitmap
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isDialog
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performImeAction
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.swipeUp
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTextReplacement
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/** MEP-1722: the E-mail pages over a fake server with made-up mail. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = android.app.Application::class, qualifiers = "pt-rBR-w411dp-h891dp-xhdpi")
class MailScreenTest {
    @get:Rule val compose = createComposeRule()
    private val server = MailFakeServer()

    private fun open(dark: Boolean = false): MailStore {
        val store = MailStore(server.api, CoroutineScope(Dispatchers.Main + SupervisorJob()))
        runBlocking { store.refresh() }
        compose.setContent { NuphosTheme(darkTheme = dark) { MexericaMailPage(store, {}, {}) } }
        return store
    }

    /** For what only the server sees: the screen's own work runs while waiting. */
    private fun until(done: () -> Boolean) = compose.waitUntil(10_000) { compose.waitForIdle(); done() }
    private fun waitFor(tag: String) = compose.waitUntil(10_000) { compose.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty() }
    private fun waitForText(text: String) = compose.waitUntil(10_000) { compose.onAllNodes(hasText(text, substring = true)).fetchSemanticsNodes().isNotEmpty() }
    private fun type(tag: String, text: String) = compose.onNodeWithTag(tag).performScrollTo().performTextInput(text)

    @Test fun aServerWithoutEmailGivesNoWayIn() {
        server.offered = false
        assertNull(open().state)
        compose.waitForIdle()
        compose.onAllNodesWithTag("mail-turn-on").assertCountEquals(0)
        assertTrue(server.calls.all { it.path == "/state" })
    }

    @Test fun emailIsTurnedOnByThePerson() {
        server.active = false
        open()
        compose.onNodeWithTag("mail-turn-on").performClick()
        waitFor("mail-list")
        assertEquals(1, server.sent("POST", "/activate").size)
    }

    @Test fun searchingAndArchivingAskTheServer() {
        open()
        waitForText("Reforma da cozinha")
        compose.onNodeWithTag("mail-search").performTextInput("piso novo")
        compose.onNodeWithTag("mail-search").performImeAction()
        until { server.calls.any { it.query.orEmpty().contains("q=piso%20novo") } }
        waitForText("Reforma da cozinha")
        compose.onNodeWithText("Reforma da cozinha").performClick()
        waitFor("mail-subject")
        compose.onNodeWithContentDescription("Arquivar").performClick()
        until { "m1" in server.gone }
        waitFor("mail-list")
        compose.onNodeWithText("Reforma da cozinha").assertDoesNotExist()
        assertEquals("""{"messageIds":["m1"],"action":"archive"}""", server.sent("POST", "/actions").single().body)
    }

    @Test fun theSamePlaceOrSearchAgainReadsAgain() {
        open()
        waitForText("Reforma da cozinha")
        repeat(2) {
            compose.onNodeWithTag("mail-search").performTextReplacement("piso")
            compose.onNodeWithTag("mail-search").performImeAction()
            waitForText("Reforma da cozinha")
        }
        until { server.calls.count { it.query.orEmpty().contains("q=piso") } == 2 }
    }

    @Test fun outsideImagesWaitForThePerson() {
        open()
        waitForText("Reforma da cozinha")
        compose.onNodeWithText("Reforma da cozinha").performClick()
        waitFor("mail-show-images")
        val reads = { server.calls.filter { it.path.endsWith("/messages/m1") }.map { it.query } }
        assertEquals(listOf<String?>(null), reads())
        save("mensagem-claro")
        compose.onNodeWithTag("mail-show-images").performClick()
        compose.waitUntil(10_000) { compose.onAllNodesWithTag("mail-show-images").fetchSemanticsNodes().isEmpty() }
        assertEquals("images=1", reads().last())
    }

    @Test fun aReplyWithCopiesIsSentOnlyAfterTheQuestion() {
        open()
        waitForText("Reforma da cozinha")
        compose.onNodeWithText("Reforma da cozinha").performClick()
        waitFor("mail-reply")
        compose.onNodeWithTag("mail-reply").performClick()
        waitFor("mail-answer-Reply")
        compose.onNodeWithTag("mail-answer-Reply").performClick()
        waitFor("mail-copies")
        compose.onNodeWithTag("mail-copies").performScrollTo().performClick()
        type("mail-cc", "caio@example.com")
        type("mail-bcc", "dani@example.com")
        compose.onNodeWithTag("mail-send").performClick()
        waitFor("mail-confirm-send")
        compose.onNode(hasText("dani@example.com") and hasTestTag("mail-bcc").not()).assertIsDisplayed()
        save("confirmar-claro", dialog = true)
        assertEquals(0, server.sent("POST", "/send").size)
        compose.onNodeWithTag("mail-confirm-cancel").performClick()
        compose.waitForIdle()
        assertEquals(0, server.sent("POST", "/send").size)
        compose.onNodeWithTag("mail-send").performClick()
        waitFor("mail-confirm")
        compose.onNodeWithTag("mail-confirm").performClick()
        waitFor("mail-list")
        val written = JsonValue.parse(server.sent("POST", "/drafts").first().body)!!
        assertEquals("m1", written["replyTo"]?.stringValue)
        assertEquals("Re: Reforma da cozinha", written["subject"]?.stringValue)
        assertEquals("bia@example.com", written["to"]?.arrayValue?.single()?.get("address")?.stringValue)
        assertEquals(1, server.sent("POST", "/send").size)
    }

    @Test fun anOlderServerOffersNoForwardAndNoFilters() {
        open()
        waitForText("Reforma da cozinha")
        compose.onAllNodesWithTag("mail-filters").assertCountEquals(0)
        compose.onNodeWithText("Reforma da cozinha").performClick()
        waitFor("mail-reply")
        compose.onNodeWithTag("mail-reply").performClick()
        waitFor("mail-answer-ReplyAll")
        compose.onAllNodesWithTag("mail-answer-Forward").assertCountEquals(0)
        compose.onNodeWithTag("mail-answer-ReplyAll").performClick()
        waitFor("mail-cc")
        compose.onNodeWithTag("mail-cc").assertTextContains("caio@example.com")
    }

    @Test fun aForwardedMessageBringsItsFilesAndSaysWhatStayedOut() {
        server.features = listOf("forward")
        open()
        waitForText("Reforma da cozinha")
        compose.onNodeWithText("Reforma da cozinha").performClick()
        waitFor("mail-reply")
        compose.onNodeWithTag("mail-reply").performClick()
        waitFor("mail-answer-Forward")
        compose.onNodeWithTag("mail-answer-Forward").performClick()
        waitForText("video.mp4")
        save("encaminhar-claro")
        val created = JsonValue.parse(server.sent("POST", "/drafts").single().body)!!
        assertEquals("m1", created["forward"]?.stringValue)
        assertNull(created["replyTo"])
        assertTrue("caio@example.com" in created["text"]!!.stringValue!!)
        compose.onNodeWithTag("mail-send").assertIsNotEnabled()
        assertEquals(0, server.sent("POST", "/send").size)
    }

    @Test fun aFilterIsWrittenInTheSearchAndAnAccountThatCannotDoItIsNamed() {
        server.features = listOf("search")
        server.accounts = 2
        server.noSearch = setOf("a2")
        open()
        waitForText("Reforma da cozinha")
        compose.onNodeWithTag("mail-filters").performClick()
        waitForText("Últimos 7 dias")
        compose.onNodeWithText("Últimos 7 dias").performClick()
        compose.onNodeWithTag("mail-search").performImeAction()
        waitForText("Esta busca não funciona em: ana@studio.example.com")
        assertTrue(server.calls.any { it.query.orEmpty().contains("newer_than") })
        compose.onNodeWithText("Reforma da cozinha").assertIsDisplayed()
    }

    @Test fun aDraftFromAnotherDeviceContinuesHere() {
        server.draft = """{"id":"d1","accountId":"a1","to":[{"name":"Bia","address":"bia@example.com"}],"cc":[],"bcc":[],"subject":"Do computador","text":"Metade","isReply":false,
            "attachments":[],"state":"draft","revision":5,"digest":"digest-5","updatedAt":"2026-12-22T13:00:00.000Z"}"""
        open()
        waitFor("mail-place")
        compose.onNodeWithTag("mail-place").performClick()
        waitFor("mail-places")
        compose.onNodeWithText("Rascunhos").performClick()
        waitFor("mail-draft")
        compose.onNodeWithTag("mail-draft").performClick()
        waitFor("mail-body")
        compose.onNodeWithTag("mail-body").performTextReplacement("Metade e o resto")
        until { server.sent("PUT", "/drafts/d1").isNotEmpty() }
        val saved = JsonValue.parse(server.sent("PUT", "/drafts/d1").last().body)!!
        assertEquals("Metade e o resto", saved["text"]?.stringValue)
        assertEquals("Do computador", saved["subject"]?.stringValue)
        assertEquals(5, saved["revision"]?.numberValue?.toInt())
    }

    @Test fun aWrongAddressIsSaidAndNothingIsSent() {
        open()
        waitFor("mail-new")
        compose.onNodeWithTag("mail-new").performClick()
        waitFor("mail-to")
        compose.onNodeWithTag("mail-send").assertIsNotEnabled()
        type("mail-to", "bia@")
        compose.onNodeWithTag("mail-send").performClick()
        waitForText("Um dos endereços")
        assertEquals(0, server.sent("POST", "/send").size)
    }

    @Test fun connectingSendsThePasswordOnceAndForgetsIt() {
        server.accounts = 0
        open()
        waitFor("mail-connect")
        compose.onNodeWithTag("mail-connect").performScrollTo().performClick()
        assertEquals("nothing goes without an address", 0, server.sent("POST", "/accounts").size)
        type("mail-address", "ana@example.com")
        type("mail-password", "not-a-real-one")
        server.refuse = "POST /accounts" to "mail_sign_in_failed"
        compose.onNodeWithTag("mail-connect").performScrollTo().performClick()
        waitForText("Use uma senha de app")
        compose.onAllNodes(hasText("not-a-real-one")).assertCountEquals(0)
        server.refuse = null
        type("mail-password", "not-a-real-one")
        compose.onNodeWithTag("mail-connect").performScrollTo().performClick()
        waitFor("mail-list")
        assertEquals("not-a-real-one", JsonValue.parse(server.sent("POST", "/accounts").last().body)!!["password"]?.stringValue)
    }

    @Test fun gmailLabelsInLight() = labels(dark = false)
    @Test fun gmailLabelsInDark() = labels(dark = true)

    /** Nested labels open branch by branch, and the short list keeps the one being read. */
    private fun labels(dark: Boolean) {
        val end = if (dark) "escuro" else "claro"
        fun inSheet(text: String) = compose.onNode(hasText(text) and hasAnyAncestor(isDialog()))
        fun choosePlace() {
            compose.onNodeWithTag("mail-place").performClick()
            waitFor("mail-places")
            // The sheet starts half open; what sits under the fold shows once it is pulled up.
            compose.onNodeWithTag("mail-places").performTouchInput { swipeUp() }
        }
        server.provider = "gmail"
        server.folders = listOf("INBOX" to "inbox", "SENT" to "sent", "SPAM" to "junk", "TRASH" to "trash")
            .map { (name, role) -> """{"path":"$name","name":"$name","role":"$role","unread":0}""" }
            .plus(listOf("L1" to "Projetos", "L2" to "Projetos/2026", "L3" to "Projetos/2026/Recibos", "L4" to "Clientes/Ana")
                .map { (path, name) -> """{"path":"$path","name":"$name","role":"other","unread":2}""" })
            .joinToString(",", "[", "]")
        open(dark)
        waitForText("Reforma da cozinha")
        choosePlace()
        inSheet("2026").assertDoesNotExist()
        compose.onNodeWithContentDescription("Expandir Projetos").performScrollTo().performClick()
        compose.onNodeWithContentDescription("Expandir Projetos/2026").performScrollTo().performClick()
        inSheet("Recibos").performScrollTo().assertIsDisplayed()
        save("marcadores-$end", dialog = true)
        inSheet("Recibos").performClick()
        until { server.calls.any { it.path.endsWith("/messages") && it.query.orEmpty().contains("folder=L3") } }

        choosePlace()
        compose.onNodeWithTag("mail-compact").performClick()
        inSheet("Rascunhos").assertDoesNotExist()
        inSheet("Projetos").assertDoesNotExist()
        inSheet("Projetos/2026/Recibos").performScrollTo().assertIsDisplayed()
        save("lista-curta-$end", dialog = true)
        compose.onNodeWithTag("mail-compact").performScrollTo().performClick()
        inSheet("Projetos").performScrollTo().assertIsDisplayed()
    }

    @Test fun lightPictures() = pictures(dark = false)
    @Test fun darkPictures() = pictures(dark = true)

    private fun pictures(dark: Boolean) {
        val end = if (dark) "escuro" else "claro"
        server.accounts = 2
        open(dark)
        waitForText("Recibo de novembro")
        save("lista-$end")
        compose.onNodeWithTag("mail-place").performClick()
        waitFor("mail-places")
        save("pastas-$end", dialog = true)
        compose.onNode(hasText("Todas as contas") and hasAnyAncestor(isDialog())).performClick()
        waitForText("Reforma da cozinha")
        compose.onNodeWithTag("mail-new").performClick()
        waitFor("mail-to")
        type("mail-to", "Bia Souza <bia@example.com>")
        type("mail-subject-field", "Visita na sexta")
        type("mail-body", "Oi, Bia! Pode ser às 15h?")
        waitForText("Rascunho salvo")
        save("escrever-$end")
    }

    private fun save(name: String, dialog: Boolean = false) {
        val dir = System.getenv("MAIL_SHOTS_DIR") ?: return
        val node = if (dialog) compose.onNode(isDialog()) else compose.onRoot()
        File(dir).mkdirs()
        File(dir, "$name.png").outputStream().use { node.captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it) }
    }
}
