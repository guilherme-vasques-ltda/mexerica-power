package ai.nuphos.android.mexerica.projects

import ai.nuphos.android.data.AgentChatApi
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException

/** What the projects screens show for one workspace, and the one change in flight. */
@Stable
class ProjectsState(private val source: ProjectsSource) {
    var supported by mutableStateOf(false)
        private set
    var projects by mutableStateOf<List<ServerProject>>(emptyList())
        private set
    var listOpen by mutableStateOf(false)
    /** The list with its order and pins being changed. */
    var arranging by mutableStateOf(false)
    var opened by mutableStateOf<ServerProject?>(null)
    /** The project being edited; a blank draft with no project is a new one. */
    var editing by mutableStateOf<ServerProject?>(null)
    var creating by mutableStateOf(false)
    /** The Bot whose project is being chosen, from its menu. */
    var movingBot by mutableStateOf<ai.nuphos.android.model.AgentConversation?>(null)
    var busy by mutableStateOf(false)
        private set
    /** The server's code for the last refused change, empty when it gave none; shown once, in the app's language. */
    var error by mutableStateOf<String?>(null)

    suspend fun load() {
        supported = source.supported()
        projects = if (supported) runCatching { source.list() }.getOrElse { if (it is CancellationException) throw it; projects } else emptyList()
    }

    fun arrange() {
        arranging = true
        listOpen = true
    }

    fun named(id: String?) = projects.firstOrNull { it.id == id }

    private suspend fun <T> run(block: suspend () -> T): T? {
        busy = true
        error = null
        return try {
            block().also { projects = runCatching { source.list() }.getOrDefault(projects) }
        } catch (e: CancellationException) {
            throw e
        } catch (e: AgentChatApi.Conflict.Other) {
            error = e.code.orEmpty()
            // Opening it again after someone else's change starts from what they saved.
            if (e.code == ProjectsContract.CHANGED) {
                projects = runCatching { source.list() }.getOrElse { if (it is CancellationException) throw it; projects }
                opened = named(opened?.id) ?: opened
            }
            null
        } catch (e: Exception) {
            error = ""
            null
        } finally {
            busy = false
        }
    }

    suspend fun save(project: ServerProject?, draft: ProjectDraft): ServerProject? = run {
        if (project == null) source.create(draft) else source.update(project.id, project.revision, draft)
    }

    suspend fun remove(project: ServerProject): Boolean = run { source.remove(project.id) } != null

    suspend fun moveBot(sessionId: String, projectId: String?): Boolean = run { source.moveBot(sessionId, projectId) } != null

    suspend fun repositories(): List<RepoChoice> = runCatching { source.repositories() }.getOrElse {
        if (it is CancellationException) throw it
        emptyList()
    }
}
