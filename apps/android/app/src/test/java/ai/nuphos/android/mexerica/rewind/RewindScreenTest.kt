package ai.nuphos.android.mexerica.rewind

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.Http
import ai.nuphos.android.data.TokenStore
import ai.nuphos.android.data.TransferDownloadGroup
import ai.nuphos.android.model.AgentConversationDetail
import ai.nuphos.android.model.ChannelAgent
import ai.nuphos.android.model.ChannelPost
import ai.nuphos.android.model.ChatRow
import ai.nuphos.android.model.ComposerAttachment
import ai.nuphos.android.model.NuphosUser
import ai.nuphos.android.session.AgentStore
import ai.nuphos.android.session.AuthSession
import ai.nuphos.android.session.ChannelSession
import ai.nuphos.android.session.ChatSession
import ai.nuphos.android.ui.LocalAgentStore
import ai.nuphos.android.ui.LocalAuthSession
import ai.nuphos.android.ui.chat.ChatRowView
import ai.nuphos.android.ui.chats.ChannelTranscript
import ai.nuphos.android.ui.theme.NuphosTheme
import android.graphics.Bitmap
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertHeightIsAtLeast
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import androidx.test.core.app.ApplicationProvider
import java.io.File
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** MEP-1851 on screen, in a Job and in the chat with a Bot. With REWIND_SHOTS_DIR set, it saves each step. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = android.app.Application::class, qualifiers = "pt-rBR-w411dp-h700dp-xhdpi")
class RewindScreenTest {
    @get:Rule val compose = createComposeRule()

    private val talk = listOf(
        "Liste os pedidos de ontem." to "Foram 12 pedidos, 3 deles com atraso na entrega.",
        "Avise os clientes dos atrasos." to "Pronto, avisei os 3 clientes por e-mail.",
    )
    private var asked = mutableListOf<RewindChange>()
    private var refuse: Exception? = null
    private var kept = 4
    private var rewinds = false

    private fun fields() = if (rewinds) """"canRewind":true,"rewinds":[{"id":"r1","messageId":"m2","at":"2026-12-20T10:00:00.000Z","hidden":2}]""" else """"canRewind":true"""
    private fun words(index: Int) = talk[(index - 1) / 2].let { if (index % 2 == 1) it.first else it.second }

    private suspend fun change(change: RewindChange) {
        asked += change
        refuse?.let { throw it }
        rewinds = change is RewindChange.To
        kept = if (rewinds) 2 else 4
    }

    private fun job() = ChatSession("fixture-rewind", "team", aiAllowed = { true }, readBypass = { _, _ -> false }, readDetail = { _, _, _ ->
        Http.json.decodeFromString<AgentConversationDetail>("""{"isOwner":true,"canManage":true,"agentRuntime":"nuphos",${fields()},"messages":[${(1..kept).joinToString(",") {
            """{"id":"m$it","role":"${if (it % 2 == 1) "user" else "assistant"}","parts":[{"type":"text","text":"${words(it)}"}]}"""
        }}]}""")
    }, sendRewind = { _, _, change -> change(change) })

    private inner class Chat : ChannelSession.Transport {
        override suspend fun detail(tail: Int): AgentConversationDetail = Http.json.decodeFromString(
            """{"kind":"channel","title":"Vendas","faces":[{"id":"bot","name":"Vendas","agent":{"avatar":"05-rembrandt"}}],${fields()},"transcriptUpdatedAt":"t$kept","messageCount":$kept,"messages":[${(1..kept).joinToString(",") {
                val sender = if (it % 2 == 1) """"type":"user","id":"me","displayName":"Ana"""" else """"type":"agent","id":"bot","displayName":"Vendas""""
                """{"id":"m$it","role":"user","metadata":{"version":1,"sender":{$sender},"sentAt":"2026-12-20T09:2$it:00Z"},"parts":[{"type":"text","text":"${words(it)}"}]}"""
            }}]}""")
        override suspend fun agents(): List<ChannelAgent> = listOf(ChannelAgent("bot", "Vendas"))
        override suspend fun attachment(groupId: String) = TransferDownloadGroup(groupId, "2099-01-01T00:00:00Z", emptyList())
        override suspend fun upload(attachments: List<ComposerAttachment>) = "group"
        override suspend fun post(text: String, id: String, upload: String?, replyTo: String?) {}
        override suspend fun rewind(change: RewindChange) = change(change)
    }

    private fun show(dark: Boolean, content: @Composable () -> Unit) {
        val app = ApplicationProvider.getApplicationContext<android.app.Application>()
        val auth = AuthSession(app, TokenStore(app))
        auth.adoptSynthetic("fixture-rewind", NuphosUser(id = "me", email = "ana@example.test", name = "Ana Souza"))
        val agents = AgentStore("fixture-rewind", app)
        compose.setContent {
            NuphosTheme(darkTheme = dark) {
                CompositionLocalProvider(LocalAuthSession provides auth, LocalAgentStore provides agents) {
                    Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background, content = content)
                }
            }
        }
    }

    private fun showJob(dark: Boolean = false): ChatSession {
        val session = job()
        runBlocking { session.load() }
        show(dark) {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                ChatRow.rows(session).forEach { ChatRowView(it, session, onLink = {}, onOpenTool = {}) }
            }
            RewindHost(session.rewinder)
        }
        return session
    }

    private fun showChat(dark: Boolean = false): ChannelSession {
        val session = ChannelSession("team", "chat", "Vendas", Chat())
        runBlocking { session.refresh() }
        show(dark) {
            ChannelTranscript(session, ChannelPost.items(session.posts, session.events, emptyList()), viewerId = "me", onLink = {})
            RewindHost(session.rewinder)
        }
        return session
    }

    private fun shot(name: String) {
        compose.waitForIdle()
        val dir = System.getenv("REWIND_SHOTS_DIR") ?: return
        File(dir).mkdirs()
        // Every window at once: the menu and the dialogs are windows of their own.
        val screen = androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().uiAutomation.takeScreenshot()
        File(dir, "android-$name.png").outputStream().use { screen.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    private fun hold(text: String) {
        // A Job lays out its Markdown off the main thread.
        compose.waitUntil(5_000) { compose.onAllNodes(androidx.compose.ui.test.hasText(text)).fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithText(text).performTouchInput { longClick() }
        compose.waitForIdle()
    }

    private fun walk(name: String, theme: String, chat: Boolean) {
        // The last message has nothing after it. In this Job it has no menu at all: a long press selects its words.
        if (chat) {
            hold(words(4))
            compose.onNodeWithTag("mexerica-rewind").assertDoesNotExist()
            compose.onNodeWithText("Copiar").performClick()
        } else compose.onNodeWithTag("message-actions:m4").assertDoesNotExist()
        hold(words(2))
        shot("$name-menu-$theme")
        compose.onNodeWithTag("mexerica-rewind").assertIsEnabled().performClick()
        compose.onNodeWithText("O que foi dito em grupos", substring = true).run { if (chat) assertExists() else assertDoesNotExist() }
        shot("$name-confirmar-$theme")
        assertTrue(asked.isEmpty())
        compose.onNodeWithTag("mexerica-rewind-confirm").performClick()
        compose.waitUntil(5_000) { compose.onAllNodes(androidx.compose.ui.test.hasTestTag("mexerica-rewind-undo:r1")).fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithText(words(4)).assertDoesNotExist()
        compose.onNodeWithText("Mensagens guardadas depois desta resposta: 2", substring = true).assertExists()
        compose.onNodeWithTag("mexerica-rewound:r1", useUnmergedTree = true).assertHeightIsAtLeast(48.dp)
        shot("$name-desfazer-$theme")
        compose.onNodeWithTag("mexerica-rewind-undo:r1").performClick()
        compose.waitUntil(5_000) { asked.size == 2 }
        compose.waitUntil(5_000) { compose.onAllNodes(androidx.compose.ui.test.hasText(words(4))).fetchSemanticsNodes().isNotEmpty() }
        assertEquals(listOf(RewindChange.To("m2"), RewindChange.Undo("r1")), asked)
    }

    @Test fun aJobRewindsAndComesBack() { showJob(); walk("trabalho", "claro", chat = false) }
    @Test fun aJobInTheDark() { showJob(dark = true); walk("trabalho", "escuro", chat = false) }
    @Test fun theChatWithTheBot() { showChat(); walk("chat", "claro", chat = true) }
    @Test fun theChatInTheDark() { showChat(dark = true); walk("chat", "escuro", chat = true) }

    private fun refused(theme: String, dark: Boolean) {
        refuse = AgentChatApi.Conflict.Other("rewind_mixed", "raw", 409)
        showChat(dark)
        hold(words(2))
        compose.onNodeWithTag("mexerica-rewind").performClick()
        compose.onNodeWithTag("mexerica-rewind-confirm").performClick()
        compose.waitUntil(5_000) { compose.onAllNodes(androidx.compose.ui.test.hasTestTag("mexerica-rewind-refusal")).fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithText("Não foi possível rebobinar a conversa").assertExists()
        compose.onNodeWithText("raw", substring = true).assertDoesNotExist()
        shot("recusa-$theme")
    }

    @Test fun aRefusalSaysWhy() = refused("claro", dark = false)
    @Test fun aRefusalInTheDark() = refused("escuro", dark = true)

    @Test fun whileTheBotWorksItWaits() {
        showChat().botWorking = true
        hold(words(2))
        compose.onNodeWithTag("mexerica-rewind").assertIsNotEnabled()
        compose.onNodeWithText("Espere a resposta terminar para rebobinar.").assertExists()
    }

    @Test fun undoAsksOnceSomethingWasSaidSince() {
        rewinds = true
        showChat()
        compose.onNodeWithTag("mexerica-rewind-undo:r1").performClick()
        compose.onNodeWithText("Desfazer o rebobinar?").assertExists()
        assertTrue(asked.isEmpty())
        compose.onNodeWithText("Cancelar").performClick()
        compose.onNodeWithText("Desfazer o rebobinar?").assertDoesNotExist()
        assertTrue(asked.isEmpty())
    }
}
