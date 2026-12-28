package ai.nuphos.android.mexerica.projects

import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.AgentConversation
import ai.nuphos.android.session.ConversationNesting

/** Who sees a project (MEP-500), as the server spells it. */
enum class ProjectVisibility(val wire: String) {
    Team("team"), Private("private"), Members("members");

    companion object {
        fun of(wire: String?) = entries.firstOrNull { it.wire == wire } ?: Team
    }
}

data class ProjectRepo(val fullName: String, val branch: String)

/** A team project from /teams/:teamId/mexerica-projects: GitHub repositories, a branch each, instructions, who sees it. */
data class ServerProject(
    val id: String,
    val name: String,
    /** Under the home folder of the computer a task runs on, e.g. `Mexerica/loja`. */
    val folder: String,
    val repos: List<ProjectRepo>,
    val instructions: String,
    val visibility: ProjectVisibility,
    val memberIds: List<String>,
    val createdBy: String,
    val canEdit: Boolean,
    val revision: Long,
)

data class ProjectDraft(
    val name: String,
    val repos: List<ProjectRepo> = emptyList(),
    val instructions: String = "",
    val visibility: ProjectVisibility = ProjectVisibility.Team,
    val memberIds: List<String> = emptyList(),
) {
    companion object {
        fun of(project: ServerProject) =
            ProjectDraft(project.name, project.repos, project.instructions, project.visibility, project.memberIds)
    }

    private val people get() = if (visibility == ProjectVisibility.Members) memberIds.toSet() else emptySet()

    /** Whether saving this over [other] would change nothing. The order of the people says nothing. */
    fun same(other: ProjectDraft) = name.trim() == other.name.trim() && repos == other.repos && instructions == other.instructions &&
        visibility == other.visibility && people == other.people

    /**
     * This draft, typed over [start], on top of [latest], the project as another change left it: what the person did not
     * change is [latest]'s. Null when both changed the same thing, unless [mine] says whose stays. Who sees the project and
     * the people chosen are one thing.
     */
    fun over(latest: ProjectDraft, start: ProjectDraft, mine: Boolean = false): ProjectDraft? {
        var result = this
        for (take in listOf<ProjectDraft.(ProjectDraft) -> ProjectDraft>(
            { copy(name = it.name) }, { copy(repos = it.repos) }, { copy(instructions = it.instructions) },
            { copy(visibility = it.visibility, memberIds = it.memberIds) },
        )) {
            if (result.take(start).same(result)) result = result.take(latest)
            else if (!mine && !start.take(latest).same(start) && !result.take(latest).same(result)) return null
        }
        return result
    }
}

/** A repository the team's GitHub App reaches, to pick from. */
data class RepoChoice(val fullName: String, val defaultBranch: String)

/** The wire shapes of the projects routes, parsed strictly enough that a bad row is skipped, never guessed. */
object ProjectsContract {
    const val MAX_NAME = 80
    const val MAX_REPOS = 20
    const val MAX_INSTRUCTIONS = 8_000
    const val CHANGED = "project_changed"
    const val BOT_SHARED = "project_bot_shared"
    /** Where a server project's row sits among Tasks' project rows. */
    const val ROW_PREFIX = ConversationNesting.PROJECT_PREFIX + "mexerica:"

    private val projectId = Regex("^[a-f0-9-]{36}$")
    private val folder = Regex("^Mexerica/[a-z0-9]+(?:-[a-z0-9]+)*$")
    private val repo = Regex("^[A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9_-][A-Za-z0-9._-]{0,99}$")
    private val branchChars = Regex("^[A-Za-z0-9._/-]+$")

    fun validProjectId(id: String?) = id != null && projectId.matches(id)
    fun isRepoName(value: String) = repo.matches(value)

    /** The branch names the server accepts: what git takes and a shell cannot misread. */
    fun isBranchName(value: String) = value.isNotEmpty() && value.length <= 200 && branchChars.matches(value) &&
        !value.startsWith("-") && !value.startsWith("/") && !value.endsWith("/") && !value.endsWith(".") &&
        !value.endsWith(".lock") && ".." !in value && "//" !in value

    fun parseCapabilities(json: JsonValue?): Boolean =
        (json?.get("projects")?.numberValue ?: 0.0) >= 1.0 || json?.get("projects")?.boolValue == true

    fun parseProject(json: JsonValue?): ServerProject? {
        val id = json?.get("id")?.stringValue?.takeIf(::validProjectId) ?: return null
        val name = json["name"]?.stringValue?.trim()?.takeIf { it.isNotEmpty() } ?: return null
        val path = json["folder"]?.stringValue?.takeIf(folder::matches) ?: return null
        val revision = json["revision"]?.numberValue?.toLong() ?: return null
        val repos = json["repos"]?.arrayValue.orEmpty().mapNotNull { row ->
            val fullName = row["fullName"]?.stringValue ?: return@mapNotNull null
            val branch = row["branch"]?.stringValue ?: return@mapNotNull null
            ProjectRepo(fullName, branch)
        }
        return ServerProject(
            id = id, name = name, folder = path, repos = repos,
            instructions = json["instructions"]?.stringValue.orEmpty(),
            visibility = ProjectVisibility.of(json["visibility"]?.stringValue),
            memberIds = json["memberIds"]?.arrayValue.orEmpty().mapNotNull { it.stringValue },
            createdBy = json["createdBy"]?.stringValue.orEmpty(),
            canEdit = json["canEdit"]?.boolValue == true,
            revision = revision,
        )
    }

    fun parseList(json: JsonValue?): List<ServerProject> = json?.get("projects")?.arrayValue.orEmpty().mapNotNull(::parseProject)

    fun parseRepos(json: JsonValue?): List<RepoChoice> = json?.get("repositories")?.arrayValue.orEmpty().mapNotNull { row ->
        if (row["archived"]?.boolValue == true) return@mapNotNull null
        val fullName = row["fullName"]?.stringValue?.takeIf(::isRepoName) ?: return@mapNotNull null
        RepoChoice(fullName, row["defaultBranch"]?.stringValue?.takeIf(::isBranchName) ?: "main")
    }

    /** Whether [draft] is one the server takes; the form keeps Save off until it is. */
    fun valid(draft: ProjectDraft) = draft.name.trim().let { it.isNotEmpty() && it.length <= MAX_NAME } &&
        draft.repos.size <= MAX_REPOS && draft.instructions.length <= MAX_INSTRUCTIONS &&
        draft.repos.all { isRepoName(it.fullName) && isBranchName(it.branch) } &&
        draft.repos.map { it.fullName.lowercase() }.distinct().size == draft.repos.size

    fun encode(draft: ProjectDraft, expectedRevision: Long? = null): JsonValue = JsonValue.obj(
        *listOfNotNull(
            expectedRevision?.let { "expectedRevision" to JsonValue.Number(it.toDouble()) },
            "name" to JsonValue.Str(draft.name.trim()),
            "repos" to JsonValue.Arr(draft.repos.map {
                JsonValue.obj("fullName" to JsonValue.Str(it.fullName), "branch" to JsonValue.Str(it.branch))
            }),
            "instructions" to JsonValue.Str(draft.instructions),
            "visibility" to JsonValue.Str(draft.visibility.wire),
            "memberIds" to JsonValue.Arr(
                (if (draft.visibility == ProjectVisibility.Members) draft.memberIds.distinct() else emptyList()).map { JsonValue.Str(it) },
            ),
        ).toTypedArray(),
    )

    fun moveBody(projectId: String?): JsonValue = JsonValue.obj("projectId" to (projectId?.let { JsonValue.Str(it) } ?: JsonValue.Null))

    /**
     * Desktop's `withServerProjects`: each project a row at the top of Tasks, folding the tasks opened in it; the
     * folder rows keep the rest. With no project the list stays as it was.
     */
    fun withServerProjects(rows: List<AgentConversation>, projects: List<ServerProject>, noProject: String): List<AgentConversation> {
        if (projects.isEmpty()) return rows
        val known = projects.mapTo(mutableSetOf()) { it.id }
        val listed = rows.mapTo(mutableSetOf()) { it.sessionId }
        fun folderGroup(id: String?) = id != null && id.startsWith(ConversationNesting.PROJECT_PREFIX)
        val placed = rows.map { row ->
            val underTask = row.parentSessionId != null && row.parentSessionId in listed && !folderGroup(row.parentSessionId)
            when {
                row.isProject || underTask -> row
                row.mexericaProjectId != null && row.mexericaProjectId in known -> row.copy(parentSessionId = ROW_PREFIX + row.mexericaProjectId)
                // A job a Bot started names its Bot, which this list does not hold.
                row.parentSessionId == null || !folderGroup(row.parentSessionId) -> row.copy(parentSessionId = ConversationNesting.NO_PROJECT)
                else -> row
            }
        }
        val used = placed.mapNotNullTo(mutableSetOf()) { it.parentSessionId }
        val heads = projects.map { AgentConversation(sessionId = ROW_PREFIX + it.id, title = it.name) }
        val rest = placed.filter { it.sessionId != ConversationNesting.NO_PROJECT || ConversationNesting.NO_PROJECT in used }
        val none = if (ConversationNesting.NO_PROJECT in used && rest.none { it.sessionId == ConversationNesting.NO_PROJECT })
            listOf(AgentConversation(sessionId = ConversationNesting.NO_PROJECT, title = noProject)) else emptyList()
        return heads + rest.filter { it.isProject } + none + rest.filterNot { it.isProject }
    }
}
