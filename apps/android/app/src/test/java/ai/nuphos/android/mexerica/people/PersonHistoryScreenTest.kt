package ai.nuphos.android.mexerica.people

import ai.nuphos.android.data.Http
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.toElement
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextReplacement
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
import org.robolectric.annotation.Config

/** The real page of a contact over a server that keeps the newest line of the history last, as the real one does. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], application = android.app.Application::class, qualifiers = "en-rUS-w411dp-h891dp-xhdpi")
class PersonHistoryScreenTest {
    @get:Rule val compose = createComposeRule()
    private val originals = mutableMapOf<String, OkHttpClient>()
    @Volatile private var log = listOf<JsonValue>()

    private fun lines(numbers: IntRange) = numbers.map {
        JsonValue.parse("""{"id":"l$it","at":"2026-12-01T10:00:00Z","text":"line $it"}""")!!
    }
    private val kept get() = log.map { it["text"]!!.stringValue!! }

    @Before fun serve() {
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            val path = request.url.encodedPath
            val body = when {
                path.endsWith("/personal-people/v1/capability") -> """{"personalPeople":true,"version":1,"personExtras":1,"personLog":1}"""
                path.endsWith("/personal-people/v1/snapshot") ->
                    """{"revision":1,"people":[{"id":"p","rev":1,"name":"Ana","log":${JsonValue.Arr(log).toElement()}}]}"""
                path.endsWith("/personal-people/v1/apply") -> {
                    log = JsonValue.parse(Buffer().also(request.body!!::writeTo).readUtf8())!!["fields"]!!["log"]!!.arrayValue!!
                    "{}"
                }
                else -> "{}"
            }
            Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(200).message("fixture").body(body.toResponseBody(Http.jsonMedia)).build()
        }.build()
        for (name in listOf("client", "chatClient")) {
            val field = Http::class.java.getDeclaredField(name).also { it.isAccessible = true }
            originals[name] = field.get(null) as OkHttpClient
            field.set(null, client)
        }
    }

    @After fun restore() = originals.forEach { (name, client) -> Http::class.java.getDeclaredField(name).also { it.isAccessible = true }.set(null, client) }

    private fun shown(text: String) = compose.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()
    private fun wait(text: String) = compose.waitUntil(20_000) { shown(text) }
    private fun top(text: String) = compose.onNodeWithText(text).getUnclippedBoundsInRoot().top

    private fun list() {
        compose.setContent { MexericaPeoplePage("person-history", "64b5f1c2e4b0a1d2c3e4f5a6", "me", {}, {}) }
        wait("Ana")
    }

    private fun add(text: String) {
        compose.onNodeWithText("Ana").performClick()
        wait("Add")
        compose.onNode(hasSetTextAction()).performTextReplacement(text)
        compose.onNodeWithText("Add").performClick()
        compose.waitUntil(20_000) { text in kept }
        wait("Add to history…")
    }

    @Test fun theNewestLineShowsOnTheListAndComesFirstOnThePage() {
        log = lines(1..3)
        list()
        assertTrue(shown("line 3"))
        add("new")
        assertEquals(listOf("line 1", "line 2", "line 3", "new"), kept)
        val order = listOf("new", "line 3", "line 2", "line 1")
        assertEquals(order, order.sortedBy(::top))
    }

    @Test fun pastTheMaximumTheOldestLineLeaves() {
        log = lines(1..30)
        list()
        add("new")
        assertEquals((2..30).map { "line $it" } + "new", kept)
    }
}
