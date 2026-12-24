package ai.nuphos.android.mexerica.actalone

import ai.nuphos.android.ui.profile.ProfileContent
import ai.nuphos.android.ui.profile.PushedPage
import ai.nuphos.android.ui.theme.NuphosTheme
import android.graphics.Bitmap
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertHeightIsAtLeast
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.unit.dp
import java.io.File
import java.time.Instant
import java.time.temporal.ChronoUnit
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** MEP-1707 on screen: the chat line, the choices in Account and the changes page. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = android.app.Application::class, qualifiers = "pt-rBR-w411dp-h891dp-xhdpi")
class ActAloneScreenTest {
    @get:Rule val compose = createComposeRule()

    private class Server(val announces: Boolean = true, val answer: ActionState = ActionState.Undone) : ActAloneSource {
        var settings = AloneSettings(false, setOf(AloneKind.Person))
        val calls = mutableListOf<String>()
        override suspend fun offered() = announces
        override suspend fun settings() = settings
        override suspend fun turnOff(off: Boolean) = settings.copy(off = off).also { settings = it; calls += "off:$off" }
        override suspend fun askFirst(kind: AloneKind, ask: Boolean) =
            settings.copy(ask = if (ask) settings.ask + kind else settings.ask - kind).also { settings = it; calls += "ask:${kind.raw}:$ask" }
        override suspend fun state(id: String) = ActionState.Done
        override suspend fun undo(id: String) = answer.also { calls += "undo:$id" }
        override suspend fun changes(since: Instant, cursor: String?): AlonePage {
            val now = Instant.now()
            fun entry(id: String, days: Long, title: String, kind: AloneKind, bot: String?, name: String?, change: AloneChange, undo: Boolean = true) =
                AloneEntry(id, now.minus(days, ChronoUnit.DAYS), title, kind, bot, name, listOf(change), id.takeIf { undo })
            return AlonePage(listOf(
                entry("a", 0, "Viagem para Salvador", AloneKind.Rename, "berga", null, AloneChange("name", "Nova conversa", "Viagem para Salvador")),
                entry("b", 0, "Ana Souza", AloneKind.Person, "b1", "Vendas", AloneChange("contact", "(11) 90000-0001", "(11) 90000-0002"), undo = false),
                entry("c", 3, "Lista de compras", AloneKind.Note, null, null, AloneChange("body", "Café", "Café e leite")),
            ), "next")
        }
    }

    private fun show(dark: Boolean = false, content: @Composable () -> Unit) = compose.setContent {
        NuphosTheme(darkTheme = dark) {
            Surface(Modifier.fillMaxWidth().testTag("page"), color = MaterialTheme.colorScheme.background) { content() }
        }
    }

    private fun shot(name: String) {
        compose.waitForIdle()
        val dir = System.getenv("ALONE_SHOTS_DIR") ?: return
        File(dir).mkdirs()
        File(dir, "$name.png").outputStream().use {
            compose.onNodeWithTag("page").captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it)
        }
    }

    private fun lines(theme: String, dark: Boolean) {
        val server = Server()
        val items = listOf(
            ActedItem("a", "t", AloneKind.Rename, "", listOf(AloneChange("name", "Nova conversa", "Viagem para Salvador"))),
            ActedItem("b", "t", AloneKind.Person, "Ana Souza", listOf(AloneChange("contact", "(11) 90000-0001", "(11) 90000-0002"), AloneChange("category", "Cliente", "Fornecedora"))),
            ActedItem("c", "t", AloneKind.Note, "Lista de compras", listOf(AloneChange("title", "Compras", "Lista de compras"))),
        )
        val late = Server(answer = ActionState.Changed)
        val undos = items.map { UndoModel(it.id, it.kind, if (it.id == "c") late else server).apply { offer() } }
        runBlocking { undos.last().undo() }
        var refreshed = 0
        show(dark) {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                items.zip(undos).forEach { (item, undo) -> ActedLineContent(item, undo) { refreshed++ } }
            }
        }
        compose.onNodeWithText("Conversa renomeada: Nova conversa → Viagem para Salvador").assertIsDisplayed()
        compose.onNodeWithText("Mudou depois disso, então nada foi desfeito").assertIsDisplayed()
        compose.onAllNodesWithTag("acted-undo").assertCountEquals(2).onFirst().assertHeightIsAtLeast(48.dp)
        shot("android-1-conversa-$theme")
        compose.onAllNodesWithTag("acted-undo").onFirst().performClick()
        compose.waitForIdle()
        compose.onNodeWithText("Desfeito").assertIsDisplayed()
        assertEquals(1, refreshed)
        shot("android-2-desfeito-$theme")
        compose.onNodeWithTag("acted-ask-first").performClick()
        compose.waitForIdle()
        compose.onNodeWithText("A partir de agora, você será perguntado antes").assertIsDisplayed()
        assertEquals(listOf("undo:a", "ask:rename:true"), server.calls)
    }

    @Test fun lineLight() = lines("claro", false)
    @Test fun lineDark() = lines("escuro", true)

    private fun account(model: AloneSettingsModel, onChanges: () -> Unit = {}): @Composable () -> Unit = {
        androidx.compose.runtime.LaunchedEffect(model) { model.load() }
        PushedPage("Conta", {}, root = true) {
            ProfileContent(
                canWithdraw = true, consentBusy = false, consentError = null, onDevices = {}, onTwoFactor = {}, onPrivacy = {},
                onWithdraw = {}, onDeletion = {}, voiceSettings = {}, page = ai.nuphos.android.mexerica.settings.SettingsPage.Conversation, alone = model, onAloneChanges = onChanges,
            )
        }
    }

    private fun settings(theme: String, dark: Boolean) {
        val server = Server()
        var opened = 0
        show(dark, account(AloneSettingsModel(server)) { opened++ })
        compose.waitForIdle()
        compose.onNodeWithTag("alone-on").performScrollTo().assertIsOn()
        compose.onNodeWithTag("alone-ask-person").assertIsOn()
        compose.onNodeWithTag("alone-ask-note").assertIsOff()
        compose.onNodeWithText("Mudanças que dá para desfazer").performScrollTo().performClick()
        assertEquals(1, opened)
        shot("android-3-ajustes-$theme")
        compose.onNodeWithTag("alone-ask-note").performScrollTo().performClick()
        compose.waitForIdle()
        compose.onNodeWithTag("alone-on").performScrollTo().performClick()
        compose.waitForIdle()
        compose.onNodeWithTag("alone-on").assertIsOff()
        compose.onAllNodesWithTag("alone-ask-note").assertCountEquals(0)
        assertEquals(listOf("ask:note:true", "off:true"), server.calls)
    }

    @Test fun settingsLight() = settings("claro", false)
    @Test fun settingsDark() = settings("escuro", true)

    @Test fun anOlderServerShowsNoneOfIt() {
        show(content = account(AloneSettingsModel(Server(announces = false))))
        compose.waitForIdle()
        compose.onAllNodesWithTag("alone-on").assertCountEquals(0)
        compose.onAllNodesWithText("Mudanças que dá para desfazer").assertCountEquals(0)
    }

    private fun changes(name: String, dark: Boolean) {
        val server = Server()
        val model = AloneChangesModel(server)
        val undos = mutableMapOf<String, UndoModel>()
        show(dark) {
            androidx.compose.runtime.LaunchedEffect(model) { model.load() }
            PushedPage(androidx.compose.ui.res.stringResource(ai.nuphos.android.R.string.mexerica_alone_changes), {}) {
                AloneChangesContent(model, {}) { entry -> undos.getOrPut(entry.id) { UndoModel(entry.id, entry.kind!!, server).apply { offer() } } }
            }
        }
        compose.waitForIdle()
        compose.onAllNodesWithTag("acted-undo").assertCountEquals(2)
        shot(name)
        compose.onAllNodesWithTag("acted-undo").onFirst().performClick()
        compose.waitForIdle()
        compose.onAllNodesWithTag("acted-undo").assertCountEquals(1)
        assertEquals(listOf("undo:a"), server.calls)
    }

    @Test fun changesLight() = changes("android-4-mudancas-claro", false)
    @Test fun changesDark() = changes("android-4-mudancas-escuro", true)

    @Config(qualifiers = "ur-rPK-ldrtl-w411dp-h891dp-xhdpi")
    @Test fun changesInUrdu() = changes("android-5-mudancas-urdu-claro", false)

    @Config(qualifiers = "ur-rPK-ldrtl-w411dp-h891dp-xhdpi")
    @Test fun lineInUrduKeepsEachValueInItsOrder() {
        val person = ActedItem("b", "t", AloneKind.Person, "Ana Souza", listOf(AloneChange("contact", "(11) 90000-0001", "(11) 90000-0002")))
        val name = ActedItem("a", "t", AloneKind.Rename, "", listOf(AloneChange("name", "Nova conversa", "Viagem para Salvador")))
        show {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                for (item in listOf(name, person)) ActedLineContent(item, UndoModel(item.id, item.kind, Server()).apply { offer() })
            }
        }
        compose.onNodeWithText("\u2068(11) 90000-0001\u2069 ← \u2068(11) 90000-0002\u2069", substring = true).assertIsDisplayed()
        compose.onNodeWithText("\u2068Nova conversa\u2069 ← \u2068Viagem para Salvador\u2069", substring = true).assertIsDisplayed()
        shot("android-5-conversa-urdu-claro")
    }
}
