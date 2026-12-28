// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android

import ai.nuphos.android.session.HistoryStatus.Observation.Kind
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.AgentConversation
import ai.nuphos.android.model.Words
import ai.nuphos.android.session.ConversationNesting
import ai.nuphos.android.session.HistoryStatus
import ai.nuphos.android.ui.agent.ConversationRow
import android.content.Context
import android.content.res.Configuration
import android.content.ContextWrapper
import android.content.res.Resources
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.util.Locale
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/** A Task's status reads the same outside English: the activity dots and a folded family's order. Local data only. */
@RunWith(AndroidJUnit4::class)
class HistoryStatusLocaleDeviceTest {
    @get:Rule val compose = createComposeRule()
    private val app = InstrumentationRegistry.getInstrumentation().targetContext.applicationContext
    private val saved = Words.context
    private val zh: Context = app.createConfigurationContext(Configuration(app.resources.configuration).apply { setLocale(Locale.forLanguageTag("zh-TW")) })

    @Suppress("DEPRECATION")
    private val collided: Context = object : ContextWrapper(zh) {
        private val words = object : Resources(zh.assets, zh.resources.displayMetrics, zh.resources.configuration) {
            private fun same(id: Int) = if (id == R.string.convtext_status_paused) R.string.convtext_status_running else id
            override fun getString(id: Int): String = super.getString(same(id))
            override fun getText(id: Int): CharSequence = super.getText(same(id))
        }
        override fun getResources(): Resources = words
    }

    @After fun restore() { Words.context = saved }

    private fun row(id: String, phase: String? = null, parent: String? = null) = AgentConversation(id, "team", "Synthetic $id",
        isOwner = true, parentSessionId = parent,
        runtimeState = phase?.let { JsonValue.parse("""{"schemaVersion":2,"state":"active","phase":"$it","epoch":"e","revision":1}""") })

    private fun kind(row: AgentConversation): Kind? {
        val now = 100.0
        return HistoryStatus.observe(row, now).kind(now)
    }

    @Test fun foldedFamilyShowsRunningOverPausedInChinese() {
        Words.context = zh
        val rows = listOf(row("root"), row("paused", "resume_disconnected", "root"), row("running", "working", "root"))
        val folded = ConversationNesting.nest(rows, folded = setOf("root")).rows.single()
        val status = ConversationNesting.status(folded, ::kind)
        assertNotEquals("Running", zh.getString(R.string.convtext_status_running))
        assertEquals(Kind.RUNNING, status)
    }

    @Test fun runningRowSaysSoInChinese() {
        Words.context = zh
        val running = row("running", "working")
        compose.setContent {
            CompositionLocalProvider(LocalContext provides zh, LocalResources provides zh.resources, LocalConfiguration provides zh.resources.configuration) {
                MaterialTheme { ConversationRow(running, kind(running), onClick = {}) }
            }
        }
        compose.onNode(SemanticsMatcher.expectValue(SemanticsProperties.StateDescription, zh.getString(R.string.convtext_status_running)), useUnmergedTree = true).assertExists()
    }

    @Test fun pausedRowKeepsItsIconWhenTwoTranslationsMatch() {
        Words.context = collided
        val paused = row("paused", "resume_disconnected")
        compose.setContent {
            CompositionLocalProvider(LocalContext provides collided, LocalResources provides collided.resources,
                LocalConfiguration provides collided.resources.configuration) {
                MaterialTheme { ConversationRow(paused, kind(paused), onClick = {}) }
            }
        }
        compose.onNodeWithTag("task-paused:paused", useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("task-state:paused", useUnmergedTree = true).assertDoesNotExist()
    }
}
