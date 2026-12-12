package ai.nuphos.android.mexerica.projects

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import kotlinx.coroutines.CancellationException
import java.net.URLEncoder

/** The calls the projects make (MEP-500). An interface so the state and its tests share one shape. */
interface ProjectsSource {
    suspend fun supported(): Boolean
    suspend fun list(): List<ServerProject>
    suspend fun create(draft: ProjectDraft): ServerProject
    suspend fun update(id: String, expectedRevision: Long, draft: ProjectDraft): ServerProject
    suspend fun remove(id: String)
    suspend fun moveBot(sessionId: String, projectId: String?)
    suspend fun repositories(): List<RepoChoice>
}

class ProjectsApi(
    private val teamId: String,
    private val http: suspend (method: String, path: String, body: JsonValue?) -> String,
) : ProjectsSource {
    constructor(token: String, teamId: String) : this(teamId, { method, path, body -> AgentChatApi.send(method, path, token, emptyList(), body) })

    private val team get() = URLEncoder.encode(teamId, "UTF-8")
    private val base get() = "teams/$team/mexerica-projects"

    private suspend fun json(method: String, path: String, body: JsonValue? = null): JsonValue =
        http(method, path, body).let { if (it.isBlank()) JsonValue.Null else JsonValue.parse(it) ?: JsonValue.Null }

    private fun project(json: JsonValue) = ProjectsContract.parseProject(json) ?: throw IllegalStateException("project")

    private fun checked(id: String) = id.also { require(ProjectsContract.validProjectId(it)) }

    /** Any failure, a 404 from an older server included, reads as "no projects here". */
    override suspend fun supported(): Boolean = try {
        ProjectsContract.parseCapabilities(json("GET", "$base/capabilities"))
    } catch (e: CancellationException) { throw e } catch (e: Exception) { false }

    override suspend fun list() = ProjectsContract.parseList(json("GET", base))

    override suspend fun create(draft: ProjectDraft) = project(json("POST", base, ProjectsContract.encode(draft)))

    override suspend fun update(id: String, expectedRevision: Long, draft: ProjectDraft) =
        project(json("PATCH", "$base/${checked(id)}", ProjectsContract.encode(draft, expectedRevision)))

    override suspend fun remove(id: String) {
        json("DELETE", "$base/${checked(id)}")
    }

    override suspend fun moveBot(sessionId: String, projectId: String?) {
        json("PUT", "$base/bots/${URLEncoder.encode(sessionId, "UTF-8")}", ProjectsContract.moveBody(projectId?.let(::checked)))
    }

    /** Every repository the team's GitHub App installations reach. */
    override suspend fun repositories(): List<RepoChoice> {
        val installations = json("GET", "teams/$team/github-installations")["installations"]?.arrayValue.orEmpty()
            .mapNotNull { it["installationId"]?.numberValue?.toLong() }
        return installations.flatMap { id ->
            try {
                ProjectsContract.parseRepos(json("GET", "teams/$team/github-installations/$id/repositories"))
            } catch (e: CancellationException) { throw e } catch (e: Exception) { emptyList() }
        }.distinctBy { it.fullName.lowercase() }.sortedBy { it.fullName.lowercase() }
    }
}
