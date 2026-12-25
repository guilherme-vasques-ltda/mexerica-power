package ai.nuphos.android.mexerica.projects

import ai.nuphos.android.data.Http
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.toElement
import ai.nuphos.android.mexerica.home.MexericaHome
import ai.nuphos.android.mexerica.home.MexericaTasks
import ai.nuphos.android.mexerica.home.rememberMexericaHome
import ai.nuphos.android.model.Team
import ai.nuphos.android.session.AgentStore
import ai.nuphos.android.ui.LocalAgentStore
import androidx.compose.material3.Text
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextReplacement
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.test.core.app.ApplicationProvider
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.IOException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/** A project two people change at once, on the real screens over a server as strict as the real one: a revision per write. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], application = android.app.Application::class, qualifiers = "en-rUS-w411dp-h891dp-xhdpi")
class ProjectClashScreenTest {
    @get:Rule val compose = createComposeRule()
    private val token = "project-clash"
    private val team = Team("64b5f1c2e4b0a1d2c3e4f5a6", "Pomar", role = "ADMINISTRATOR", isOwner = true)
    private val id = "0f8b2c1e-5d1a-4c3b-9a55-1b2c3d4e5f60"
    private val originals = mutableMapOf<String, OkHttpClient>()

    @Volatile private var lost = false
    /** Holds every list read past the first [listsBeforeHold], or a write, until it is let go. */
    @Volatile private var heldList: CountDownLatch? = null
    @Volatile private var heldWrite: CountDownLatch? = null
    private val listsBeforeHold = AtomicInteger()
    private val row = mutableMapOf<String, JsonValue>()
    private val seen = mutableListOf<String>()

    private fun obj(json: String) = (JsonValue.parse(json) as JsonValue.Obj).value
    private fun other(patch: Map<String, JsonValue>) = synchronized(row) {
        row += patch
        row["revision"] = JsonValue.Number(row["revision"]!!.numberValue!! + 1)
    }
    private fun text(map: Map<String, JsonValue>) = JsonValue.Obj(map).toElement().toString()
    private val project get() = "${row["name"]?.stringValue} | ${row["repos"]?.arrayValue?.joinToString(",") { it["fullName"]!!.stringValue!! }} | " +
        "${row["instructions"]?.stringValue} | ${row["visibility"]?.stringValue}"

    @Before fun serve() {
        row += obj("""{"id":"$id","name":"Store","folder":"Mexerica/store","repos":[{"fullName":"a/one","branch":"main"}],"instructions":"old",
            "visibility":"team","memberIds":[],"createdBy":"me","canEdit":true,"revision":1}""")
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            val path = request.url.encodedPath
            synchronized(seen) { seen += "${request.method} $path" }
            val sent = request.body?.let { Buffer().also(it::writeTo).readUtf8() }?.takeIf { it.isNotBlank() }?.let { JsonValue.parse(it) }
            var code = 200
            fun refuse(why: String): String { code = 409; return """{"error":{"code":"$why","message":"changed elsewhere"}}""" }
            val body = when {
                path.endsWith("/mexerica-home/capabilities") -> """{"automationCalendar":1}"""
                path.endsWith("/mexerica-projects/capabilities") -> """{"projects":1}"""
                path.endsWith("/mexerica-projects") -> {
                    heldList?.let { if (listsBeforeHold.decrementAndGet() < 0) it.await(20, TimeUnit.SECONDS) }
                    """{"projects":[${text(row)}]}"""
                }
                "/mexerica-projects/" in path && request.method == "PATCH" -> {
                    val patch = (sent as JsonValue.Obj).value
                    heldWrite?.await(20, TimeUnit.SECONDS)
                    if (patch["expectedRevision"] != row["revision"]) refuse("project_changed") else {
                        other(patch - "expectedRevision")
                        if (lost) throw IOException("timeout")
                        text(row)
                    }
                }
                else -> "{}"
            }
            Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(code).message("fixture").body(body.toResponseBody(Http.jsonMedia)).build()
        }.build()
        for (name in listOf("client", "chatClient")) {
            val field = Http::class.java.getDeclaredField(name).also { it.isAccessible = true }
            originals[name] = field.get(null) as OkHttpClient
            field.set(null, client)
        }
    }

    @After fun restore() = originals.forEach { (name, client) -> Http::class.java.getDeclaredField(name).also { it.isAccessible = true }.set(null, client) }

    private val owner = object : LifecycleOwner {
        val registry = LifecycleRegistry(this)
        override val lifecycle: Lifecycle get() = registry
    }
    private lateinit var home: MexericaHome

    private fun has(text: String) = compose.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()
    private fun tag(tag: String) = compose.onAllNodesWithTag(tag, useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()
    private fun wait(what: () -> Boolean) = compose.waitUntil(20_000) { what() }

    private fun tasks() {
        val store = AgentStore(token, ApplicationProvider.getApplicationContext<android.app.Application>())
        store.acceptMemberships(listOf(team), team.id)
        compose.runOnUiThread { owner.registry.currentState = Lifecycle.State.RESUMED }
        compose.setContent {
            CompositionLocalProvider(LocalAgentStore provides store) {
                CompositionLocalProvider(LocalLifecycleOwner provides owner) { home = rememberMexericaHome(token, team.id, true) }
                MexericaTasks(home, emptyList(), {}) { Text("the jobs") }
            }
        }
        wait { tag("projects-entry") }
    }

    private fun edit(typed: String) {
        compose.onNodeWithTag("projects-entry").performClick()
        wait { tag("project-row:$id") }
        compose.onNodeWithTag("project-row:$id").performClick()
        wait { tag("project-edit") }
        compose.onNodeWithTag("project-edit").performClick()
        wait { tag("project-form") }
        compose.onNodeWithTag("project-instructions").performScrollTo().performTextReplacement(typed)
        compose.waitForIdle()
    }

    /** Leaves the app and comes back, and waits for every check to be made. */
    private fun comeBack() {
        compose.runOnUiThread { owner.registry.currentState = Lifecycle.State.CREATED }
        compose.waitForIdle()
        synchronized(seen) { seen.clear() }
        compose.runOnUiThread { owner.registry.currentState = Lifecycle.State.RESUMED }
        wait { synchronized(seen) { seen.any { it.endsWith("mexerica-projects/capabilities") } } }
        Thread.sleep(300)
        compose.waitForIdle()
    }

    private fun save() {
        compose.onNodeWithTag("project-save").performScrollTo().performClick()
        Thread.sleep(300)
        compose.waitForIdle()
        wait { !home.projects!!.busy }
        compose.waitForIdle()
    }

    @Test fun aChangeToOtherFieldsStays() {
        tasks()
        edit("mine")
        other(obj("""{"visibility":"private","repos":[{"fullName":"a/one","branch":"main"},{"fullName":"a/two","branch":"main"}]}"""))
        comeBack()
        save()
        val says = home.projects!!.error
        if (says != null) { compose.runOnUiThread { home.projects!!.error = null }; save() }
        assertEquals("null: Store | a/one,a/two | mine | private", "$says: $project")
        assertFalse(tag("project-form"))
    }

    @Test fun theSameFieldAsksAndSaveMineKeepsTheText() {
        tasks()
        edit("mine")
        other(obj("""{"instructions":"theirs","visibility":"private"}"""))
        save()
        assertTrue("says ${home.projects!!.error}", has("Someone changed this at the same time. Try again."))
        assertEquals("Store | a/one | theirs | private", project)
        compose.onNodeWithText("Keep editing").performClick()
        assertTrue(has("mine"))
        save()
        compose.onNodeWithText("Save my version").performClick()
        Thread.sleep(300)
        wait { !tag("project-form") }
        assertEquals("Store | a/one | mine | private", project)
    }

    /** A slow connection: whatever the refused save still reads, it never says the next save is over. */
    @Test fun whileMyVersionIsSavedTheFormWaits() {
        tasks()
        edit("mine")
        other(obj("""{"instructions":"theirs"}"""))
        listsBeforeHold.set(1)
        val list = CountDownLatch(1)
        heldList = list
        compose.onNodeWithTag("project-save").performScrollTo().performClick()
        wait { has("Save my version") }
        val write = CountDownLatch(1)
        heldWrite = write
        val writes = synchronized(seen) { seen.count { it.startsWith("PATCH") } }
        compose.onNodeWithText("Save my version").performClick()
        wait { synchronized(seen) { seen.count { it.startsWith("PATCH") } } > writes }
        heldList = null
        list.countDown()
        Thread.sleep(500)
        compose.waitForIdle()
        assertTrue("my version is still on its way", home.projects!!.busy)
        compose.onNodeWithText("Cancel").assertIsNotEnabled()
        compose.onNodeWithTag("project-save").assertIsNotEnabled()
        write.countDown()
        wait { !tag("project-form") }
        assertEquals("Store | a/one | mine | team", project)
    }

    @Test fun afterDiscardingThePageShowsTheOtherChange() {
        tasks()
        edit("mine")
        other(obj("""{"instructions":"theirs"}"""))
        save()
        compose.onNodeWithText("Keep editing").performClick()
        assertTrue("what was typed stays", has("mine"))
        compose.onNodeWithText("Cancel").performScrollTo().performClick()
        compose.onNodeWithText("Discard").performClick()
        wait { !tag("project-form") }
        assertTrue("the page has the other change", has("theirs"))
        compose.onNodeWithTag("project-edit").performClick()
        wait { tag("project-form") }
        compose.onNodeWithTag("project-instructions").performScrollTo().performTextReplacement("both")
        save()
        assertEquals("nothing to ask again: Store | a/one | both | team", "nothing to ask again: $project")
    }

    @Test fun theLatestCanBeLoaded() {
        tasks()
        edit("mine")
        other(obj("""{"instructions":"theirs"}"""))
        save()
        compose.onNodeWithText("Load latest version").performClick()
        compose.waitForIdle()
        assertTrue(has("theirs"))
        compose.onNodeWithTag("project-instructions").performScrollTo().performTextReplacement("both")
        save()
        assertEquals("Store | a/one | both | team", project)
    }

    @Test fun afterARefusalTheProjectCanStillBeSaved() {
        tasks()
        edit("mine")
        other(obj("""{"visibility":"private"}"""))
        save()
        if (tag("project-form")) {
            // What the server's words ask for: refresh and retry.
            compose.runOnUiThread { home.projects!!.error = null; home.projects!!.editing = null }
            compose.waitForIdle()
            compose.onNodeWithTag("project-edit").performClick()
            wait { tag("project-form") }
            compose.onNodeWithTag("project-instructions").performScrollTo().performTextReplacement("mine")
            save()
        }
        assertEquals("Store | a/one | mine | private", project)
    }

    @Test fun theSameTextAfterALostAnswerIsDone() {
        tasks()
        edit("mine")
        lost = true
        save()
        lost = false
        compose.runOnUiThread { home.projects!!.error = null }
        save()
        assertEquals("null 2.0 false", "${home.projects!!.error} ${row["revision"]!!.numberValue} ${tag("project-form")}")
    }

    /** Opening a project another person closed, or the other way round, is never done without asking. */
    @Test fun whoSeesItIsNeverWrittenOverUnasked() {
        tasks()
        edit("old")
        compose.onNodeWithText("Only me").performScrollTo().performClick()
        other(obj("""{"visibility":"members","memberIds":["bo"]}"""))
        save()
        assertEquals("Store | a/one | old | members", project)
        assertTrue(has("Someone changed this at the same time. Try again."))
        compose.onNodeWithText("Save my version").performClick()
        wait { !tag("project-form") }
        assertEquals("Store | a/one | old | private", project)
    }

    @Test fun peopleChosenElsewhereStay() {
        tasks()
        edit("mine")
        other(obj("""{"visibility":"members","memberIds":["bo","ana"]}"""))
        save()
        assertEquals("Store | a/one | mine | members", project)
        assertEquals(listOf("bo", "ana"), row["memberIds"]!!.arrayValue!!.map { it.stringValue })
    }

    @Test fun eachFieldOnItsOwn() {
        val start = ProjectDraft("Store", listOf(ProjectRepo("a/one", "main")), "old", ProjectVisibility.Members, listOf("ana"))
        val people = start.copy(memberIds = listOf("ana", "bo"))
        assertEquals("the people chosen are part of who sees it", null, people.over(start.copy(visibility = ProjectVisibility.Private), start))
        assertEquals("the same change on both sides is not a clash", people.memberIds, people.over(start.copy(memberIds = listOf("bo", "ana")), start)?.memberIds)
        assertEquals("a field both left alone", start.copy(name = "Shop", instructions = "new"),
            start.copy(name = "Shop").over(start.copy(instructions = "new"), start))
        assertEquals(null, start.copy(name = "Shop").over(start.copy(name = "Kiosk"), start))
        assertEquals("only the field both changed goes over", start.copy(name = "Shop", instructions = "new"),
            start.copy(name = "Shop").over(start.copy(name = "Kiosk", instructions = "new"), start, mine = true))
    }
}
