package ai.nuphos.android.mexerica.instructionversions

import ai.nuphos.android.R
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.ConversationActions
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.NuphosApi
import ai.nuphos.android.mexerica.approvaldefault.ApprovalDefault
import androidx.annotation.StringRes
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException
import java.time.Instant

/** How a version came to be, as the server tells it (MEP-1792). */
enum class InstructionSource(val wire: String, @StringRes val label: Int) {
    Person("person", R.string.mexerica_instruction_versions_person),
    Card("card", R.string.mexerica_instruction_versions_card),
    Bot("bot", R.string.mexerica_instruction_versions_bot),
    Import("import", R.string.mexerica_instruction_versions_import),
    Restore("restore", R.string.mexerica_instruction_versions_restored),
    Earlier("earlier", R.string.mexerica_instruction_versions_earlier),
}

/** [source] is null when a newer server names a way this app does not know; [createdAt], for the text from before the history. */
data class InstructionVersion(val revision: Int, val source: InstructionSource?, val createdAt: Instant?)

data class RestoredInstructions(val instructions: String, val revision: Int)

object InstructionVersionsContract {
    /** Only `instructionVersions: 1` counts: an older server keeps the editor as it was. */
    fun offered(body: String): Boolean = announces(body, "instructionVersions")

    /** A server that keeps the versions but erases none shows them without the way to delete. */
    fun deletes(body: String): Boolean = announces(body, "instructionVersionDelete")

    private fun announces(body: String, feature: String) = JsonValue.parse(body)?.get(feature)?.numberValue == 1.0

    /** Newest first; an answer this app cannot read is an error, never an empty list. */
    fun list(body: String): List<InstructionVersion> {
        val items = JsonValue.parse(body)?.get("items") as? JsonValue.Arr ?: throw NuphosApi.Failure.InvalidResponse
        return items.value.mapNotNull(::version).sortedByDescending { it.revision }
    }

    fun text(body: String): String =
        JsonValue.parse(body)?.get("item")?.get("instructions")?.stringValue ?: throw NuphosApi.Failure.InvalidResponse

    fun restored(body: String): RestoredInstructions {
        val json = JsonValue.parse(body)
        return RestoredInstructions(
            json?.get("instructions")?.stringValue ?: throw NuphosApi.Failure.InvalidResponse,
            revision(json) ?: throw NuphosApi.Failure.InvalidResponse,
        )
    }

    private fun revision(json: JsonValue?) =
        json?.get("revision")?.numberValue?.takeIf { it >= 1 && it <= Int.MAX_VALUE && it % 1.0 == 0.0 }?.toInt()

    private fun version(json: JsonValue): InstructionVersion? = InstructionVersion(
        revision(json) ?: return null,
        InstructionSource.entries.firstOrNull { it.wire == json["source"]?.stringValue },
        json["createdAt"]?.stringValue?.let { runCatching { Instant.parse(it) }.getOrNull() },
    )
}

class InstructionVersionsApi(
    private val team: String,
    botId: String,
    private val http: suspend (method: String, path: String, query: List<Pair<String, String>>, body: JsonValue?) -> String,
) {
    constructor(token: String, team: String, botId: String) :
        this(team, botId, { method, path, query, body -> AgentChatApi.send(method, path, token, query, body) })

    private val root = "agent/conversations/${ConversationActions.segment(botId)}/instructions/versions"

    private suspend fun ask(method: String, path: String, body: JsonValue? = null) = http(method, path, listOf("teamId" to team), body)

    suspend fun capabilities(): String = http("GET", ApprovalDefault.CAPABILITIES_PATH, emptyList(), null)

    suspend fun list(): List<InstructionVersion> = InstructionVersionsContract.list(ask("GET", root))

    suspend fun text(revision: Int): String = InstructionVersionsContract.text(ask("GET", "$root/$revision"))

    suspend fun delete(revision: Int) { ask("DELETE", "$root/$revision") }

    /** The server refuses when there is a version newer than [newest], the one on screen. */
    suspend fun restore(revision: Int, newest: Int): RestoredInstructions = InstructionVersionsContract.restored(
        ask("POST", "$root/$revision/restore", JsonValue.obj("expectedRevision" to JsonValue.Number(newest.toDouble()))),
    )
}

/** A Bot's versions on screen: the list, then the one picked with its text. */
internal class InstructionVersionsModel(private val api: InstructionVersionsApi) {
    /** [same]: the text already is the newest one the server keeps, whatever the editor had when it opened. */
    data class Opened(val version: InstructionVersion, val instructions: String, val same: Boolean)

    var offered by mutableStateOf(false)
        private set
    var deletes by mutableStateOf(false)
        private set
    var versions by mutableStateOf<List<InstructionVersion>?>(null)
        private set
    var opened by mutableStateOf<Opened?>(null)
        private set
    var busy by mutableStateOf(false)
        private set
    /** What went wrong with the last thing asked. */
    var problem by mutableStateOf<Int?>(null)
        private set
    private var newest: String? = null

    suspend fun askOffer() {
        val body = try {
            api.capabilities()
        } catch (e: CancellationException) { throw e } catch (_: Exception) { "" }
        offered = InstructionVersionsContract.offered(body)
        deletes = InstructionVersionsContract.deletes(body)
    }

    suspend fun load() {
        versions = null
        opened = null
        newest = null
        doing(R.string.mexerica_instruction_versions_load_failed) { versions = api.list() }
    }

    suspend fun open(version: InstructionVersion) = doing(R.string.mexerica_instruction_versions_load_failed) {
        val now = newest ?: api.text(versions!!.first().revision).also { newest = it }
        val text = api.text(version.revision)
        opened = Opened(version, text, text == now)
    }

    fun back() {
        opened = null
        problem = null
    }

    /** The text now in use, or null when it was not restored and [problem] says why. */
    suspend fun restore(): String? {
        val picked = opened ?: return null
        val newest = versions?.firstOrNull() ?: return null
        var saved: String? = null
        var behind = false
        doing(R.string.mexerica_instruction_versions_restore_failed) {
            try {
                saved = api.restore(picked.version.revision, newest.revision).instructions
            } catch (e: AgentChatApi.Conflict.Other) {
                if (e.code != "conflict") throw e
                behind = true
            }
        }
        if (behind) {
            load()
            if (problem == null) problem = R.string.mexerica_instruction_versions_changed
        }
        return saved
    }

    /** Erases the version on screen and reads the list again; when it could not, it stays and [problem] says why. */
    suspend fun delete() {
        val picked = opened ?: return
        var gone = false
        doing(R.string.mexerica_instruction_versions_delete_failed) {
            api.delete(picked.version.revision)
            gone = true
        }
        if (gone) load()
    }

    private suspend fun doing(failure: Int, work: suspend () -> Unit) {
        if (busy) return
        busy = true
        problem = null
        try {
            work()
        } catch (e: CancellationException) { throw e } catch (_: Exception) {
            problem = failure
        } finally {
            busy = false
        }
    }
}
