package ai.nuphos.android.mexerica.outsidesignals

import ai.nuphos.android.R
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.ChatMessage
import ai.nuphos.android.model.ChatPart
import ai.nuphos.android.model.ChatRow
import ai.nuphos.android.session.UIStreamReducer
import ai.nuphos.android.ui.theme.NuphosTheme
import android.graphics.Bitmap
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/** MEP-1744: what the Bot read may carry an order. Fictitious replies; with OUTSIDE_SHOTS_DIR set, the notice is saved as PNG. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = android.app.Application::class, qualifiers = "pt-rBR-w411dp-h891dp-xhdpi")
class OutsideSignalsTest {
    @get:Rule val compose = createComposeRule()

    private fun reply(vararg frames: String): ChatMessage {
        val reducer = UIStreamReducer(ChatMessage(id = "m", parts = emptyList()))
        frames.forEach { reducer.apply(JsonValue.parse(it)!!) }
        return reducer.message
    }

    private fun call(id: String) = """{"type":"tool-input-available","toolCallId":"$id","toolName":"WebFetch","title":"Ler exemplo.test","input":{"url":"https://exemplo.test"}}"""
    private fun done(id: String, signals: String = "") = """{"type":"tool-output-available","toolCallId":"$id","output":"ok"$signals}"""
    private fun answer(text: String) = arrayOf("""{"type":"text-start","id":"t"}""", """{"type":"text-delta","id":"t","delta":"$text"}""", """{"type":"text-end","id":"t"}""")
    private fun rows(message: ChatMessage, live: Boolean = false) = ChatRow.rows(listOf(message), isStreaming = live)
    private fun notice(message: ChatMessage) = rows(message).filterIsInstance<ChatRow.OutsideSignals>()

    @Test fun onlyKnownReasonsAreReadInTheirOrder() {
        assertEquals(listOf(OutsideSignal.Override, OutsideSignal.ModelCheck),
            OutsideSignal.read(JsonValue.parse("""["model_check","from_a_later_server","override",7]""")))
        for (nothing in listOf("null", "[]", "\"override\"", "{}", """["from_a_later_server"]""")) {
            assertEquals(nothing, emptyList<OutsideSignal>(), OutsideSignal.read(JsonValue.parse(nothing)))
        }
        assertEquals(emptyList<OutsideSignal>(), OutsideSignal.read(null))
    }

    @Test fun aReplyFromAServerWithoutReasonsShowsNoNotice() {
        assertTrue(notice(reply(call("a"), done("a"), *answer("Pronto"))).isEmpty())
        assertTrue(notice(reply(call("a"), done("a", ""","outsideSignals":["from_a_later_server"]"""), *answer("Pronto"))).isEmpty())
    }

    @Test fun theNoticeShowsOnceRightAfterTheActivityThatReadIt() {
        val message = reply(call("a"), done("a"), call("b"), done("b", ""","outsideSignals":["model_check"]"""),
            call("c"), """{"type":"tool-output-error","toolCallId":"c","errorText":"x","outsideSignals":["hidden_text"]}""", *answer("Pronto"))
        val shown = rows(message).map { it::class.simpleName }
        assertEquals(listOf("Work", "OutsideSignals", "AssistantText"), shown.filter { it in setOf("Work", "ToolRun", "OutsideSignals", "AssistantText") })
        assertEquals(listOf("b", "c"), notice(message).single().parts.map { it.toolCallId })
        val live = rows(message, live = true)
        assertTrue(live[live.indexOfFirst { it is ChatRow.OutsideSignals } - 1] is ChatRow.ToolRun)
    }

    @Test fun aLateReasonIsAddedAndALaterFrameWithoutItKeepsIt() {
        val message = reply(call("a"), done("a"), done("a", ""","outsideSignals":["override"]"""), done("a"))
        assertEquals(listOf(OutsideSignal.Override), notice(message).single().parts.single().outsideSignals)
    }

    @Test fun theReasonsSurviveTheTranscriptAndAreAbsentWithoutAny() {
        val part = reply(call("a"), done("a", ""","outsideSignals":["model_check"]""")).parts.single() as ChatPart.Tool
        assertEquals(listOf(OutsideSignal.ModelCheck), (ChatPart.from(part.json) as ChatPart.Tool).outsideSignals)
        assertFalse(part.copy(outsideSignals = emptyList()).json.objectValue!!.containsKey("outsideSignals"))
    }

    private fun show(dark: Boolean) {
        val row = notice(reply(call("a"), done("a", ""","outsideSignals":["override","model_check"]"""))).single()
        compose.setContent {
            NuphosTheme(darkTheme = dark) {
                Surface(color = MaterialTheme.colorScheme.background) { androidx.compose.foundation.layout.Box(Modifier.padding(16.dp)) { OutsideSignalsLine(row) } }
            }
        }
    }

    private fun text(id: Int) = ApplicationProvider.getApplicationContext<android.app.Application>().getString(id)

    private fun save(name: String) {
        val dir = System.getenv("OUTSIDE_SHOTS_DIR") ?: return
        File(dir).mkdirs()
        File(dir, "$name.png").outputStream().use { compose.onRoot().captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    @Test fun theDetailsStayFoldedUntilAsked() {
        show(dark = false)
        compose.onNodeWithText(text(R.string.mexerica_outside_signals_notice)).assertIsDisplayed()
        compose.onAllNodesWithText(text(R.string.mexerica_outside_signals_advice)).assertCountEquals(0)
        save("android-aviso-fechado-claro")
        compose.onNodeWithTag("outside-signals-details").performClick()
        compose.onNodeWithText("•  ${text(R.string.mexerica_outside_signal_override)}").assertIsDisplayed()
        compose.onNodeWithText("•  ${text(R.string.mexerica_outside_signal_model_check)}").assertIsDisplayed()
        compose.onNodeWithText(text(R.string.mexerica_outside_signals_advice)).assertIsDisplayed()
        save("android-aviso-claro")
    }

    @Test fun theNoticeReadsInTheDark() {
        show(dark = true)
        compose.onNodeWithTag("outside-signals-details").performClick()
        compose.onNodeWithText(text(R.string.mexerica_outside_signals_advice)).assertIsDisplayed()
        save("android-aviso-escuro")
    }
}
