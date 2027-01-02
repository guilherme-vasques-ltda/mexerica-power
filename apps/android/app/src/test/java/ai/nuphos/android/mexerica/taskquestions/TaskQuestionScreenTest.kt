package ai.nuphos.android.mexerica.taskquestions

import ai.nuphos.android.NuphosApplication
import ai.nuphos.android.data.Http
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.TokenStore
import ai.nuphos.android.model.NuphosUser
import ai.nuphos.android.model.Team
import ai.nuphos.android.model.Words
import ai.nuphos.android.notifications.LocalNotifications
import ai.nuphos.android.notifications.PushNotifications
import ai.nuphos.android.session.AgentStore
import ai.nuphos.android.session.AiAccess
import ai.nuphos.android.session.AuthSession
import ai.nuphos.android.session.IncomingShares
import ai.nuphos.android.ui.LocalAgentStore
import ai.nuphos.android.ui.LocalAuthSession
import ai.nuphos.android.ui.chat.ConversationScreen
import ai.nuphos.android.ui.theme.NuphosTheme
import android.app.Application
import android.content.Context
import android.content.ContextWrapper
import android.graphics.Bitmap
import android.os.Looper
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.navigation.compose.rememberNavController
import androidx.test.core.app.ApplicationProvider
import java.io.File
import java.util.concurrent.CopyOnWriteArrayList
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** The real screen of a Task whose agent waits for an answer: it asks there, and takes the answer there. Invented data. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = Application::class, qualifiers = "en-rUS-w411dp-h891dp-port-xhdpi")
class TaskQuestionScreenTest {
    @get:Rule val compose = createComposeRule()
    private val context: Context = ApplicationProvider.getApplicationContext()
    private val previous = Http.client
    private val answers = CopyOnWriteArrayList<JsonValue>()
    @Volatile private var refuses = false
    @Volatile private var open = true
    private lateinit var store: AgentStore

    private fun listing() = if (!open) """{"conversations":[],"hasMore":false}""" else """{"conversations":[${row("task", QUESTION)},${row("other", "Asked in another job?")}],"hasMore":false}"""
    private fun row(id: String, question: String) = """{"sessionId":"$id","teamId":"$TEAM","title":"Release ops","isOwner":true,"inputRequests":[""" +
        """{"id":"q-$id","category":"preference","question":"$question","options":["Ship it","Wait for QA"],"askedAt":"2026-11-03T09:40:00Z","status":"open"}]}"""

    private fun show(dark: Boolean = false) {
        Http.client = OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            val path = request.url.encodedPath
            var code = 200
            val body = when {
                path.endsWith("/decisions/q-task/answer") -> {
                    answers += JsonValue.parse(Buffer().also { request.body!!.writeTo(it) }.readUtf8())!!
                    if (refuses) { code = 409; """{"error":{"message":"Please try again."}}""" } else { open = false; """{"ok":true}""" }
                }
                path.endsWith("/conversations/task") -> """{"title":"Release ops","isOwner":true,"messageCount":1,"transcriptUpdatedAt":"t1",""" +
                    """"messages":[{"id":"a1","role":"assistant","parts":[{"type":"text","text":"The build is green."}]}]}"""
                path.endsWith("/agent/conversations") && request.url.queryParameter("pendingDecision") == "true" -> listing()
                path.endsWith("/agent/conversations") -> """{"conversations":[],"hasMore":false}"""
                else -> "{}"
            }
            Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(code).message("fixture")
                .body(body.toResponseBody(Http.jsonMedia)).build()
        }.build()
        AiAccess.activate(TOKEN)
        AiAccess.grant(TOKEN)
        val auth = AuthSession(ApplicationProvider.getApplicationContext<Application>(), TokenStore(context))
        auth.adoptSynthetic(TOKEN, NuphosUser(id = "me", email = "me@example.test", name = "Me"))
        store = AgentStore(TOKEN, context)
        store.acceptMemberships(listOf(Team(TEAM, "Fixture")), TEAM)
        store.session("task", "Release ops")
        val app = app(auth)
        compose.setContent {
            val outer = LocalContext.current
            val shell = remember(outer) {
                Words.context = outer
                object : ContextWrapper(outer) { override fun getApplicationContext() = app }
            }
            NuphosTheme(darkTheme = dark) {
                CompositionLocalProvider(LocalContext provides shell, LocalAgentStore provides store, LocalAuthSession provides auth) {
                    ConversationScreen("task", fresh = false, onBack = {}, nav = rememberNavController())
                }
            }
        }
        until { shown(QUESTION) }
    }

    /** An app object that is never started, with what the screen reads from it. */
    private fun app(auth: AuthSession): NuphosApplication {
        val app = NuphosApplication()
        ContextWrapper::class.java.getDeclaredMethod("attachBaseContext", Context::class.java).apply { isAccessible = true }.invoke(app, context)
        fun set(name: String, value: Any) = NuphosApplication::class.java.getDeclaredField(name).also { it.isAccessible = true }.set(app, value)
        set("tokenStore", TokenStore(context))
        set("authSession", auth)
        set("incomingShares", IncomingShares())
        set("localNotifications", LocalNotifications(app, { "me" }, { true }))
        set("pushNotifications", PushNotifications(app))
        return app
    }

    @After fun after() {
        compose.runOnIdle { store.disposeForConsent() }
        Http.client = previous
        Words.context = null
        AiAccess.revoke()
    }

    private fun shown(text: String) = compose.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().isNotEmpty()
    private fun until(condition: () -> Boolean) = compose.waitUntil(20_000) {
        shadowOf(Looper.getMainLooper()).idle()
        condition()
    }
    /** Saved only when a run asks for it. */
    private fun shot(name: String) = System.getenv("TASK_QUESTION_SHOTS")?.let { dir ->
        File(dir, "$name.png").outputStream().use { compose.onRoot().captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    @Test fun theTasksChatAsksItsOwnQuestionAndTakesTheAnswer() {
        show()
        compose.onNodeWithText("The build is green.").assertExists()
        assertEquals("another job's question is in this chat", false, shown("Asked in another job?"))
        shot("asked")
        compose.onNodeWithText("Ship it").performClick()
        until { answers.isNotEmpty() && !shown(QUESTION) }
        val sent = answers.single()
        assertEquals("Ship it", sent["choices"]?.arrayValue?.single()?.stringValue)
        assertNull("the answer claims the Inbox", sent["answeredIn"])
        shot("answered")
    }

    @Test fun aRefusedAnswerLeavesTheQuestionWithWhy() {
        refuses = true
        show(dark = true)
        compose.onNodeWithText("Wait for QA").performClick()
        until { shown("Please try again.") }
        compose.onNodeWithText(QUESTION).assertExists()
        assertEquals(1, answers.size)
        shot("refused-dark")
    }

    private companion object {
        const val TOKEN = "fixture-task-question"
        const val TEAM = "aaaaaaaaaaaaaaaaaaaaaaaa"
        const val QUESTION = "Roll out 1.4 to production?"
    }
}
