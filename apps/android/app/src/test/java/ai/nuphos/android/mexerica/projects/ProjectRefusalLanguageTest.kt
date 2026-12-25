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

    private fun refuse(code: String, status: Int) {
        val state = ProjectsState(object : ProjectsSource {
            override suspend fun supported() = true
            override suspend fun list() = emptyList<ServerProject>()
            override suspend fun create(draft: ProjectDraft) = error("unused")
            override suspend fun update(id: String, expectedRevision: Long, draft: ProjectDraft) = error("unused")
            override suspend fun remove(id: String) = Unit
            override suspend fun moveBot(sessionId: String, projectId: String?) =
                throw AgentChatApi.Conflict.Other(code, SERVER_WORDS, status)
            override suspend fun repositories() = emptyList<RepoChoice>()
        })
        assertEquals(false, runBlocking { state.moveBot("bot", "project") })
        compose.setContent { BotProjectSheet(MexericaHome("token", null, null, state)) {} }
    }

    private fun says(text: String) {
        compose.onNodeWithText(text).assertIsDisplayed()
        compose.onNodeWithText(SERVER_WORDS).assertDoesNotExist()
    }

    @Test fun aBotOthersTalkTo() {
        refuse("project_bot_shared", 409)
        says("Bots com quem outras pessoas conversam só entram em projetos que a equipe toda vê.")
    }

    @Test fun anyOtherRefusal() {
        refuse("project_not_found", 404)
        says("Não foi possível salvar. Tente de novo.")
    }

    private companion object {
        const val SERVER_WORDS = "The server's own words"
    }
}
