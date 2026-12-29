package ai.nuphos.android.mexerica.botinitiative

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.ui.theme.NuphosTheme
import android.graphics.Bitmap
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.runBlocking
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/** MEP-1769: the card that lets a Bot write first, over a fake server with made-up data. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = android.app.Application::class, qualifiers = "pt-rBR-w411dp-h480dp-xhdpi")
class BotInitiativeCardTest {
    @get:Rule val compose = createComposeRule()

    private var status = 200
    private var available = true
    private var deletionPending = false
    private var enabled = false
    private var turnedOffAt = "null"

    private fun open(dark: Boolean = false) {
        val model = BotInitiativeModel(BotInitiativeApi { _, _, body ->
            if (status != 200) throw AgentChatApi.Conflict.Other("synthetic", "", status)
            body?.get("enabled")?.boolValue?.let { enabled = it }
            """{"available":$available,"deletionPending":$deletionPending,"enabled":$enabled,"quietStart":1320,"quietEnd":480,"turnedOffAt":$turnedOffAt,
                "limits":{"perBot":4,"perPerson":6,"ignored":3}}"""
        }, "b1") { "America/Sao_Paulo" }
        runBlocking { model.load() }
        compose.setContent {
            NuphosTheme(darkTheme = dark) {
                Surface(color = MaterialTheme.colorScheme.background) { Box(Modifier.padding(16.dp)) { BotInitiativeEntry(model) } }
            }
        }
    }

    private fun switch() = compose.onNodeWithTag("mexerica-bot-initiative-switch")

    @Test fun startsOffAndTurnsOnAndOff() {
        open()
        switch().assertIsOff()
        compose.onNodeWithText("Até 4 mensagens por dia, e 6 por dia somando todos os seus Agentes.", useUnmergedTree = true).assertIsDisplayed()
        save("desligado-claro")
        switch().performClick().assertIsOn()
        compose.onNodeWithTag("mexerica-bot-initiative-quiet").assertIsDisplayed()
        save("ligado-claro")
        switch().performClick().assertIsOff()
    }

    @Test fun darkPicture() {
        enabled = true
        open(dark = true)
        switch().assertIsOn()
        save("ligado-escuro")
    }

    @Test fun aRefusedSavePutsTheSwitchBackAndSaysSo() {
        enabled = true
        open()
        status = 500
        switch().performClick().assertIsOn()
        compose.onNodeWithTag("mexerica-bot-initiative-problem").assertIsDisplayed()
    }

    @Test fun aBotThatGaveUpSaysSo() {
        turnedOffAt = "\"2026-12-23T10:00:00.000Z\""
        open()
        compose.onNodeWithText("Desligado depois de 3 mensagens sem resposta sua.", useUnmergedTree = true).assertIsDisplayed()
        save("desligou-sozinho-claro")
    }

    @Test fun withoutAPrivateChatItCanOnlyBeTurnedOff() {
        available = false
        open()
        switch().assertIsNotEnabled()
    }

    @Test fun oneAlreadyOnWithoutAPrivateChatCanBeTurnedOff() {
        available = false
        enabled = true
        open()
        switch().assertIsEnabled()
    }

    @Test fun anAccountBeingDeletedSaysSoAndCanOnlyBeTurnedOff() {
        available = false
        deletionPending = true
        enabled = true
        open()
        compose.onNodeWithText("Sua conta está sendo excluída, então este Agente não escreve para você.", useUnmergedTree = true).assertIsDisplayed()
        save("conta-em-exclusao-claro")
        switch().assertIsEnabled().performClick().assertIsOff().assertIsNotEnabled()
    }

    @Test fun anOlderServerShowsNothing() {
        status = 404
        open()
        compose.onAllNodesWithTag("mexerica-bot-initiative-card").assertCountEquals(0)
    }

    @Test fun aFailureOffersAnotherTry() {
        status = 500
        open()
        status = 200
        compose.onNodeWithTag("mexerica-bot-initiative-retry").performClick()
        switch().assertIsOff()
    }

    private fun save(name: String) {
        val dir = System.getenv("BOT_INITIATIVE_SHOTS_DIR") ?: return
        File(dir).mkdirs()
        File(dir, "$name.png").outputStream().use { compose.onRoot().captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it) }
    }
}
