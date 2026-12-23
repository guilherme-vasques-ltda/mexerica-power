package ai.nuphos.android.mexerica.outsidecheck

import ai.nuphos.android.R
import ai.nuphos.android.data.BackendOrigin
import ai.nuphos.android.mexerica.voice.VoiceApi
import ai.nuphos.android.ui.theme.NuphosTheme
import android.graphics.Bitmap
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.test.core.app.ApplicationProvider
import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.io.IOException
import java.net.InetSocketAddress

/**
 * MEP-1744: the optional AI check of what the Bots read, off until the person turns it on. Made-up
 * keys and a made-up server; with OUTSIDE_SHOTS_DIR set, the screens are saved as PNG.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = android.app.Application::class, qualifiers = "pt-rBR-w411dp-h1500dp-xhdpi")
class OutsideCheckTest {
    @get:Rule val compose = createComposeRule()

    private val asked = mutableListOf<Triple<String, String, String?>>()
    private var answer: (String, String) -> String = { _, _ -> state(false) }
    private val api = OutsideCheckApi { method, path, body -> asked += Triple(method, path, body); answer(method, path) }

    private fun key(provider: String, status: String = "ok", problem: String? = null) =
        """{"provider":"$provider","last4":"0000","status":"$status","checkedAt":"2026-12-22T12:00:00Z"${problem?.let { ""","problem":"$it"""" }.orEmpty()}}"""

    private fun state(enabled: Boolean, vararg keys: String) = """{"enabled":$enabled,"keys":[${keys.joinToString(",")}]}"""

    @Test fun onlyAServerThatAnnouncesTheCheckOffersIt() = runTest {
        answer = { _, _ -> """{"outsideCheck":{"readsPerDay":2000}}""" }
        assertEquals(2000, api.readsPerDay())
        assertEquals("capabilities", asked.single().second)
        for (older in listOf("{}", "", "<html>", """{"outsideCheck":{}}""", """{"outsideCheck":{"readsPerDay":0}}""", """{"outsideCheck":{"readsPerDay":"2000"}}""")) {
            answer = { _, _ -> older }
            assertNull(older, api.readsPerDay())
        }
        answer = { _, _ -> throw VoiceApi.Refused("not_found", 404) }
        assertNull(api.readsPerDay())
    }

    @Test fun anAnswerItCannotReadIsAFailureNeverOff() = runTest {
        for (bad in listOf("", "{}", """{"keys":[]}""", """{"enabled":"false","keys":[]}""", """{"enabled":false}""")) {
            answer = { _, _ -> bad }
            try {
                api.state()
                fail("read as a state: $bad")
            } catch (_: IOException) {
            }
        }
    }

    @Test fun aKeyIsReadyRefusedOrWithoutCredit() {
        val read = OutsideCheckState.parse(state(true, key("google", problem = "limit"), key("openai", status = "invalid"), key("xai")))!!
        assertEquals(mapOf("google" to KeyProblem.Limit, "openai" to KeyProblem.Refused), read.problems)
        assertEquals(listOf("google", "openai"), read.keys.map { it.provider })
        assertTrue(read.works("google"))
        assertFalse(read.works("openai"))
        assertEquals(emptyMap<String, KeyProblem>(), OutsideCheckState.parse(state(true, key("google", problem = "from_a_later_server")))!!.problems)
    }

    @Test fun theRequestsGoToTheChecksOwnRoutes() {
        val hits = java.util.Collections.synchronizedList(mutableListOf<String>())
        val before = ai.nuphos.android.data.Http.client
        ai.nuphos.android.data.Http.client = okhttp3.OkHttpClient()
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
            createContext("/") { exchange ->
                hits += "${exchange.requestMethod} ${exchange.requestURI.path} ${exchange.requestBody.readBytes().decodeToString()}".trim()
                val bytes = state(true, key("google")).toByteArray()
                exchange.sendResponseHeaders(200, bytes.size.toLong())
                exchange.responseBody.use { it.write(bytes) }
            }
            start()
        }
        try {
            val token = "fixture-outside-check-${server.address.port}"
            BackendOrigin.bind(token, "http://127.0.0.1:${server.address.port}")
            val real = OutsideCheckApi(token)
            runBlocking { real.state(); real.turn(true); real.saveKey("google", "made-up"); real.testKey("google"); real.removeKey("google") }
        } finally {
            server.stop(0)
            ai.nuphos.android.data.Http.client = before
        }
        assertEquals(listOf(
            "GET /mexerica-outside-check",
            """PUT /mexerica-outside-check {"enabled":true}""",
            """PUT /mexerica-outside-check/keys/google {"key":"made-up"}""",
            "POST /mexerica-outside-check/keys/google/test",
            "DELETE /mexerica-outside-check/keys/google",
        ), hits)
    }

    private fun show(dark: Boolean = false) {
        compose.setContent {
            NuphosTheme(darkTheme = dark) { Surface(color = MaterialTheme.colorScheme.background) { OutsideCheckContent(api, 2000) } }
        }
        compose.waitForIdle()
    }

    private fun text(id: Int, vararg args: Any): String = ApplicationProvider.getApplicationContext<android.app.Application>().getString(id, *args)
    private fun inKey(provider: String, text: Int) = compose.onNode(hasText(text(text)) and hasAnyAncestor(hasTestTag("outside-check-key-$provider")))
    private fun switch() = compose.onNodeWithTag("outside-check-switch")

    private fun save(name: String) {
        val dir = System.getenv("OUTSIDE_SHOTS_DIR") ?: return
        File(dir).mkdirs()
        File(dir, "$name.png").outputStream().use { compose.onRoot().captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    @Test fun withoutAGoogleKeyItCannotBeTurnedOnAndSaysWhatIsMissing() {
        show()
        switch().assertIsOff().assertIsNotEnabled()
        compose.onNodeWithText(text(R.string.mexerica_outside_check_where), substring = true).assertIsDisplayed()
        compose.onNodeWithText(text(R.string.mexerica_outside_check_needs), substring = true).assertIsDisplayed()
        inKey("google", R.string.mexerica_outside_check_missing).assertIsDisplayed()
        inKey("openai", R.string.mexerica_outside_check_optional).assertIsDisplayed()
        save("android-sem-chaves-claro")
    }

    @Test fun itIsOffUntilThePersonTurnsItOnWithTheGoogleKeyAlone() {
        answer = { method, _ -> state(method == "PUT", key("google")) }
        show()
        switch().assertIsOff().assertIsEnabled()
        inKey("google", R.string.mexerica_outside_check_ready).assertIsDisplayed()
        assertEquals(listOf("GET"), asked.map { it.first })
        save("android-desligada-claro")
        switch().performClick()
        compose.waitForIdle()
        switch().assertIsOn()
        assertEquals(Triple("PUT", "", """{"enabled":true}"""), asked.last())
    }

    @Test fun theScreenReadsInTheDarkWithBothKeys() {
        answer = { _, _ -> state(true, key("google"), key("openai")) }
        show(dark = true)
        switch().assertIsOn()
        inKey("openai", R.string.mexerica_outside_check_ready).assertIsDisplayed()
        save("android-ligada-escuro")
    }

    @Test fun aKeyWithoutCreditSaysSoOnTheSwitchAndOnItsCard() {
        answer = { _, _ -> state(true, key("google", problem = "limit"), key("openai", status = "invalid")) }
        show(dark = true)
        compose.onNodeWithText(text(R.string.mexerica_outside_check_stopped), substring = true).assertIsDisplayed()
        compose.onNodeWithText(text(R.string.mexerica_outside_check_no_credit, "Google")).assertIsDisplayed()
        compose.onNodeWithText(text(R.string.mexerica_outside_check_refused, "OpenAI")).assertIsDisplayed()
        switch().assertIsEnabled()
        save("android-sem-credito-escuro")
    }

    @Test fun aRefusedKeySaysWhyAndTheTypedKeyIsNotKept() {
        answer = { method, _ -> if (method == "PUT") throw VoiceApi.Refused("voice_key_invalid", 422) else state(false) }
        show()
        compose.onNodeWithTag("outside-check-draft-google").performTextInput("made-up-key")
        inKey("google", R.string.mexerica_voice_key_save).performClick()
        compose.waitForIdle()
        assertEquals(Triple("PUT", "keys/google", """{"key":"made-up-key"}"""), asked.last())
        inKey("google", R.string.mexerica_voice_key_invalid).assertIsDisplayed()
        inKey("google", R.string.mexerica_voice_key_save).assertIsNotEnabled()
        switch().assertIsOff()
    }

    @Test fun aFailedReadOffersToTryAgainAndShowsNoSwitch() {
        answer = { _, _ -> throw IOException("offline") }
        show()
        compose.onNodeWithText(text(R.string.mexerica_outside_check_load_failed)).assertIsDisplayed()
        compose.onAllNodesWithTag("outside-check-switch").assertCountEquals(0)
        answer = { _, _ -> state(false, key("google")) }
        compose.onNodeWithText(text(R.string.try_again)).performClick()
        compose.waitForIdle()
        switch().assertIsOff()
        compose.onAllNodesWithText(text(R.string.mexerica_outside_check_load_failed)).assertCountEquals(0)
    }
}
