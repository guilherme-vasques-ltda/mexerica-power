package ai.nuphos.android.mexerica.projects

import ai.nuphos.android.FormsKeptOnDarkModeTest
import ai.nuphos.android.NuphosApplication
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.mexerica.home.MexericaHome
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** A refused move is explained in the app's language, never with the server's English sentence. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], application = NuphosApplication::class, qualifiers = "pt-rBR-w411dp-h891dp-xhdpi",
    instrumentedPackages = ["ai.nuphos.android.phone"], shadows = [FormsKeptOnDarkModeTest.NoBundledRuntime::class])
class ProjectRefusalLanguageTest {
    @get:Rule val compose = createComposeRule()

    private val mine = ServerProject("00000000-0000-4000-8000-000000000001", "Store", "Mexerica/store", emptyList(), "",
        ProjectVisibility.Team, emptyList(), "me", true, 1)
    private val theirs = mine.copy(name = "Shop", revision = 2)

    private fun refusing(code: String?, status: Int, lostReads: Int = 0) = ProjectsState(object : ProjectsSource {
        override suspend fun supported() = true
        private var lost = lostReads
        override suspend fun list() = if (lost-- > 0) throw java.io.IOException("timeout") else listOf(theirs)
        override suspend fun create(draft: ProjectDraft) = error("unused")
        override suspend fun update(id: String, expectedRevision: Long, draft: ProjectDraft) =
            throw AgentChatApi.Conflict.Other(code, SERVER_WORDS, status)
        override suspend fun remove(id: String) = Unit
        override suspend fun moveBot(sessionId: String, projectId: String?) =
            throw AgentChatApi.Conflict.Other(code, SERVER_WORDS, status)
        override suspend fun repositories() = emptyList<RepoChoice>()
    })

    private fun show(state: ProjectsState) = compose.setContent { BotProjectSheet(MexericaHome("token", null, null, state)) {} }

    private fun refuse(code: String?, status: Int) {
        val state = refusing(code, status)
        assertEquals(false, runBlocking { state.moveBot("bot", "project") })
        show(state)
    }

    private fun says(text: String) {
        compose.onNodeWithText(text).assertIsDisplayed()
        compose.onNodeWithText(SERVER_WORDS).assertDoesNotExist()
    }

    @Test fun aBotOthersTalkTo() {
        refuse("project_bot_shared", 409)
        says("Agentes com quem outras pessoas conversam só entram em projetos que a equipe toda vê.")
    }

    @Test fun anyOtherRefusal() {
        refuse("project_not_found", 404)
        says("Não foi possível salvar. Tente de novo.")
    }

    @Test fun aRefusalWithoutACode() {
        refuse(null, 502)
        says("Não foi possível salvar. Tente de novo.")
    }

    /** The save could not read what they changed, to keep both. */
    @Test fun aProjectSomeoneElseChangedIsReadAgain() {
        val state = refusing("project_changed", 409, lostReads = 1)
        state.opened = mine
        state.editing = mine
        assertEquals(null, runBlocking { state.save(mine, ProjectDraft.of(mine)) })
        assertEquals(theirs, state.opened)
        assertEquals("What was typed stays on screen", mine, state.editing)
        show(state)
        says("Outra pessoa alterou este projeto. Abra de novo para conferir as mudanças antes de salvar.")
    }

    private companion object {
        const val SERVER_WORDS = "The server's own words"
    }
}
