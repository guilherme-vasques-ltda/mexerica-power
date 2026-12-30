// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.session

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import ai.nuphos.android.model.AgentConversation
import ai.nuphos.android.model.TeammateBot
import ai.nuphos.android.model.TeamMember
import java.text.BreakIterator
import kotlinx.coroutines.CancellationException

/**
 * The New Group Chat sheet (#5825), as on iOS and Desktop: an optional name, and the viewer's Bots
 * and teammates to bring in. Nothing exists until [create]; a failed one keeps the name and picks.
 */
class NewGroupChat(private val transport: Transport, private val viewerId: String?, private val bots: List<AgentConversation>) {
    interface Transport {
        suspend fun members(): List<TeamMember>
        /** The new chat's id, or null if the workspace moved on. Throws when no chat was made. */
        suspend fun create(title: String, people: List<String>, bots: List<String>, confirmed: Set<String>): String?
        suspend fun present(chat: String): Set<String>
        suspend fun add(chat: String, people: List<String>, bots: List<String>, confirmed: Set<String>)
    }

    var name by mutableStateOf(""); private set
    var picked by mutableStateOf<Set<String>>(emptySet()); private set
    var members by mutableStateOf<List<TeamMember>?>(null); private set
    var creating by mutableStateOf(false); private set
    /** Why the last Create made nothing. */
    var failure by mutableStateOf<String?>(null); private set

    var loadFailed by mutableStateOf(false); private set
    var created by mutableStateOf<String?>(null); private set
    var missing by mutableStateOf<Set<String>?>(null); private set
    var guests by mutableStateOf<List<TeammateBot>>(emptyList()); private set
    private val confirmed get() = guests.map { it.sessionId }.toSet().intersect(picked)
    suspend fun loadGuests(directory: suspend () -> List<ai.nuphos.android.model.TeamDirectoryMember>) {
        guests = TeammateBot.read(viewerId, directory).orEmpty()
    }
    fun guests(query: String) = guests.filter { matches(query, it.name, it.ownerEmail) }
    val incompatible get() = bots.count { it.sessionId in picked } + confirmed.size > 1 &&
        (bots.any { it.sessionId in picked && it.reservedFromBots } || guests.any { it.sessionId in picked && it.reserved })
    val missingNames get() = missing.orEmpty().mapNotNull { id ->
        bots.find { it.sessionId == id }?.displayTitle ?: guests.find { it.sessionId == id }?.name ?: others.find { it.id == id }?.displayName
    }

    fun rename(value: String) { name = cut(value) }
    fun toggle(id: String) { picked = if (id in picked) picked - id else picked + id }
    fun dismissFailure() { failure = null }

    /** Teammates who could join: everyone still in the team but the viewer. */
    val others: List<TeamMember> get() = members.orEmpty().filter { !it.isRemoved && it.id != viewerId }
    /** No Bot to add and nobody else in the team: the chat starts with just the viewer. */
    val alone get() = members != null && bots.isEmpty() && guests.isEmpty() && others.isEmpty()
    fun bots(query: String) = bots.filter { matches(query, it.displayTitle) }
    fun people(query: String) = others.filter { matches(query, it.displayName, it.email) }

    /** Who could be added is read once; a failed read leaves the Bots, so the chat can still be made. */
    suspend fun load() {
        if (members != null) return
        loadFailed = false
        try { members = transport.members() }
        catch (e: CancellationException) { throw e }
        catch (_: Exception) { loadFailed = true }
    }

    /** The new chat's id, or null when it wasn't made. */
    suspend fun create(): String? {
        if (creating || incompatible) return null
        creating = true; failure = null
        val botIds = bots.map { it.sessionId }.toSet() + confirmed
        return try {
            val previous = created
            val chat = previous ?: transport.create(name.trim(), (picked - botIds).sorted(),
                picked.filter { it in botIds }.sorted(), confirmed)?.also { created = it } ?: return null
            if (picked.isEmpty()) return chat
            // Recheck before retrying. Another person might have added them already.
            if (previous != null) {
                val absent = picked - transport.present(chat)
                if (absent.isEmpty()) return chat
                transport.add(chat, (absent - botIds).sorted(), absent.filter { it in botIds }.sorted(), confirmed.intersect(absent))
            }
            val absent = picked - transport.present(chat)
            missing = absent
            chat.takeIf { absent.isEmpty() }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (created == null) failure = e.message.orEmpty() else missing = null
            null
        } finally { creating = false }
    }

    companion object {
        const val NAME_LIMIT = 200

        /** At most [NAME_LIMIT] UTF-16 units, cut between whole characters, as iOS and Desktop cut it. */
        fun cut(value: String): String {
            if (value.length <= NAME_LIMIT) return value
            val characters = BreakIterator.getCharacterInstance().apply { setText(value) }
            return value.substring(0, characters.preceding(NAME_LIMIT + 1).coerceAtLeast(0))
        }

        private fun matches(query: String, vararg fields: String): Boolean {
            val q = query.trim()
            return q.isEmpty() || fields.any { it.contains(q, ignoreCase = true) }
        }
    }
}
