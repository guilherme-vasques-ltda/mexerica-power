package ai.nuphos.android.mexerica.mail

import ai.nuphos.android.ui.theme.NuphosTheme
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** MEP-1986: a server that failed to answer is not a server without E-mail. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = android.app.Application::class, qualifiers = "pt-rBR-w411dp-h891dp-xhdpi")
class MailUnavailableTest {
    @get:Rule val compose = createComposeRule()
    private val server = MailFakeServer()

    private fun store() = MailStore(server.api, CoroutineScope(Dispatchers.Main + SupervisorJob())).also { runBlocking { it.refresh() } }

    @Test fun aFailedReadKeepsTheWayInAndCanBeTriedAgain() {
        server.refuse = "/state" to "internal_error"
        server.active = false
        val store = store()
        assertTrue(store.offered)
        assertNull(store.state)
        compose.setContent { NuphosTheme { MexericaMailPage(store, {}, {}) } }
        compose.onNodeWithText("O E-mail não carregou.").assertIsDisplayed()

        server.refuse = null
        compose.onNodeWithTag("mail-retry").performClick()
        compose.waitUntil(10_000) { compose.onAllNodesWithTag("mail-turn-on").fetchSemanticsNodes().isNotEmpty() }
        assertFalse(store.failed)
    }

    @Test fun tryingAgainOnAServerWithoutEmailSaysSo() {
        server.refuse = "/state" to "internal_error"
        val store = store()
        compose.setContent { NuphosTheme { MexericaMailPage(store, {}, {}) } }
        compose.onNodeWithTag("mail-retry").assertIsDisplayed()

        server.refuse = null
        server.offered = false
        compose.onNodeWithTag("mail-retry").performClick()
        compose.waitUntil(10_000) { compose.onAllNodesWithText("Este servidor não tem E-mail.").fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithTag("mail-retry").assertDoesNotExist()
        assertFalse(store.offered)
    }

    @Test fun tryAgainWaitsWhileItIsAsking() {
        compose.setContent { NuphosTheme { MailRetry("Synthetic", busy = true) {} } }
        compose.onNodeWithTag("mail-retry").assertIsNotEnabled()
        compose.onNodeWithText("Carregando…").assertIsDisplayed()
    }

    @Test fun aServerWithoutEmailStaysWithoutAWayInWhenALaterReadFails() {
        server.offered = false
        val store = store()
        server.offered = true
        server.refuse = "/state" to "internal_error"
        runBlocking { store.refresh() }
        assertFalse(store.offered)
    }
}
