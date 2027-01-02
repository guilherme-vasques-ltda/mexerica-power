package ai.nuphos.android.mexerica.chatapproval

import ai.nuphos.android.data.Http
import ai.nuphos.android.model.Words
import ai.nuphos.android.session.ChatSession
import ai.nuphos.android.ui.theme.NuphosTheme
import android.app.Application
import android.content.Context
import android.os.Looper
import androidx.compose.foundation.layout.Column
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performSemanticsAction
import androidx.test.core.app.ApplicationProvider
import java.util.concurrent.CopyOnWriteArrayList
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** The card's own buttons, against a server that takes no yes to a request it sent cut: it says why, and a no still counts. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = Application::class, qualifiers = "en-rUS-w411dp-h891dp-port-xhdpi")
class CutApprovalCardTest {
    @get:Rule val compose = createComposeRule()
    private val context: Context = ApplicationProvider.getApplicationContext()
    private val previous = Http.client
    private val approvals = ChatApprovals(ChatApprovalApi("fixture", "team"))
    private val scope = MainScope()
    private val posts = CopyOnWriteArrayList<String>()
    @Volatile private var open: String? = null
    @Volatile private var input = "{}"

    @Before fun serve() {
        Words.context = context
        Http.client = OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            val path = request.url.encodedPath
            var status = 200
            val body = when {
                request.method == "POST" -> {
                    val sent = Buffer().also { request.body!!.writeTo(it) }.readUtf8()
                    val allow = sent.contains("\"allow\"")
                    posts += "${if (allow) "allow" else "reject"} ${request.header("x-atlas-client")?.substringBefore('/')}"
                    if (allow && input.startsWith("\"")) { status = 422; REFUSED } else { open = null; """{"ok":true}""" }
                }
                path.contains("/tool-approvals/") -> """{"call":{"title":"write","input":$input}}"""
                else -> """{"isOwner":true,"approvalCards":[${open?.let {
                    """{"waitId":"$it","toolCallId":"call-$it","toolName":"write","askedAt":"2027-01-02T00:00:00.000Z","status":"waiting","canAnswer":true}"""
                }.orEmpty()}]}"""
            }
            Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(status).message("fixture")
                .body(body.toResponseBody(Http.jsonMedia)).build()
        }.build()
        val session = ChatSession("fixture", "team", "bot")
        compose.setContent {
            NuphosTheme(darkTheme = false) {
                Column { approvals.list.forEach { ChatApprovalCard(it, session, approvals, scope, { true }, {}) } }
            }
        }
    }

    @After fun close() {
        scope.cancel()
        Http.client = previous
        Words.context = null
    }

    private fun ask(id: String, asked: String) {
        input = asked
        open = id
        runBlocking { approvals.refresh("bot") }
        compose.waitForIdle()
        assertEquals(listOf(id), approvals.list.map { it.waitId })
    }

    private fun press(tag: String) = compose.onNodeWithTag(tag).assertIsEnabled().performSemanticsAction(SemanticsActions.OnClick)

    /** The server answers on its own thread, and the card hears of it on the main one. */
    private fun until(what: String, condition: () -> Boolean) {
        val deadline = System.nanoTime() + 20_000_000_000
        while (true) {
            shadowOf(Looper.getMainLooper()).idle()
            if (condition()) break
            check(System.nanoTime() < deadline) { "Timed out waiting until $what; sent $posts, sending ${approvals.sending}, failed ${approvals.failures}" }
            Thread.sleep(2)
        }
        compose.waitForIdle()
    }

    @Test fun aRequestShownCutTakesNoYesAndStillTakesANo() {
        repeat(10) { n ->
            ask("cut$n", "\"{\\\"content\\\":\\\"${"x".repeat(8_000)}…\"")
            press("approve-once:call-cut$n")
            until("the refusal shows") { approvals.failures.containsKey("cut$n") && approvals.sending.isEmpty() }
            compose.onNodeWithText(MESSAGE).assertIsDisplayed()
            assertEquals("cut$n", open)
            press("deny:call-cut$n")
            until("the no is taken") { approvals.list.isEmpty() }
        }
        assertEquals(List(10) { listOf("allow nuphos-android", "reject nuphos-android") }.flatten(), posts.toList())
    }

    @Test fun aRequestShownWholeIsAllowedAsBefore() {
        repeat(10) { n ->
            ask("whole$n", """{"command":"ls"}""")
            press("approve-once:call-whole$n")
            until("the yes is taken") { approvals.list.isEmpty() }
            assertTrue(approvals.failures.isEmpty())
        }
        assertEquals(List(10) { "allow nuphos-android" }, posts.toList())
    }

    private companion object {
        const val MESSAGE = "This request is too long to show in full here, so it cannot be approved here."
        const val REFUSED = """{"error":{"code":"request_not_whole","message":"$MESSAGE"}}"""
    }
}
