// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.session

import android.content.Context
import androidx.core.content.edit
import ai.nuphos.android.model.AgentConversation
import ai.nuphos.android.model.Team
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/**
 * What the home lists last showed, for each login on this device, so a launch can paint them at
 * once and refresh behind them (#5221, as iOS `LaunchCache`). Only a convenience: a missing or
 * unreadable record means a normal launch, and signing out forgets that login's record.
 * A record is found by a token fingerprint, never the token, so another account never opens on it.
 */
class LaunchLists(private val store: Store, private val clock: () -> Long = System::currentTimeMillis) {
    interface Store {
        fun read(key: String): String?
        fun write(key: String, value: String?)
        fun keys(): Set<String>
    }

    /** The lists of one workspace: the Tasks page's first page, and the chats, Bots and pins once they loaded. */
    @Serializable
    data class Lists(
        val team: Team,
        val conversations: List<AgentConversation>? = null,
        val channels: List<AgentConversation>? = null,
        val bots: List<AgentConversation>? = null,
        /** The pinned Bots and chats by session id, in shelf order. */
        val pins: List<String>? = null,
        val savedAt: Long = 0,
    ) {
        /** The rows each list keeps, as many as one listing reads. */
        fun bounded() = copy(
            conversations = conversations?.take(TASK_ROWS),
            channels = channels?.take(CHAT_ROWS),
            bots = bots?.take(CHAT_ROWS),
        )
    }

    fun read(token: String): Lists? {
        val kept = decode(store.read(key(token))) ?: return null
        if (fresh(kept)) return kept
        forget(token)
        return null
    }

    /** A date ahead of the clock counts as expired: it says nothing about when the server answered. */
    private fun fresh(kept: Lists) = clock() - kept.savedAt in -60_000L until LaunchChats.LIFETIME_MS

    /** Drops what expired and what belongs to no login still saved on this device. */
    fun retain(tokens: Collection<String>) {
        val kept = tokens.map(::key)
        store.keys().filter { it.startsWith(KEY_PREFIX) }
            .filter { it !in kept || decode(store.read(it))?.let(::fresh) != true }.forEach { store.write(it, null) }
    }

    fun remember(token: String, lists: Lists) {
        store.write(key(token), json.encodeToString(Lists.serializer(), lists.bounded().copy(savedAt = clock())))
        // Only the logins used last keep their lists; anything else in the store is left alone.
        val keys = store.keys().filter { it.startsWith(KEY_PREFIX) }
        if (keys.size <= ACCOUNTS) return
        keys.sortedByDescending { decode(store.read(it))?.savedAt ?: 0 }.drop(ACCOUNTS).forEach { store.write(it, null) }
    }

    fun forget(token: String) = store.write(key(token), null)

    private fun decode(raw: String?): Lists? = raw?.let { runCatching { json.decodeFromString(Lists.serializer(), it) }.getOrNull() }

    companion object {
        /** The Tasks page reads 30 rows at a time; the chats and Bots listings read 100 each. */
        const val TASK_ROWS = 30
        const val CHAT_ROWS = 100
        const val ACCOUNTS = 5
        /** Every record's key starts with this, so the records are told apart from other values in the store. */
        const val KEY_PREFIX = "lists."
        private val json = Json { ignoreUnknownKeys = true }

        private fun key(token: String) = KEY_PREFIX + LaunchConsent.fingerprint(token)

        fun preferences(context: Context): LaunchLists {
            val prefs = context.getSharedPreferences("nuphos.launch-lists", Context.MODE_PRIVATE)
            return LaunchLists(object : Store {
                override fun read(key: String) = prefs.getString(key, null)
                override fun write(key: String, value: String?) = prefs.edit { if (value == null) remove(key) else putString(key, value) }
                override fun keys(): Set<String> = prefs.all.keys
            })
        }
    }
}
