package ai.nuphos.android.mexerica

import ai.nuphos.android.data.BackendOrigin
import ai.nuphos.android.mexerica.notes.NoteEditorPage
import ai.nuphos.android.mexerica.notes.NoteWriteOutcome
import ai.nuphos.android.mexerica.notes.PersonalNote
import ai.nuphos.android.mexerica.people.PersonEditorPage
import ai.nuphos.android.mexerica.people.PersonWriteOutcome
import ai.nuphos.android.mexerica.people.PersonalPerson
import ai.nuphos.android.mexerica.projects.ProjectDraft
import ai.nuphos.android.mexerica.projects.ProjectFormSheet
import ai.nuphos.android.mexerica.projects.ProjectVisibility
import ai.nuphos.android.mexerica.projects.ProjectsSource
import ai.nuphos.android.mexerica.projects.ProjectsState
import ai.nuphos.android.mexerica.projects.RepoChoice
import ai.nuphos.android.mexerica.projects.ServerProject
import androidx.activity.ComponentDialog
import androidx.activity.compose.LocalOnBackPressedDispatcherOwner
import androidx.compose.runtime.Composable
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeDown
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowDialog

/** Text typed into a note, a contact or a project is never dropped without asking. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], application = android.app.Application::class, qualifiers = "en-rUS-w411dp-h891dp-xhdpi")
class UnsavedEditorsTest {
    @get:Rule val compose = createComposeRule()

    private var closed = 0
    private lateinit var systemBack: () -> Unit

    private fun show(content: @Composable () -> Unit) = compose.setContent {
        val back = LocalOnBackPressedDispatcherOwner.current!!.onBackPressedDispatcher
        systemBack = { compose.waitForIdle(); compose.runOnUiThread { back.onBackPressed() }; compose.waitForIdle() }
        content()
    }

    private fun note(outcome: NoteWriteOutcome = NoteWriteOutcome.Saved, note: PersonalNote? = saved) = show {
        NoteEditorPage(note, extras = true, busy = false, onBack = { closed++ }, onSave = { _, _, _, _, _, _, _ -> outcome }, onDelete = { _, _ -> outcome })
    }

    private val saved = PersonalNote("n", 1, "Plan", "Body", "Work")
    private val asked get() = compose.onAllNodesWithText("Discard changes?").fetchSemanticsNodes().isNotEmpty()

    @Test fun aNoteLeftWithTypedTextAsksFirst() {
        note()
        compose.onNodeWithText("Body").performTextInput("more ")
        systemBack()
        assertTrue(asked)
        assertEquals(0, closed)
        compose.onNodeWithText("Keep editing").performClick()
        compose.onNodeWithText("more Body").assertIsDisplayed()
        compose.onNodeWithTag("account-page-back").performClick()
        compose.onNodeWithTag("mexerica-drive-discard").performClick()
        assertEquals(1, closed)
    }

    @Test fun aNoteWithNothingNewClosesAtOnce() {
        note()
        compose.onNodeWithText("Plan").performTextReplacement("Plan ")
        compose.onNodeWithText("Body").performTextReplacement("x")
        compose.onNodeWithText("x").performTextReplacement("Body")
        systemBack()
        assertFalse(asked)
        assertEquals(1, closed)
    }

    @Test fun aNewEmptyNoteClosesAtOnce() {
        note(note = null)
        systemBack()
        assertFalse(asked)
        assertEquals(1, closed)
    }

    @Test fun aNoteReadAgainAfterAConflictIsNotAChange() {
        note(NoteWriteOutcome.Conflict(saved.copy(rev = 2, body = "Newer")))
        compose.onNodeWithText("Body").performTextReplacement("Mine")
        compose.onNodeWithText("Save").performClick()
        compose.onNodeWithText("Load latest version").performClick()
        systemBack()
        assertFalse(asked)
        assertEquals(1, closed)
    }

    @Test fun aNoteRemovedElsewhereAsksEvenUntouched() {
        note(NoteWriteOutcome.Gone)
        compose.onNodeWithText("Save").performClick()
        systemBack()
        assertTrue(asked)
        assertEquals(0, closed)
    }

    @Test fun aContactLeftWithTypedTextAsksFirst() {
        show {
            PersonEditorPage(PersonalPerson("p", 1, "Ana", contact = null), extras = false, busy = false, onBack = { closed++ },
                onSave = { _, _, _, _, _, _, _ -> PersonWriteOutcome.Saved })
        }
        compose.onNodeWithText("Ana").performTextInput("Mari")
        systemBack()
        assertTrue(asked)
        assertEquals(0, closed)
        compose.onNodeWithText("Keep editing").performClick()
        compose.onNodeWithText("MariAna").performTextReplacement("Ana")
        systemBack()
        assertEquals(1, closed)
    }

    private val project = ServerProject("00000000-0000-4000-8000-000000000001", "Store", "Mexerica/store", emptyList(), "", ProjectVisibility.Team, emptyList(), "me", true, 1)
    private val state = ProjectsState(object : ProjectsSource {
        override suspend fun supported() = true
        override suspend fun list() = listOf(project)
        override suspend fun create(draft: ProjectDraft) = project
        override suspend fun update(id: String, expectedRevision: Long, draft: ProjectDraft) = project
        override suspend fun remove(id: String) = Unit
        override suspend fun moveBot(sessionId: String, projectId: String?) = Unit
        override suspend fun repositories() = emptyList<RepoChoice>()
    })

    private fun projectForm() {
        BackendOrigin.bind("test", "https://localhost")
        runBlocking { state.load() }
        state.editing = project
        show { ProjectFormSheet(state, "test", "team") }
        compose.waitForIdle()
    }

    private fun swipeAway() {
        compose.onNodeWithTag("project-form").performTouchInput { swipeDown(startY = 10f, endY = 1600f, durationMillis = 150) }
        compose.waitForIdle()
    }

    @Test fun aProjectWithTypedTextStaysOpen() {
        projectForm()
        compose.onNodeWithTag("project-name").performTextInput("My ")
        swipeAway()
        assertEquals(project, state.editing)
        compose.onNodeWithTag("project-name").assertIsDisplayed()
        if (asked) compose.onNodeWithText("Keep editing").performClick()
        compose.onNodeWithText("Cancel").performScrollTo().performClick()
        assertTrue(asked)
        compose.onNodeWithText("Keep editing").performClick()
        compose.onNodeWithTag("project-name").assertIsDisplayed()
        compose.onNodeWithText("Cancel").performClick()
        compose.onNodeWithTag("mexerica-drive-discard").performClick()
        assertNull(state.editing)
    }

    @Test fun backAsksOverAProjectWithTypedText() {
        projectForm()
        compose.onNodeWithTag("project-name").performTextInput("My ")
        compose.waitForIdle()
        compose.runOnUiThread { (ShadowDialog.getLatestDialog() as ComponentDialog).onBackPressedDispatcher.onBackPressed() }
        compose.waitForIdle()
        assertTrue(asked)
        compose.onNodeWithText("Keep editing").performClick()
        compose.onNodeWithTag("project-name").assertIsDisplayed()
        assertEquals(project, state.editing)
    }

    @Test fun aProjectPutBackAsItWasIsNotAChange() {
        val ana = ProjectDraft("Store", visibility = ProjectVisibility.Members, memberIds = listOf("ana", "bo"))
        assertTrue(ana.copy(name = "Store ", memberIds = listOf("bo", "ana")).same(ana))
        assertFalse(ana.copy(memberIds = listOf("ana")).same(ana))
        assertFalse(ana.copy(visibility = ProjectVisibility.Team).same(ana))
        // People are only kept with "members", so picking some and going back to the team is nothing new.
        val team = ana.copy(visibility = ProjectVisibility.Team, memberIds = emptyList())
        assertTrue(team.copy(memberIds = listOf("ana")).same(team))
    }

    @Test fun anUntouchedProjectSwipesAway() {
        projectForm()
        swipeAway()
        assertNull(state.editing)
    }
}
