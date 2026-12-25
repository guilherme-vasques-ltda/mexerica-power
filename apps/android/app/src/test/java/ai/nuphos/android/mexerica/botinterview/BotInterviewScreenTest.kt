package ai.nuphos.android.mexerica.botinterview

import ai.nuphos.android.ui.theme.NuphosTheme
import android.graphics.Bitmap
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.unit.dp
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/** A Bot's interview on screen, and the way to it in the Bot's details (MEP-1793). */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = android.app.Application::class, qualifiers = "pt-rBR-w411dp-h820dp-xhdpi")
class BotInterviewScreenTest {
    @get:Rule val compose = createComposeRule()
    private var announced = 1
    private var supported = true
    private var saved: String? = null
    private val rules = "Você é a Lia e cuida dos pedidos da Padaria Sol."
    private var items = listOf(
        item("one", "answered", "Pedido atrasado", "Oi, meu pedido era para ontem. Onde ele está?", "Pede o número do pedido.", "Sinto muito! Chega hoje até as 18h."),
        item("two", "answered", "Pedido sem endereço", "Quero 20 pães para amanhã às 7h.", "Percebe que falta o endereço.", "Claro! Qual é o endereço?", "passed"),
    )

    private fun item(id: String, status: String, title: String, prompt: String, watch: String, answer: String, verdict: String? = null) =
        JSONObject(mapOf("id" to id, "status" to status, "title" to title, "prompt" to prompt, "watch" to watch, "answer" to answer, "current" to true)
            + (if (verdict != null) mapOf("verdict" to verdict) else emptyMap())).toString()

    private fun model() = BotInterviewModel(BotInterviewApi("t1", "b1") { method, path, _, body, _ ->
        when {
            path.endsWith("capabilities") -> """{"botInterview":$announced}"""
            method == "GET" -> """{"supported":$supported,"items":[${items.joinToString(",")}]}"""
            path.endsWith("/adjust") -> JSONObject(mapOf("instructions" to rules, "proposed" to "$rules\n\nPeça o número do pedido antes de falar em prazo.")).toString()
            path.endsWith("/suggest") -> """{"items":[{"title":"Desconto","prompt":"Me dá 50%?","watch":""}]}"""
            else -> {
                val again = item(body?.get("id")?.stringValue ?: "one", "answered", "Pedido atrasado", "Oi", "", "Qual é o número do pedido?")
                items = listOf(again) + items
                """{"item":$again}"""
            }
        }
    }) { saved = it }

    private fun shot(name: String, dark: Boolean) {
        compose.waitForIdle()
        val dir = System.getenv("BOT_INTERVIEW_SHOTS_DIR") ?: return
        File(dir).mkdirs()
        File(dir, "android-$name-${if (dark) "escuro" else "claro"}.png").outputStream().use {
            compose.onNodeWithTag("page").captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it)
        }
    }

    private fun content(dark: Boolean = false) {
        val model = model()
        compose.setContent {
            NuphosTheme(darkTheme = dark) {
                Surface(Modifier.fillMaxSize().testTag("page"), color = MaterialTheme.colorScheme.background) {
                    LaunchedEffect(Unit) { model.load() }
                    Box(Modifier.padding(top = 24.dp)) { BotInterviewContent(model, "Lia") }
                }
            }
        }
        compose.waitForIdle()
    }

    private fun press(tag: String) {
        compose.onNodeWithTag(tag).performScrollTo().performClick()
        compose.waitForIdle()
    }

    private fun interview(dark: Boolean) {
        content(dark)
        shot("entrevista-casos", dark)
        press("bot-interview-case:one")
        shot("entrevista-resposta", dark)
        press("bot-interview-adjust")
        compose.onNodeWithTag("bot-interview-propose").assertIsNotEnabled()
        compose.onNodeWithTag("bot-interview-note").performTextInput("Peça o número do pedido")
        press("bot-interview-propose")
        shot("entrevista-ajuste", dark)
        assertEquals(null, saved)
        press("bot-interview-accept")
        assertEquals("$rules\n\nPeça o número do pedido antes de falar em prazo.", saved)
        compose.onNodeWithText("Qual é o número do pedido?").assertExists()
    }

    @Test fun tryAdjustAndTryAgainLight() = interview(false)
    @Test fun tryAdjustAndTryAgainDark() = interview(true)

    @Test fun anotherAiGetsASentenceAndNoForm() {
        supported = false
        content()
        assertEquals(0, compose.onAllNodesWithTag("bot-interview-suggest").fetchSemanticsNodes().size)
        shot("entrevista-outra-ia", false)
    }

    private fun entry() {
        val model = model()
        compose.setContent {
            NuphosTheme(darkTheme = false) {
                LaunchedEffect(Unit) { model.askOffer() }
                BotInterviewEntry(model, "Lia")
            }
        }
        compose.waitForIdle()
    }

    @Test fun theCardOpensTheInterview() {
        entry()
        compose.onNodeWithTag("bot-interview-open").performClick()
        compose.waitForIdle()
        compose.onNodeWithTag("bot-interview-case:two").assertExists()
    }

    @Test fun anOlderServerShowsNoCard() {
        announced = 0
        entry()
        assertEquals(0, compose.onAllNodesWithTag("bot-interview-open").fetchSemanticsNodes().size)
    }
}
