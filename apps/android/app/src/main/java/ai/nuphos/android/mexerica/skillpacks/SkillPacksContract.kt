package ai.nuphos.android.mexerica.skillpacks

import ai.nuphos.android.data.JsonValue

/**
 * Skill packs (MEXERICA_SKILL_PACKS), as the server sends them on
 * `/teams/:teamId/mexerica-skill-packs`, the same routes Desktop reads. A server without packs
 * answers 404 or `{}` on `/capabilities`, and the section stays hidden.
 */
data class InstalledPackSkill(val name: String, val commitSha: String, val installedAt: String)

data class SkillPack(
    val id: String,
    val repo: String,
    val title: String,
    val publisher: String,
    val description: String,
    val descriptionPtBr: String?,
    val license: String,
    val installed: List<InstalledPackSkill>,
    /** Skills the server's background check found behind the latest commit; empty on an older server. */
    val pendingNames: List<String>,
    /** False when this person may not delete these skills; absent on an older server. */
    val canRemove: Boolean,
) {
    /** The version a person sees: the short commit of the newest install. */
    val version: String?
        get() = installed.maxByOrNull { it.installedAt }?.commitSha?.take(7)

    val pending: Int get() = pendingNames.size

    fun describe(language: String): String =
        if (language.startsWith("pt") && !descriptionPtBr.isNullOrBlank()) descriptionPtBr else description
}

data class PackCandidate(
    val name: String,
    val description: String?,
    val path: String,
    val problem: String?,
    val executables: List<String>,
)

data class PackPreview(
    val commitSha: String,
    val license: String,
    val licenseMatches: Boolean,
    val skills: List<PackCandidate>,
    /** Names this preview; the install that follows sends it back. */
    val reviewId: String,
)

/** The update list the person reviews, named by [reviewId] for the update that follows. */
data class PackUpdates(val updates: List<PackUpdate>, val reviewId: String)

data class PackUpdate(
    val name: String,
    val status: String,
    val latestCommit: String?,
    val edited: Boolean,
    val problem: String?,
    val added: List<String>,
    val changed: List<String>,
    val removed: List<String>,
    val executables: List<String>,
) {
    /** One the person can apply now. A skill edited here is local content: the pack never replaces it. */
    val updatable: Boolean get() = status == "update_available" && problem == null && !edited && latestCommit != null
}

object SkillPacksContract {
    /** The most skills one install or update names, as the server allows. */
    const val MAX_NAMES = 50

    fun parseCapabilities(body: JsonValue?): Boolean = body?.get("skillPacks")?.numberValue == 1.0

    fun parsePacks(body: JsonValue?): List<SkillPack> = body?.get("packs")?.arrayValue.orEmpty().mapNotNull { pack ->
        val id = pack["id"]?.stringValue ?: return@mapNotNull null
        val repo = pack["repo"]?.stringValue ?: return@mapNotNull null
        val title = pack["title"]?.stringValue ?: return@mapNotNull null
        val installed = pack["installed"]?.arrayValue ?: return@mapNotNull null
        SkillPack(
            id = id,
            repo = repo,
            title = title,
            publisher = pack["publisher"]?.stringValue.orEmpty(),
            description = pack["description"]?.get("en")?.stringValue.orEmpty(),
            descriptionPtBr = pack["description"]?.get("pt-BR")?.stringValue,
            license = pack["license"]?.stringValue.orEmpty(),
            installed = installed.mapNotNull { skill ->
                val name = skill["name"]?.stringValue ?: return@mapNotNull null
                InstalledPackSkill(name, skill["commitSha"]?.stringValue.orEmpty(), skill["installedAt"]?.stringValue.orEmpty())
            },
            pendingNames = pack["update"]?.get("names")?.arrayValue.orEmpty().mapNotNull { it.stringValue },
            canRemove = pack["canRemove"]?.boolValue ?: true,
        )
    }

    fun parsePreview(body: JsonValue?): PackPreview? {
        val commit = body?.get("commitSha")?.stringValue ?: return null
        val reviewId = body["reviewId"]?.stringValue ?: return null
        return PackPreview(
            reviewId = reviewId,
            commitSha = commit,
            license = body["license"]?.get("spdx")?.stringValue.orEmpty(),
            licenseMatches = body["license"]?.get("matches")?.boolValue ?: true,
            skills = body["skills"]?.arrayValue.orEmpty().mapNotNull { skill ->
                val name = skill["name"]?.stringValue ?: return@mapNotNull null
                PackCandidate(
                    name = name,
                    description = skill["description"]?.stringValue,
                    path = skill["path"]?.stringValue.orEmpty(),
                    problem = problem(skill["problem"]),
                    executables = strings(skill["executables"]),
                )
            },
        )
    }

    fun parseUpdates(body: JsonValue?): PackUpdates? {
        val reviewId = body?.get("reviewId")?.stringValue ?: return null
        return PackUpdates(updateList(body), reviewId)
    }

    private fun updateList(body: JsonValue): List<PackUpdate> = body["updates"]?.arrayValue.orEmpty().mapNotNull { update ->
        val name = update["name"]?.stringValue ?: return@mapNotNull null
        val changes = update["changes"]
        PackUpdate(
            name = name,
            status = update["status"]?.stringValue.orEmpty(),
            latestCommit = update["latestCommit"]?.stringValue,
            edited = update["edited"]?.boolValue == true,
            problem = problem(update["problem"]),
            added = strings(changes?.get("added")),
            changed = strings(changes?.get("changed")),
            removed = strings(changes?.get("removed")),
            executables = strings(update["executables"]),
        )
    }

    /** The folder a skill sits in inside the pack, e.g. "engineering" or "in-progress". */
    fun category(path: String): String? = path.split('/').let { if (it.size >= 2) it[it.size - 2] else null }

    /** Skills that can be installed and are not in-progress, picked by default. */
    fun defaultSelection(preview: PackPreview): List<String> =
        preview.skills.filter { it.problem == null && category(it.path) != "in-progress" }.map { it.name }.take(MAX_NAMES)

    fun installBody(preview: PackPreview, names: List<String>) = JsonValue.obj(
        "commitSha" to JsonValue.Str(preview.commitSha),
        "names" to JsonValue.Arr(preview.skills.filter { it.problem == null && it.name in names }
            .take(MAX_NAMES).map { JsonValue.Str(it.name) }),
        "reviewId" to JsonValue.Str(preview.reviewId),
    )

    /** The chosen updatable skills at the commits the person reviewed. An edited skill is never replaced. */
    fun updateBody(updates: PackUpdates, names: Collection<String>): JsonValue? {
        val chosen = updates.updates.filter { it.updatable && it.name in names }.take(MAX_NAMES)
        if (chosen.isEmpty()) return null
        return JsonValue.obj(
            "names" to JsonValue.Arr(chosen.map { JsonValue.Str(it.name) }),
            "overwriteEdited" to JsonValue.Arr(emptyList()),
            "commits" to JsonValue.Obj(chosen.associate { it.name to JsonValue.Str(it.latestCommit!!) }),
            "reviewId" to JsonValue.Str(updates.reviewId),
        )
    }

    /** The server sends `{ code, message }` or null; any other non-null value is a problem too. */
    private fun problem(value: JsonValue?): String? = when (value) {
        null, JsonValue.Null -> null
        else -> value["code"]?.stringValue ?: value.stringValue ?: ""
    }

    private fun strings(value: JsonValue?) = value?.arrayValue.orEmpty().mapNotNull { it.stringValue }
}
