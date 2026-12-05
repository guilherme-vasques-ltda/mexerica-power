package ai.nuphos.android.mexerica.skillpacks

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.NuphosApi
import kotlinx.coroutines.CancellationException

/** The server calls the skill pack section makes, the same routes Desktop's main process calls. */
class SkillPacksApi(
    private val http: suspend (method: String, path: String, query: List<Pair<String, String>>, body: JsonValue?) -> String,
) {
    constructor(token: String) : this({ method, path, query, body -> AgentChatApi.send(method, path, token, query, body) })

    private suspend fun json(method: String, path: String, personal: Boolean, body: JsonValue? = null) =
        http(method, path, if (personal) listOf("scope" to "personal") else emptyList(), body)
            .let { if (it.isBlank()) JsonValue.Null else JsonValue.parse(it) }

    private fun base(teamId: String) = "teams/${segment(teamId)}/mexerica-skill-packs"

    /** Any refusal, or a server one version behind, is "no packs": the section stays hidden. */
    suspend fun capabilities(teamId: String): Boolean = try {
        SkillPacksContract.parseCapabilities(json("GET", "${base(teamId)}/capabilities", false))
    } catch (e: CancellationException) { throw e } catch (e: Exception) {
        val refused = e as? AgentChatApi.Conflict.Other
        if (refused != null && (refused.status == 404 || refused.code in UNAVAILABLE)) false else throw e
    }

    suspend fun packs(teamId: String, personal: Boolean): List<SkillPack> =
        SkillPacksContract.parsePacks(json("GET", base(teamId), personal))

    suspend fun preview(teamId: String, packId: String, personal: Boolean): PackPreview =
        SkillPacksContract.parsePreview(json("POST", "${base(teamId)}/${segment(packId)}/preview", personal))
            ?: throw NuphosApi.Failure.InvalidResponse

    suspend fun install(teamId: String, packId: String, personal: Boolean, commitSha: String, names: List<String>) {
        json("POST", "${base(teamId)}/${segment(packId)}/install", personal, SkillPacksContract.installBody(commitSha, names))
    }

    suspend fun updates(teamId: String, packId: String, personal: Boolean): List<PackUpdate> =
        SkillPacksContract.parseUpdates(json("POST", "${base(teamId)}/${segment(packId)}/updates", personal))

    suspend fun update(teamId: String, packId: String, personal: Boolean, updates: List<PackUpdate>) {
        val body = SkillPacksContract.updateBody(updates) ?: return
        json("POST", "${base(teamId)}/${segment(packId)}/update", personal, body)
    }

    suspend fun remove(teamId: String, packId: String, personal: Boolean) {
        json("POST", "${base(teamId)}/${segment(packId)}/remove", personal, JsonValue.obj())
    }

    private fun segment(value: String): String {
        require(value.isNotEmpty() && '/' !in value)
        return value
    }

    private companion object {
        val UNAVAILABLE = setOf("mexerica_skill_packs_disabled", "route_not_found", "not_found")
    }
}
