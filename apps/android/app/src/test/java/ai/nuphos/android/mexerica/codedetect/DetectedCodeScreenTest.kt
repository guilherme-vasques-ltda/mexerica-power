package ai.nuphos.android.mexerica.codedetect

import ai.nuphos.android.ui.chat.UserMessageBubble
import ai.nuphos.android.ui.components.MarkdownText
import ai.nuphos.android.ui.theme.NuphosTheme
import android.content.ClipboardManager
import android.content.Context
import android.graphics.Bitmap
import android.view.View
import android.view.ViewGroup
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.unit.dp
import java.io.File
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** Code written in a message, on screen: from a person, from an Agent and in a shared conversation. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = android.app.Application::class, qualifiers = "pt-rBR-w411dp-h891dp-xhdpi")
class DetectedCodeScreenTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private val short = "O servidor devolveu {\"id\":12345678901234567890,\"ok\":true}, e agora?"
    private val long = "/editar {\"mode\":\"preview-only\",\"cena\":\"assinatura\",\"projeto\":{\"objetivo\":\"Lançar o Limonada, suco fictício que nunca existiu fora da prova do produto.\"," +
        "\"formato\":\"9:16\",\"marca\":{\"nome\":\"Limonada\",\"papel\":\"#fff3df\"},\"segundos\":13,\"cenas\":[{\"ritmo\":[0.1,0.1,0.8,0.8],\"texto\":\"TEM SUCO\",\"fala\":\"\"},{\"ritmo\":[0.2,0.4],\"texto\":\"NA GELADEIRA\",\"fala\":\"oi\"}]}}"

    @After fun on() = DetectCodePreference.set(true)

    private fun show(dark: Boolean = false, content: @Composable () -> Unit) = compose.setContent {
        NuphosTheme(darkTheme = dark) {
            Surface(Modifier.fillMaxWidth().testTag("page"), color = MaterialTheme.colorScheme.background) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) { content() }
            }
        }
    }

    private fun shot(name: String) {
        compose.waitForIdle()
        val dir = System.getenv("CODE_SHOTS_DIR") ?: return
        File(dir).mkdirs()
        File(dir, "$name.png").outputStream().use {
            compose.onNodeWithTag("page").captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it)
        }
    }

    /** What the blocks on screen say, in order. */
    private fun blocks(): List<String> {
        compose.waitForIdle()
        fun views(view: View): List<TextView> =
            if (view is TextView) listOf(view) else (view as? ViewGroup)?.let { group -> (0 until group.childCount).flatMap { views(group.getChildAt(it)) } }.orEmpty()
        return views(compose.activity.window.decorView).filter { it.isTextSelectable }.map { it.text.toString() }
    }

    private fun waitForBlock() = compose.waitUntil(10_000) { compose.onAllNodesWithTag("detected-code").fetchSemanticsNodes().isNotEmpty() }

    private fun conversation(name: String, dark: Boolean) {
        show(dark) {
            UserMessageBubble(long)
            MarkdownText(short, detectCode = true)
        }
        waitForBlock()
        compose.waitUntil(10_000) { blocks().size == 2 }
        shot(name)
    }

    @Test fun light() = conversation("claro", false)
    @Test fun dark() = conversation("escuro", true)

    @Test fun before() {
        DetectCodePreference.set(false)
        show { UserMessageBubble(long); MarkdownText(short, detectCode = true) }
        compose.onAllNodesWithTag("detected-code").assertCountEquals(0)
        compose.waitUntil(10_000) { compose.onAllNodesWithTag("markdown-code-block").fetchSemanticsNodes().isEmpty() }
        shot("antes")
    }

    @Test fun aLongBlockOpensAndCopiesWhole() {
        show { UserMessageBubble(long) }
        val whole = formatCode("json", long.removePrefix("/editar "))
        assertEquals(firstLines(whole), blocks().single())
        compose.onNodeWithTag("code-block-copy").performClick()
        val clipboard = compose.activity.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        assertEquals(whole, clipboard.primaryClip!!.getItemAt(0).text.toString())
        compose.onNodeWithText("Mostrar tudo").performClick()
        assertEquals(whole, blocks().single())
        shot("aberto")
        compose.onNodeWithText("Mostrar menos").performClick()
        assertEquals(firstLines(whole), blocks().single())
    }

    @Test fun aSharedConversationBubbleFitsTheBlock() {
        show(true) {
            Surface(Modifier.width(IntrinsicSize.Max), color = MaterialTheme.colorScheme.surfaceVariant) {
                Column(Modifier.padding(12.dp)) { MarkdownText("Rode isto:\n\nnpm install --save-dev typescript\n\n<ul class=\"lista\"><li>Café</li><li>Pão</li></ul>", compact = true, detectCode = true) }
            }
        }
        waitForBlock()
        assertEquals(listOf("npm install --save-dev typescript", "<ul class=\"lista\">\n  <li>Café</li>\n  <li>Pão</li>\n</ul>"), blocks())
        shot("canal")
    }

    @Test fun aReplyBeingWrittenKeepsItsBlock() {
        var text by mutableStateOf("")
        show { MarkdownText(text, streaming = true, detectCode = true) }
        // A line counts as finished once the next one starts.
        val reply = "$short\n\nPronto, é isso."
        val complete = short.length + 2
        for (end in 1..complete) {
            text = reply.take(end)
            compose.waitForIdle()
        }
        waitForBlock()
        for (end in complete..reply.length) {
            text = reply.take(end)
            compose.waitForIdle()
            compose.onNodeWithTag("detected-code").assertExists("gone at $end")
        }
    }

    @Test fun aHugeMessageOpens() {
        val rows = "{\"rows\":[" + (0 until 8_000).joinToString(",") { "{\"id\":$it,\"texto\":\"linha $it\"}" } + "]}"
        show { UserMessageBubble(rows) }
        compose.onNodeWithTag("detected-code-toggle").performClick()
        assertEquals(formatCode("json", rows), blocks().single())
        compose.onAllNodesWithTag("detected-code").onFirst().assertExists()
    }

    @Test fun theSettingTurnsItOff() {
        show { DetectCodeSetting(); UserMessageBubble(short) }
        shot("ajuste")
        compose.onNodeWithTag("mexerica-detect-code").performClick()
        compose.onAllNodesWithTag("detected-code").assertCountEquals(0)
        compose.onNodeWithText(short).assertExists()
    }

    private val people = "[{\"id\":12345678901234567890,\"nome\":\"Ana\",\"cidade\":\"Recife\",\"total\":12.50},{\"id\":2,\"nome\":\"Bia\",\"cidade\":\"Rio de Janeiro\",\"total\":7.00}]"
    private val order = "{\"pedido\":7,\"cliente\":{\"nome\":\"Ana\",\"cidade\":\"Recife\"},\"itens\":[\"Café\",\"Pão\"],\"obs\":\"\"}"
    private val sheet = "produto;preço;estoque\nCafé;12,90;40\nPão;8,50;12\nSuco;6,00;31"
    private val notes = "~~~markdown\n# Lista de compras\n\nPara a **festa**:\n\n- Café\n- Pão\n\n| Item | Valor |\n| --- | --- |\n| Café | 12,90 |\n~~~"

    private fun views(name: String, dark: Boolean, vararg messages: String) {
        show(dark) { messages.forEach { if (it == notes) MarkdownText(it, detectCode = true) else UserMessageBubble(it) } }
        compose.waitUntil(10_000) { compose.onAllNodesWithText("Visualizar").fetchSemanticsNodes().size == messages.size }
        shot("$name-codigo")
        repeat(messages.size) { compose.onAllNodesWithText("Visualizar")[it].performClick() }
        compose.waitUntil(10_000) { compose.onAllNodesWithTag("code-view").fetchSemanticsNodes().size == messages.size }
        if (notes in messages) compose.waitUntil(10_000) { compose.onAllNodesWithText("Lista de compras").fetchSemanticsNodes().isNotEmpty() }
        shot("$name-visualizar")
    }

    @Test fun viewsInLight() = views("ver-claro", false, order, people, sheet)
    @Test fun viewsInDark() = views("ver-escuro", true, order, people, sheet)
    @Test fun markdownInLight() = views("texto-claro", false, notes)
    @Test fun markdownInDark() = views("texto-escuro", true, notes)

    @Test fun visualizingShowsTheDataAndCopyStillTakesTheCode() {
        show { UserMessageBubble(order) }
        compose.onNodeWithTag("code-view").assertDoesNotExist()
        compose.onNodeWithText("Visualizar").performClick()
        compose.onNodeWithText("Recife").assertExists()
        compose.onNodeWithTag("detected-code").assertDoesNotExist()
        compose.onNodeWithText("cliente").performClick()
        compose.onNodeWithText("Recife").assertDoesNotExist()
        compose.onNodeWithTag("code-block-copy").performClick()
        val clipboard = compose.activity.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        assertEquals(formatCode("json", order), clipboard.primaryClip!!.getItemAt(0).text.toString())
        compose.onNodeWithText("Código").performClick()
        compose.onNodeWithTag("detected-code").assertExists()
    }

    @Test fun aLongTableIsDrawnAPartAtATime() {
        show { UserMessageBubble("nome,total,dia\n" + (1..400).joinToString("\n") { "Pessoa $it,$it,1" }) }
        compose.onNodeWithText("Visualizar").performClick()
        compose.onNodeWithText("Pessoa 50").assertExists()
        compose.onNodeWithText("Pessoa 51").assertDoesNotExist()
        compose.onNodeWithTag("code-view-more").performSemanticsAction(SemanticsActions.OnClick)
        compose.onNodeWithText("Pessoa 150").assertExists()
    }

    @Test fun codeWithoutAViewHasNoSwitch() {
        show { MarkdownText("~~~html\n<p class=\"a\">oi</p>\n~~~\n\nnpm install --save-dev typescript\n\nfim", detectCode = true) }
        waitForBlock()
        compose.onAllNodesWithTag("code-switch").assertCountEquals(0)
    }
}
