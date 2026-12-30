package ai.nuphos.android.mexerica.messagesearch

import ai.nuphos.android.R
import ai.nuphos.android.data.Http
import ai.nuphos.android.mexerica.home.BergaSearchDraft
import ai.nuphos.android.mexerica.home.LocalMexericaHome
import ai.nuphos.android.mexerica.home.MexericaHome
import ai.nuphos.android.mexerica.home.MexericaSearchPage
import ai.nuphos.android.mexerica.home.SearchActions
import ai.nuphos.android.model.ChatRow
import ai.nuphos.android.model.Team
import ai.nuphos.android.session.AgentStore
import ai.nuphos.android.session.AiAccess
import ai.nuphos.android.ui.LocalAgentStore
import ai.nuphos.android.ui.chat.TranscriptList
import ai.nuphos.android.ui.chat.UserMessageContent
import ai.nuphos.android.ui.chats.ChatsPage
import ai.nuphos.android.ui.theme.NuphosTheme
import android.content.Context
import android.graphics.Bitmap
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.navigation.compose.rememberNavController
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.io.IOException
import java.time.Instant

/** The Search tab's messages, a conversation opened at one, and the Unread filter, on screen (MEP-1743). */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = android.app.Application::class, qualifiers = "pt-rBR-w411dp-h820dp-xhdpi")
class MessageSearchScreenTest {
    @get:Rule val compose = createComposeRule()
    private val originals = mutableMapOf<String, OkHttpClient>()
    @Volatile private var read = false

    @Before fun serve() {
        val now = Instant.now()
        fun chat(id: String, title: String, text: String, unread: Boolean, minutes: Long) =
            """{"sessionId":"$id","title":"$title","kind":"channel","isOwner":true,"messageCount":2,"createdAt":"$now","lastActiveAt":"${now.minusSeconds(minutes * 60)}","unread":$unread,"lastMessage":{"text":"$text"}}"""
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val url = chain.request().url
            val body = when {
                url.encodedPath.endsWith("/berga/capabilities") -> """{"berga":1}"""
                url.encodedPath.endsWith("/berga/tower") -> """{"items":[],"proposals":[]}"""
                url.encodedPath.endsWith("/agent-runtimes") -> """{"runtimes":[{"id":"r1","provider":"codex","label":"Computador","status":"active","kind":"managed"}]}"""
                url.encodedPath.endsWith("/favorites") -> """{"entries":[],"revision":0}"""
                url.encodedPath == "/agent/conversations" && url.queryParameter("kind") == "channel" && url.queryParameter("scope") == "mine" ->
                    """{"conversations":[${chat("c1", "Financeiro", "O contrato foi assinado hoje.", !read, 4)},${chat("c2", "Agenda", "Reunião marcada para terça.", false, 32)},${chat("c3", "Vendas", "Três propostas novas para revisar.", !read, 75)}],"hasMore":false}"""
                url.encodedPath == "/agent/conversations" -> """{"conversations":[],"hasMore":false}"""
                else -> "{}"
            }
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(200).message("fixture").body(body.toResponseBody(Http.jsonMedia)).build()
        }.build()
        for (name in listOf("client", "chatClient")) {
            val field = Http::class.java.getDeclaredField(name).also { it.isAccessible = true }
            originals[name] = field.get(null) as OkHttpClient
            field.set(null, client)
        }
    }

    @After fun restore() = originals.forEach { (name, client) ->
        Http::class.java.getDeclaredField(name).also { it.isAccessible = true }.set(null, client)
    }

    private fun shot(name: String, dark: Boolean) {
        compose.waitForIdle()
        val dir = System.getenv("MESSAGE_SEARCH_SHOTS_DIR") ?: return
        File(dir).mkdirs()
        File(dir, "android-$name-${if (dark) "escuro" else "claro"}.png").outputStream().use {
            compose.onNodeWithTag("page").captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it)
        }
    }

    private fun show(dark: Boolean, content: @Composable () -> Unit) = compose.setContent {
        NuphosTheme(darkTheme = dark) { Surface(Modifier.fillMaxSize().testTag("page"), color = MaterialTheme.colorScheme.surface) { content() } }
    }

    private fun hit(session: String, title: String, sender: String, text: String, word: String, minutes: Long): String {
        val at = text.indexOf(word)
        return """{"sessionId":"$session","conversationTitle":"$title","conversationKind":"agent","messageId":"m-$session","messageIndex":12,"senderName":"$sender","createdAt":"${Instant.now().minusSeconds(minutes * 60)}","snippet":"$text","matchRanges":[{"start":$at,"end":${at + word.length}}]}"""
    }

    private var opened: MessageHit? = null

    private fun search(dark: Boolean, respond: () -> String) {
        val home = MexericaHome("token", "t1", null, messages = MessageSearchState(MessageSearchApi("t1") { _, _ -> respond() }))
        show(dark) { MexericaSearchPage(home, emptyList(), null, null, SearchActions({}, {}, {}, { opened = it })) }
        compose.onNodeWithText("Mensagens").performClick()
        compose.onNode(hasSetTextAction()).performTextInput("contrato")
    }

    private fun waitText(text: String) = compose.waitUntil(8_000) { compose.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().isNotEmpty() }

    private fun results(dark: Boolean) {
        search(dark) {
            """{"hits":[${hit("s1", "Aluguel do escritório", "Marina", "o contrato vence em março, dá para renovar", "contrato", 90)},${hit("s2", "Financeiro", "Financeiro", "Enviei o contrato assinado para o cliente", "contrato", 3000)},${hit("s3", "Fornecedor de café", "Rafael", "falta só o contrato e a nota fiscal", "contrato", 20000)}],"nextCursor":"c1","hasMore":true,"indexingPending":true}"""
        }
        waitText("Aluguel do escritório")
        shot("busca", dark)
        compose.onNodeWithText("Aluguel do escritório").performClick()
        assertEquals(MessageTarget("m-s1", 12, "contrato"), opened?.target)
    }

    @Test fun resultsLight() = results(false)
    @Test fun resultsDark() = results(true)

    @Test fun askBergaAppearsWithResultsAndWaitsForConfirmation() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val message = hit("s1", "Financeiro", "Marina", "o contrato vence em março", "contrato", 90)
        val home = MexericaHome("token", "t1", null, messages = MessageSearchState(
            MessageSearchApi("t1") { _, _ -> """{"hits":[$message],"nextCursor":null,"indexingPending":false}""" },
        ))
        home.searchOpen = true
        runBlocking { home.berga.refresh() }
        val allowOpen = CompletableDeferred<Unit>()
        var prepares = 0
        var saves = 0
        var opens = 0
        show(false) {
            MexericaSearchPage(home, emptyList(), null, null, SearchActions({}, {}, {}, {}, askBerga = { query, _ ->
                assertEquals("contrato", query)
                prepares++
                allowOpen.await()
                BergaSearchDraft(needsConfirmation = true, save = { saves++; true }, open = { opens++ })
            }))
        }

        val ask = compose.onNodeWithTag("search-berga")
        compose.onNode(hasSetTextAction()).performTextInput("c")
        ask.assertDoesNotExist()
        compose.onNode(hasSetTextAction()).performTextInput("ontrato")
        waitText("Financeiro")
        ask.assertIsDisplayed()

        ask.performClick()
        ask.assertIsNotEnabled()
        allowOpen.complete(Unit)
        waitText(context.getString(R.string.mexerica_search_add_draft_title))
        compose.onNodeWithText(context.getString(R.string.cancel)).performClick()
        assertEquals(0, saves)
        assertEquals(0, opens)
        assertEquals(1, prepares)
        ask.assertIsDisplayed()

        ask.performClick()
        waitText(context.getString(R.string.composer_add_to_draft))
        compose.onNodeWithText(context.getString(R.string.composer_add_to_draft)).performClick()
        compose.waitForIdle()
        assertEquals(2, prepares)
        assertEquals(1, saves)
        assertEquals(1, opens)
    }

    @Test fun nothingFound() {
        search(false) { """{"hits":[],"nextCursor":null,"indexingPending":false}""" }
        waitText("Nenhum Agente, trabalho, pergunta ou mensagem")
        shot("busca-vazia", false)
    }

    @Test fun offline() {
        search(false) { throw IOException() }
        waitText("Não deu para buscar nas mensagens")
        shot("busca-sem-internet", false)
    }

    @Test fun anOlderServerTakesTheMessagesFilterAway() {
        search(false) { throw ai.nuphos.android.data.AgentChatApi.Conflict.Other("not_found", "Not found", 404) }
        compose.waitUntil(8_000) { compose.onAllNodesWithText("Mensagens").fetchSemanticsNodes().isEmpty() }
    }

    private fun conversation(dark: Boolean) {
        val lines = listOf("Bom dia! Alguma novidade?", "Separei os e-mails da manhã.", "Pode responder o fornecedor?", "Respondido. Ele confirmou a entrega.")
        val rows = (0..60).map {
            val text = if (it == 20) "O contrato do aluguel vence em março, dá para renovar?" else lines[it % 4]
            if (it % 2 == 0) ChatRow.User("user.m$it", "m$it", text, emptyList()) else ChatRow.AssistantText("text.m$it.0", "m$it", text, false)
        } + ChatRow.Bottom
        MessageTarget.pending["s1"] = MessageTarget("m20", 20, "contrato")
        compose.mainClock.autoAdvance = false
        show(dark) {
            val reveal = rememberMessageReveal("s1", ready = true) { Reached.Found }
            Box {
                TranscriptList(rows, 0, Modifier.fillMaxSize(), reveal = reveal) { row ->
                    when (row) {
                        is ChatRow.User -> UserMessageContent(null, row.text) {}
                        is ChatRow.AssistantText -> Text(row.text)
                        else -> Unit
                    }
                }
                MessageRevealNotice(reveal, Modifier.align(Alignment.TopCenter))
            }
        }
        compose.mainClock.advanceTimeBy(600)
        compose.onNodeWithText("O contrato do aluguel vence", substring = true).assertIsDisplayed()
        shot("conversa", dark)
        assertNull(MessageTarget.pending["s1"])
    }

    @Test fun conversationOpensAtTheMessageLight() = conversation(false)
    @Test fun conversationOpensAtTheMessageDark() = conversation(true)

    private fun unread(dark: Boolean) {
        val context = ApplicationProvider.getApplicationContext<Context>()
        AiAccess.activate("token"); AiAccess.grant("token")
        val team = Team(id = "t1", name = "Equipe")
        val store = AgentStore("token", context)
        store.acceptMemberships(listOf(team), team.id)
        val home = MexericaHome("token", null, null)
        show(dark) { CompositionLocalProvider(LocalAgentStore provides store, LocalMexericaHome provides home) { ChatsPage(rememberNavController()) } }
        compose.runOnIdle { store.refresh() }
        fun rows() = listOf("c1", "c2", "c3").filter { compose.onAllNodesWithTag("chat-row:$it").fetchSemanticsNodes().isNotEmpty() }
        compose.waitUntil(8_000) { rows().size == 3 }
        shot("conversas-todas", dark)
        compose.onNodeWithText("Não lidas").performClick()
        compose.waitUntil(8_000) { rows() == listOf("c1", "c3") }
        shot("conversas-nao-lidas", dark)
        read = true
        compose.runOnIdle { store.refresh() }
        waitText("Nada para ler")
        assertEquals(emptyList<String>(), rows())
        shot("conversas-nada-para-ler", dark)
        store.disposeForConsent()
    }

    @Test fun unreadFilterFollowsReadingLight() = unread(false)
    @Test fun unreadFilterFollowsReadingDark() = unread(true)
}
