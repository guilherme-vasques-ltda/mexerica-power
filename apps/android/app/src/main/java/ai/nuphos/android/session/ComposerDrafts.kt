package ai.nuphos.android.session

import ai.nuphos.android.mexerica.compose.KeptDrafts
import androidx.compose.runtime.mutableStateMapOf

/**
 * Text drafts scoped to an authenticated account, workspace and composer destination. Like iOS
 * (ComposerDrafts.swift) they are kept on this device through a process death ([KeptDrafts]) and
 * dropped on send, on erasing the text and on sign-out. Without [kept] they live in memory only.
 */
class ComposerDrafts(private val kept: KeptDrafts? = null) {
    companion object {
        /** The preferences file earlier versions saved drafts in. Startup deletes it; backup rules still exclude it. */
        const val LEGACY_PREFERENCES = "nuphos.composer-drafts"
    }
    sealed interface Destination {
        data object NewChat : Destination
        data class Chat(val sessionId: String) : Destination
    }
    data class Key(val accountId: String, val teamId: String, val destination: Destination)
    private data class Draft(val text: String, val attached: Boolean = false, val lost: Boolean = false)
    private val drafts = mutableStateMapOf<Key, Draft>()
    private var accountId: String? = null
    private var generation = 0L

    @Synchronized fun onIdentity(id: String?) {
        if (accountId == id) return
        // At launch nobody is bound yet, and what [id] left before the process ended stays.
        if (accountId != null) kept?.erase()
        generation++
        drafts.clear()
        accountId = id
        if (id == null) return
        kept?.load(id)?.forEach {
            val destination = it.session?.let(Destination::Chat) ?: Destination.NewChat
            drafts[Key(id, it.team, destination)] = Draft(it.text, lost = it.lost || it.attached)
        }
    }
    /** A share took over these addresses; drop any text typed there before. */
    @Synchronized fun eraseMemory(keys: Set<Key>) {
        if (drafts.keys.removeAll(keys)) persist()
    }

    /** Drops every kept text, in memory and on the device; open composers can keep writing. */
    @Synchronized fun forgetAll() {
        drafts.clear()
        kept?.erase()
    }

    @Synchronized fun clear() {
        generation++
        forgetAll()
    }

    private fun change(key: Key, draft: Draft?) {
        if (drafts[key] == draft) return
        if (draft == null) drafts.remove(key) else drafts[key] = draft
        persist()
    }

    private fun persist() {
        val owner = accountId ?: return
        kept?.save(owner, drafts.entries.filter { it.key.accountId == owner }.map { (key, draft) ->
            KeptDrafts.Entry(key.teamId, (key.destination as? Destination.Chat)?.sessionId, draft.text, draft.attached, draft.lost)
        })
    }

    @Synchronized fun bind(accountId: String, teamId: String?, destination: Destination, allowed: () -> Boolean = { true }): Lease? {
        if (teamId.isNullOrBlank() || accountId.isBlank()) return null
        if (this.accountId == null && generation == 0L) onIdentity(accountId)
        if (this.accountId != accountId) return null
        return Lease(Key(accountId, teamId, destination), generation, allowed)
    }

    inner class Lease internal constructor(val key: Key, private val epoch: Long, private val allowed: () -> Boolean) {
        val text: String get() = synchronized(this@ComposerDrafts) { if (valid()) drafts[key]?.text.orEmpty() else "" }
        /** The text came back after the app closed, and the files that were beside it did not. */
        val lostAttachments: Boolean get() = synchronized(this@ComposerDrafts) { valid() && drafts[key]?.lost == true }
        private fun valid() = epoch == generation && key.accountId == accountId && allowed()
        fun write(text: String): Boolean = synchronized(this@ComposerDrafts) {
            if (!valid()) return@synchronized false
            change(key, if (text.isEmpty()) null else drafts[key]?.copy(text = text) ?: Draft(text))
            true
        }
        /** Whether the composer holds files beside its text, which only this process keeps. */
        fun attached(attached: Boolean) = synchronized(this@ComposerDrafts) {
            val draft = drafts[key]
            if (valid() && draft != null) change(key, draft.copy(attached = attached, lost = draft.lost && !attached))
        }
        fun submitted(accepted: Boolean, submittedText: String): Boolean = synchronized(this@ComposerDrafts) {
            if (!accepted || !valid()) return@synchronized false
            if (text == submittedText) change(key, null)
            true
        }
    }
}
