package ai.nuphos.android.mexerica.planstatus

import ai.nuphos.android.ui.theme.NuphosTheme
import android.graphics.Bitmap
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertHeightIsAtLeast
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import java.io.File
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** MEP-775 on screen: the card with its durations, and what is allowed in the bot's details. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = android.app.Application::class, qualifiers = "pt-rBR-w411dp-h891dp-xhdpi")
class PlanStatusScreenTest {
    @get:Rule val compose = createComposeRule()

    private val week = 7 * 24 * 60 * 60 * 1000L
    private fun request(left: Long = 120_000) = System.currentTimeMillis().let {
        PlanStatusRequest("call", "wait", "ab12cd34", "Vendas", it + left, it + left + week)
    }

    private fun show(dark: Boolean = false, content: @Composable () -> Unit) = compose.setContent {
        NuphosTheme(darkTheme = dark) {
            Surface(Modifier.fillMaxWidth().testTag("page"), color = MaterialTheme.colorScheme.background) {
                Column(Modifier.padding(16.dp)) { content() }
            }
        }
    }

    private fun shot(name: String) {
        compose.waitForIdle()
        val dir = System.getenv("PLAN_STATUS_SHOTS_DIR") ?: return
        File(dir).mkdirs()
        File(dir, "$name.png").outputStream().use {
            compose.onNodeWithTag("page").captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it)
        }
    }

    private fun card(theme: String, dark: Boolean) {
        val answers = mutableListOf<PlanStatusAnswer>()
        show(dark) { PlanStatusActions(request(), true, answers::add) }
        compose.onNodeWithTag("mexerica-plan-status-once").assertIsSelected().assertHeightIsAtLeast(48.dp)
        compose.onNodeWithTag("mexerica-plan-status-expected").assertDoesNotExist()
        shot("android-cartao-$theme")
        compose.onNodeWithTag("mexerica-plan-status-confirm").performClick()
        compose.onNodeWithTag("mexerica-plan-status-seven-days").performClick().assertIsSelected()
        compose.onNodeWithTag("mexerica-plan-status-expected").assertExists()
        shot("android-7-dias-$theme")
        compose.onNodeWithTag("mexerica-plan-status-confirm").performClick()
        compose.onNodeWithTag("mexerica-plan-status-deny").performClick()
        assertEquals(listOf(PlanStatusAnswer.Once, PlanStatusAnswer.SevenDays, PlanStatusAnswer.Deny), answers)
    }

    @Test fun theCardStartsOnceAndSendsWhatWasPicked() = card("claro", dark = false)
    @Test fun theCardInTheDark() = card("escuro", dark = true)

    @Test fun pastTheWaitOnlyOnceIsLeft() {
        val answers = mutableListOf<PlanStatusAnswer>()
        show { PlanStatusActions(request(left = 1_500), true, answers::add) }
        compose.onNodeWithTag("mexerica-plan-status-seven-days").performClick()
        compose.waitUntil(10_000) { compose.onAllNodes(androidx.compose.ui.test.hasTestTag("mexerica-plan-status-seven-days")).fetchSemanticsNodes().isEmpty() }
        compose.onNodeWithTag("mexerica-plan-status-once").assertIsSelected()
        compose.onNodeWithTag("mexerica-plan-status-confirm").performClick()
        assertEquals(listOf(PlanStatusAnswer.Once), answers)
    }

    @Test fun nothingAnswersWhileTheChatCannotReply() {
        show { PlanStatusActions(request(), false) { error("answered") } }
        for (tag in listOf("once", "seven-days", "confirm", "deny")) compose.onNodeWithTag("mexerica-plan-status-$tag").assertIsNotEnabled()
    }

    private fun list(theme: String, dark: Boolean) {
        var kept = true
        val model = PlanStatusModel(PlanStatusApi { method, _, _, _ ->
            if (method == "DELETE") """{"revoked":true}""".also { kept = false }
            else if (kept) """{"rules":[{"id":"r1","planRef":"ab12cd34","expiresAt":${System.currentTimeMillis() + week}}]}""" else """{"rules":[]}"""
        }, "t1", "b1")
        runBlocking { model.load() }
        show(dark) { PlanStatusRules(model) }
        shot("android-lista-$theme")
        compose.onNodeWithTag("mexerica-plan-status-revoke:r1").performClick()
        compose.onNodeWithText("Revogar autorização?").assertExists()
        assertEquals(1, model.rules.size)
        compose.onNodeWithTag("mexerica-plan-status-revoke-confirm").performClick()
        compose.waitForIdle()
        compose.onNodeWithTag("mexerica-plan-status-card").assertDoesNotExist()
    }

    @Test fun revokingAsksFirstAndEmptiesTheCard() = list("claro", dark = false)
    @Test fun theListInTheDark() = list("escuro", dark = true)
}
