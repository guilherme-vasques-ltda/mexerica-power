package ai.nuphos.android.mexerica.turnpause

import ai.nuphos.android.data.Http
import ai.nuphos.android.model.ChatMessage
import ai.nuphos.android.session.ChannelSession
import ai.nuphos.android.session.ChatSession
import ai.nuphos.android.ui.theme.NuphosTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.MutableState
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** The card where it shows (MEP-1787): a Bot's conversation, its 1:1 chat and a group, over a synthetic server. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], application = android.app.Application::class)
class TurnPauseCardTest {
    @get:Rule val compose = createComposeRule()

    private lateinit var client: OkHttpClient
    private val posts = CopyOnWriteArrayList<String>()
    @Volatile private var pauses = ""
    @Volatile private var decision = 200
    @Volatile private var held: CountDownLatch? = null
    private val none = """{"pause":null,"pauses":[]}"""

    private fun pause(id: String, bot: String, name: String, code: String = "repeat", canDecide: Boolean = true) =
        """{"id":"$id","status":"paused","code":"$code","count":12,"tool":"secret_tool","candidates":[{"sessionId":"bot-b","title":"Rafa"}],"sessionId":"$bot","botName":"$name","canDecide":$canDecide}"""

    @Before fun before() {
        TurnPauses.clearCache()
        client = Http.client
        Http.client = OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            val path = request.url.encodedPath
            var code = 200
            val body = when {
                path.endsWith("/capabilities") -> """{"turnPause":{"version":1,"continue":true,"cancel":true,"reassign":true,"chats":true}}"""
                request.method == "POST" -> { posts += path; held?.await(); code = decision; pauses = none; "{}" }
                else -> pauses
            }
            Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(code).message("fixture").body(body.toResponseBody(Http.jsonMedia)).build()
        }.build()
    }

    @After fun after() { held?.countDown(); Http.client = client; TurnPauses.clearCache() }

    private fun show(content: @Composable () -> Unit) = compose.setContent { NuphosTheme(darkTheme = false) { content() } }
    private fun await(text: String) = compose.waitUntil(5_000) { compose.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty() }

    private fun chat(bot: String?): ChannelSession {
        val session = ChannelSession("team", "chat-a", "Chat", ChannelSession.Api("synthetic-token", "team", "chat-a"))
        session.botId = bot
        state(session, "loaded", true)
        return session
    }

    @Suppress("UNCHECKED_CAST")
    private fun state(session: Any, name: String, value: Any?) {
        (session::class.java.getDeclaredField("$name\$delegate").also { it.isAccessible = true }.get(session) as MutableState<Any?>).value = value
    }

    @Test @Config(qualifiers = "pt-rBR") fun aBotsConversationShowsTheCardAndContinuesOnce() {
        pauses = """{"pause":${pause("p1", "bot-a", "Nina")}}"""
        held = CountDownLatch(1)
        val session = ChatSession("synthetic-token", "team", "bot-a", aiAllowed = { true })
        state(session, "loaded", true); state(session, "messages", listOf(ChatMessage.user("oi")))
        show { ConversationTurnPause(session) }
        await("O Agente repetiu a mesma ação 12 vezes e parou.")
        compose.onNodeWithText("Nada se perdeu. Escolha o que acontece agora.").assertIsDisplayed()
        compose.onNodeWithText("Nina").assertDoesNotExist()
        compose.onNodeWithText("secret_tool", substring = true).assertDoesNotExist()
        compose.onNodeWithText("Continuar").assertIsEnabled().performClick()
        await("Continuando…")
        for (label in listOf("Continuando…", "Reatribuir", "Cancelar")) compose.onNodeWithText(label).assertIsNotEnabled()
        held!!.countDown()
        compose.waitUntil(5_000) { compose.onAllNodesWithText("Continuando…").fetchSemanticsNodes().isEmpty() }
        compose.onNodeWithText("O Agente repetiu a mesma ação 12 vezes e parou.").assertDoesNotExist()
        assertEquals(listOf("/agent/conversations/bot-a/mexerica-turn-pause/p1/continue"), posts)
    }

    @Test fun aBotsOwnChatReassignsWithoutNamingTheBot() {
        pauses = """{"pauses":[${pause("p1", "bot-a", "Nina", code = "cycle")}]}"""
        show { ChannelTurnPauses(chat(bot = "bot-a"), "synthetic-token", emptyList()) }
        await("The Agent went back and forth between the same steps 12 times and stopped.")
        compose.onNodeWithText("Nina").assertDoesNotExist()
        compose.onNodeWithText("Reassign").performClick()
        compose.onNodeWithText("Pick the Agent that takes this job").assertIsDisplayed()
        compose.onNodeWithText("Back").performClick()
        compose.onNodeWithText("Reassign").performClick()
        compose.onNodeWithText("Rafa").performClick()
        await("The job went to Rafa.")
        assertEquals(listOf("/agent/conversations/bot-a/mexerica-turn-pause/p1/reassign"), posts)
    }

    @Test fun aGroupShowsOneCardPerBotAndOnlyWhoMayDecideGetsButtons() {
        pauses = """{"pauses":[${pause("p1", "bot-a", "Nina", canDecide = false)},${pause("p2", "bot-c", "Lia", code = "error", canDecide = false)}]}"""
        show { ChannelTurnPauses(chat(bot = null), "synthetic-token", emptyList()) }
        await("Nina")
        compose.onNodeWithText("Lia").assertExists()
        assertEquals(2, compose.onAllNodesWithText("Whoever takes care of this Agent decides. A new message from you also gets it going.").fetchSemanticsNodes().size)
        for (label in listOf("Continue", "Reassign", "Cancel", "Nothing is lost. Choose what happens next.")) compose.onNodeWithText(label).assertDoesNotExist()
    }

    @Test fun aBotPausedElsewhereIsOneLineWithoutAReasonOrButtons() {
        pauses = """{"pauses":[],"away":[{"sessionId":"bot-a","botName":"Nina"},{"botName":"Lia"}]}"""
        show { ChannelTurnPauses(chat(bot = null), "synthetic-token", emptyList()) }
        await("Nina · This Agent is paused. It will reply when it is back.")
        compose.onNodeWithText("Lia", substring = true).assertDoesNotExist()
        for (label in listOf("Continue", "Reassign", "Cancel")) compose.onNodeWithText(label).assertDoesNotExist()
    }

    @Test fun aDecisionTakenElsewhereIsSaidWhereTheCardWas() {
        pauses = """{"pauses":[${pause("p1", "bot-a", "Nina")}]}"""
        decision = 409
        show { ChannelTurnPauses(chat(bot = null), "synthetic-token", emptyList()) }
        await("Cancel")
        compose.onNodeWithText("Cancel").performClick()
        await("This was already handled somewhere else.")
        compose.onNodeWithText("Nina").assertDoesNotExist()
    }
}
