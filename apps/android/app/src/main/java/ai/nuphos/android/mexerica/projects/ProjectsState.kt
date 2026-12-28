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
            block()?.also { projects = runCatching { source.list() }.getOrDefault(projects) }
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

    /** The project as another change left it, when that change and the form's are to the same thing. */
    var clash by mutableStateOf<ServerProject?>(null)

    /** Saves [draft], typed over [project]. A change that came first stays, except where the draft changes the same: then [clash]. */
    suspend fun save(project: ServerProject?, draft: ProjectDraft): ServerProject? {
        var other: ServerProject? = null
        val saved = run { if (project == null) source.create(draft) else update(project, draft) { other = it } }
        // Asked only once this save has ended, so the save its answer starts is the one in flight. The page behind the form shows
        // what was read; the form keeps what was typed.
        other?.let { latest ->
            if (opened?.id == latest.id) opened = latest
            clash = latest
        }
        return saved
    }

    /** Null, with the project as it is now to [clashes], when nothing was saved. */
    private suspend fun update(project: ServerProject, draft: ProjectDraft, clashes: (ServerProject) -> Unit): ServerProject? {
        var base = project
        var sent = draft
        while (true) {
            try {
                return source.update(base.id, base.revision, sent)
            } catch (e: AgentChatApi.Conflict.Other) {
                if (e.code != ProjectsContract.CHANGED) throw e
                val list = runCatching { source.list() }.getOrElse { if (it is CancellationException) throw it; throw e }
                projects = list
                val latest = list.firstOrNull { it.id == base.id && it.revision > base.revision } ?: throw e
                val held = ProjectDraft.of(latest)
                sent = sent.over(held, ProjectDraft.of(base)) ?: return null.also { clashes(latest) }
                if (sent.same(held)) return latest
                base = latest
            }
        }
    }

    suspend fun remove(project: ServerProject): Boolean = run { source.remove(project.id) } != null

    suspend fun moveBot(sessionId: String, projectId: String?): Boolean = run { source.moveBot(sessionId, projectId) } != null

    suspend fun repositories(): List<RepoChoice> = runCatching { source.repositories() }.getOrElse {
        if (it is CancellationException) throw it
        emptyList()
    }
}
