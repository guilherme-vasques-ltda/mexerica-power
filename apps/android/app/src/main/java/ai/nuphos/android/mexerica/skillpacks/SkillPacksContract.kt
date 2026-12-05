package ai.nuphos.android.mexerica.skillpacks

import ai.nuphos.android.data.JsonValue

/**
 * Skill packs (MEXERICA_SKILL_PACKS), as the server sends them on
 * `/teams/:teamId/mexerica-skill-packs`, the same routes Desktop reads. A server without packs
 * answers 404 or `{}` on `/capabilities`, and the section stays hidden.
 */
data class InstalledPackSkill(val name: String, val commitSha: String)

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
    /** The installed commit, short, when every skill sits on one. */
    val version: String?
        get() = installed.map { it.commitSha }.distinct().singleOrNull()?.take(7)

    val pending: Int get() = pendingNames.count { name -> installed.any { it.name == name } }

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
    val licenseMatches: Boolean,
    val skills: List<PackCandidate>,
)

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
    /** One the person can apply now. */
    val updatable: Boolean get() = status == "update_available" && problem == null && latestCommit != null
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
                InstalledPackSkill(name, skill["commitSha"]?.stringValue.orEmpty())
            },
            pendingNames = pack["update"]?.get("names")?.arrayValue.orEmpty().mapNotNull { it.stringValue },
            canRemove = pack["canRemove"]?.boolValue ?: true,
        )
    }

    fun parsePreview(body: JsonValue?): PackPreview? {
        val commit = body?.get("commitSha")?.stringValue ?: return null
        return PackPreview(
            commitSha = commit,
            licenseMatches = body["license"]?.get("matches")?.boolValue ?: true,
            skills = body["skills"]?.arrayValue.orEmpty().mapNotNull { skill ->
                val name = skill["name"]?.stringValue ?: return@mapNotNull null
                PackCandidate(
                    name = name,
                    description = skill["description"]?.stringValue,
                    path = skill["path"]?.stringValue.orEmpty(),
                    problem = skill["problem"]?.stringValue,
                    executables = strings(skill["executables"]),
                )
            },
        )
    }

    fun parseUpdates(body: JsonValue?): List<PackUpdate> = body?.get("updates")?.arrayValue.orEmpty().mapNotNull { update ->
        val name = update["name"]?.stringValue ?: return@mapNotNull null
        val changes = update["changes"]
        PackUpdate(
            name = name,
            status = update["status"]?.stringValue.orEmpty(),
            latestCommit = update["latestCommit"]?.stringValue,
            edited = update["edited"]?.boolValue == true,
            problem = update["problem"]?.stringValue,
            added = strings(changes?.get("added")),
            changed = strings(changes?.get("changed")),
            removed = strings(changes?.get("removed")),
            executables = strings(update["executables"]),
        )
    }

    /** The skills a first install picks: every one that can be installed, up to the server's limit. */
    fun defaultSelection(preview: PackPreview): List<String> =
        preview.skills.filter { it.problem == null }.map { it.name }.take(MAX_NAMES)

    fun installBody(commitSha: String, names: List<String>) = JsonValue.obj(
        "commitSha" to JsonValue.Str(commitSha),
        "names" to JsonValue.Arr(names.take(MAX_NAMES).map(JsonValue::Str)),
    )

    /** Applies every updatable skill, replacing edits only on skills the person saw were edited. */
    fun updateBody(updates: List<PackUpdate>): JsonValue? {
        val chosen = updates.filter { it.updatable }.take(MAX_NAMES)
        if (chosen.isEmpty()) return null
        return JsonValue.obj(
            "names" to JsonValue.Arr(chosen.map { JsonValue.Str(it.name) }),
            "overwriteEdited" to JsonValue.Arr(chosen.filter { it.edited }.map { JsonValue.Str(it.name) }),
            "commits" to JsonValue.Obj(chosen.associate { it.name to JsonValue.Str(it.latestCommit!!) }),
        )
    }

    private fun strings(value: JsonValue?) = value?.arrayValue.orEmpty().mapNotNull { it.stringValue }
}
