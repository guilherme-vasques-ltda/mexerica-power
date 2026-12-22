package ai.nuphos.android.mexerica.chatui

import ai.nuphos.android.ui.theme.NuphosTheme
import android.content.ClipboardManager
import android.content.Context
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], application = android.app.Application::class, qualifiers = "pt-rBR-w411dp-h891dp")
class ReplyCardViewsTest {
    @get:Rule val compose = createComposeRule()

    @Test
    fun copyPutsOnlyTheMessageOnTheClipboardAndOpensNothing() {
        val body = "Oi, Ana!\n[clique](https://exemplo.com)"
        compose.setContent { NuphosTheme(darkTheme = false) { MessageDraftView(MessageDraft("ana@exemplo.com", "Reunião", body)) } }
        compose.onNodeWithText("Para").assertIsDisplayed()
        compose.onNodeWithText("Assunto").assertIsDisplayed()
        compose.onNodeWithText(body).assertIsDisplayed()
        compose.onNodeWithTag("message-draft-copy").performClick()
        val context = ApplicationProvider.getApplicationContext<android.app.Application>()
        val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        assertEquals(body, clipboard.primaryClip!!.getItemAt(0).text.toString())
        assertNull(shadowOf(context).nextStartedActivity)
    }

    @Test
    fun eachItemSaysItsSituationInWords() {
        val list = StatusList("Envio", listOf(
            StatusList.Item("Loja Sul", StatusList.Status.Failed, "Senha recusada"),
            StatusList.Item("Loja Centro", StatusList.Status.Done, null),
        ))
        compose.setContent { NuphosTheme(darkTheme = true) { StatusListView(list) } }
        compose.onNodeWithText("Falhou 1 · Pronto 1").assertIsDisplayed()
        val failed = compose.onNodeWithText("Loja Sul").fetchSemanticsNode().config.getOrNull(SemanticsProperties.Text)!!
        assertEquals(listOf("Loja Sul", "Senha recusada", "Falhou"), failed.map { it.text })
    }
}
