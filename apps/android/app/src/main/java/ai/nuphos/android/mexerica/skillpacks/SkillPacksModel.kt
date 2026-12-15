package ai.nuphos.android.mexerica.skillpacks

import ai.nuphos.android.R
import ai.nuphos.android.data.AgentChatApi
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException

/**
 * What the skill pack section keeps (MEP-172), the Android side of Desktop's `SkillPacks.tsx`. Nothing shows until the
 * server announces `skillPacks`; an older server, or a refused capabilities read, leaves the screen as it was.
 */
internal class SkillPacksModel(private val api: SkillPacksApi, private val teamId: String) {
    sealed interface Step {
        data object List : Step
        data class Install(val pack: SkillPack, val preview: PackPreview) : Step
        data class Updates(val pack: SkillPack, val updates: PackUpdates) : Step
    }

    /** A finished action, with the count the person sees. */
    data class Done(val message: Int, val count: Int)

    var offered by mutableStateOf(false)
        private set
    var personal by mutableStateOf(false)
        private set
    var packs by mutableStateOf<kotlin.collections.List<SkillPack>?>(null)
        private set
    var loadFailed by mutableStateOf(false)
        private set
    var step by mutableStateOf<Step>(Step.List)
        private set
    var selected by mutableStateOf<Set<String>>(emptySet())
        private set
    var busy by mutableStateOf(false)
        private set
    /** The failed action's title and why, as string resources. */
    var problem by mutableStateOf<Pair<Int, Int?>?>(null)
        private set
    var done by mutableStateOf<Done?>(null)
        private set

    val waiting: Int get() = packs.orEmpty().sumOf { it.pending }

    private var reads = 0

    suspend fun load() {
        val mine = ++reads
        loadFailed = false
        val announced = try { api.capabilities(teamId) } catch (e: CancellationException) { throw e } catch (_: Exception) { false }
        if (mine != reads) return
        offered = announced
        if (!announced) { packs = null; return }
        try {
            val read = api.packs(teamId, personal)
            if (mine == reads) packs = read
        } catch (e: CancellationException) { throw e } catch (_: Exception) {
            if (mine == reads) { packs = null; loadFailed = true }
        }
    }

    suspend fun showPersonal(value: Boolean) {
        if (busy || value == personal) return
        personal = value
        step = Step.List
        packs = null
        load()
    }

    fun toggle(name: String) {
        val available = when (val current = step) {
            Step.List -> false
            is Step.Install -> current.preview.skills.any { it.name == name && it.problem == null }
            is Step.Updates -> current.updates.updates.any { it.name == name && it.updatable }
        }
        if (!available) return
        selected = if (name in selected) selected - name
        else if (selected.size < SkillPacksContract.MAX_NAMES) selected + name else selected
    }

    fun back() { if (!busy) { step = Step.List; selected = emptySet() } }

    fun dismissProblem() { problem = null }
    fun dismissDone() { done = null }

    suspend fun choose(pack: SkillPack) = run(R.string.mexerica_skill_packs_read_failed) {
        val preview = api.preview(teamId, pack.id, personal)
        selected = SkillPacksContract.defaultSelection(preview).toSet()
        step = Step.Install(pack, preview)
    }

    suspend fun checkUpdates(pack: SkillPack) = run(R.string.mexerica_skill_packs_updates_failed) {
        val updates = api.updates(teamId, pack.id, personal)
        selected = updates.updates.filter { it.updatable }.map { it.name }.take(SkillPacksContract.MAX_NAMES).toSet()
        step = Step.Updates(pack, updates)
    }

    /** Installs the chosen skills, or applies the chosen updates, on the step on screen. */
    suspend fun confirm() {
        when (val current = step) {
            Step.List -> Unit
            is Step.Install -> run(R.string.mexerica_skill_packs_install_failed) {
                val names = current.preview.skills.filter { it.problem == null && it.name in selected }.map { it.name }
                finish(Done(R.string.mexerica_skill_packs_installed_count, api.install(teamId, current.pack.id, personal, current.preview, names)))
            }
            is Step.Updates -> run(R.string.mexerica_skill_packs_update_failed) {
                val names = current.updates.updates.filter { it.updatable && it.name in selected }.map { it.name }
                if (names.isEmpty()) return@run
                finish(Done(R.string.mexerica_skill_packs_updated_count, api.update(teamId, current.pack.id, personal, current.updates, names)))
            }
        }
    }

    suspend fun remove(pack: SkillPack) = run(R.string.mexerica_skill_packs_remove_failed) {
        finish(Done(R.string.mexerica_skill_packs_removed_count, api.remove(teamId, pack.id, personal)))
    }

    private suspend fun finish(result: Done) {
        step = Step.List
        selected = emptySet()
        done = result
        load()
    }

    private suspend fun run(title: Int, action: suspend () -> Unit) {
        if (busy) return
        busy = true
        problem = null
        try {
            action()
        } catch (e: CancellationException) { throw e } catch (e: Exception) {
            val code = (e as? AgentChatApi.Conflict.Other)?.code
            if (code == "skill_pack_review_required") { step = Step.List; selected = emptySet() }
            problem = title to reason(code, updating = title == R.string.mexerica_skill_packs_update_failed)
            if (e !is AgentChatApi.Conflict) uncertain = true
        } finally {
            busy = false
        }
        if (uncertain) { uncertain = false; load() }
    }

    /** A write that failed without an answer may still finish on the server: the list is read again. */
    private var uncertain = false

    companion object {
        /** Why an action failed, for the codes the pack routes answer; null shows only the title. */
        fun reason(code: String?, updating: Boolean = false): Int? = when (code) {
            "scan_blocked", "secret" -> if (updating) R.string.mexerica_skill_packs_scan_update
                else R.string.mexerica_skill_packs_scan_blocked
            "scan_review" -> if (updating) R.string.mexerica_skill_packs_scan_update
                else R.string.mexerica_skill_packs_scan_review
            "scan_incomplete" -> if (updating) R.string.mexerica_skill_packs_scan_incomplete_update
                else R.string.mexerica_skill_packs_scan_incomplete
            "exists" -> R.string.mexerica_skill_packs_already_installed
            "too_large", "too_many_files" -> R.string.mexerica_skill_packs_skill_too_large
            "invalid_name", "reserved_name" -> R.string.mexerica_skill_packs_invalid_name
            "unsafe_path", "malformed" -> R.string.mexerica_skill_packs_unsafe_path
            "skill_pack_review_required" -> R.string.mexerica_skill_packs_review_again
            "skill_pack_busy" -> R.string.mexerica_skill_packs_busy
            "skill_edited" -> R.string.mexerica_skill_packs_edited
            null -> null
            else -> R.string.mexerica_skill_packs_scan_generic
        }
    }
}
