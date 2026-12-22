package ai.nuphos.android.mexerica

import ai.nuphos.android.data.AgentRuntimeApi
import ai.nuphos.android.data.Http
import ai.nuphos.android.ui.profile.ComputerAccessSheet
import ai.nuphos.android.ui.theme.NuphosTheme
import android.graphics.Bitmap
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.isDialog
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/** MEP-1145: "Stop bots" on the computer access page, over a fake server with made-up data. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = android.app.Application::class, qualifiers = "pt-rBR-w411dp-h1400dp-xhdpi")
class StopBotsScreenTest {
    @get:Rule val compose = createComposeRule()

    private val puts = java.util.Collections.synchronizedList(mutableListOf<Pair<String, String>>())
    private var announced: Boolean? = false
    private var online = true
    private var refusal: String? = null

    private val client = OkHttpClient.Builder().addInterceptor { chain ->
        val request = chain.request()
        var code = 200
        val body = if (request.method == "PUT") {
            puts += request.url.encodedPath to Buffer().also { request.body!!.writeTo(it) }.readUtf8()
            refusal?.let { code = 409; """{"error":{"code":"$it","message":"Synthetic refusal"}}""" }
                ?: run { announced = true; """{"screen":true,"apps":false,"terminal":false}""" }
        } else {
            val paused = announced?.let { ""","computerPaused":$it""" } ?: ""
            """{"devices":[{"deviceId":"mac","label":"Mac da Ana","online":$online,"access":"owner",
                "computerAccess":{"screen":true,"apps":false,"terminal":false}$paused}]}"""
        }
        Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(code).message("fixture")
            .body(body.toResponseBody(Http.jsonMedia)).build()
    }.build()

    private fun open(dark: Boolean = false) {
        val api = AgentRuntimeApi("synthetic", TEAM, client)
        compose.setContent { NuphosTheme(darkTheme = dark) { ComputerAccessSheet("synthetic", TEAM, api) {} } }
        waitFor("computer-access.mac.screen")
    }

    private fun waitFor(tag: String) = compose.waitUntil(10_000) { compose.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty() }

    private fun confirm() {
        compose.onNodeWithTag("stop-bots.mac").performScrollTo().performClick()
        waitFor("stop-bots-confirm")
    }

    @Test fun stoppingAsksFirstThenShowsWhatTheComputerSays() {
        open()
        confirm()
        compose.onNodeWithText("Parar Bots em Mac da Ana?").assertIsDisplayed()
        assertEquals(0, puts.size)
        save("confirmar-claro", dialog = true)
        compose.onNodeWithTag("stop-bots-confirm").performClick()
        waitFor("bots-paused.mac")
        compose.onNodeWithTag("stop-bots.mac").assertDoesNotExist()
        assertEquals(listOf("/teams/$TEAM/computers/mac/computer-access" to """{"paused":true}"""), puts.toList())
        compose.onNodeWithText("Bots parados neste computador").performScrollTo()
        save("parados-claro")
    }

    @Test fun darkPictures() {
        open(dark = true)
        compose.onNodeWithTag("stop-bots.mac").performScrollTo()
        save("parar-escuro")
        confirm()
        save("confirmar-escuro", dialog = true)
    }

    @Test fun lightPicture() {
        open()
        compose.onNodeWithTag("stop-bots.mac").performScrollTo()
        save("parar-claro")
    }

    @Test fun aServerOrComputerThatDoesNotSayHasNoButton() {
        announced = null
        open()
        compose.onAllNodesWithTag("stop-bots.mac").assertCountEquals(0)
        compose.onAllNodesWithTag("bots-paused.mac").assertCountEquals(0)
    }

    @Test fun anOfflineComputerCannotBeStopped() {
        online = false
        open()
        compose.onNodeWithTag("stop-bots.mac").performScrollTo().assertIsNotEnabled()
    }

    @Test fun aComputerThatWentOfflineSaysSo() {
        refusal = "runtime_offline"
        open()
        confirm()
        compose.onNodeWithTag("stop-bots-confirm").performClick()
        compose.waitUntil(10_000) { puts.isNotEmpty() }
        compose.waitForIdle()
        compose.onNodeWithText("O computador está offline", substring = true).performScrollTo().assertIsDisplayed()
    }

    private fun save(name: String, dialog: Boolean = false) {
        val dir = System.getenv("STOPBOTS_SHOTS_DIR") ?: return
        val node = if (dialog) compose.onNode(isDialog()) else compose.onRoot()
        File(dir).mkdirs()
        File(dir, "$name.png").outputStream().use { node.captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    private companion object {
        const val TEAM = "507f1f77bcf86cd799439011"
    }
}
