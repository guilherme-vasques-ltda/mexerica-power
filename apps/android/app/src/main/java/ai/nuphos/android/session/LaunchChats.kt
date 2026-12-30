// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.session

import android.content.Context
import ai.nuphos.android.data.Http
import ai.nuphos.android.model.AgentConversationDetail
import ai.nuphos.android.model.ChannelAgent
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.serializer
import java.io.File

/**
 * The last read of each chat opened lately, so a launch opens a chat on what it showed last time
 * and reads it again behind it (#5221, as iOS `LaunchCache.storeChat`). Only a convenience: a
 * missing or unreadable file means a normal open, and signing out forgets that login's chats.
 * Files sit in the app's cache directory, which is never backed up and which the system may clear.
 * A file is named by a token fingerprint, never the token, so another account never opens on it.
 */
class LaunchChats(private val dir: File, private val clock: () -> Long = System::currentTimeMillis) {
    fun detail(token: String, sessionId: String): AgentConversationDetail? =
        read(token, sessionId)?.let { runCatching { Http.json.decodeFromString(AgentConversationDetail.serializer(), it) }.getOrNull() }

    fun agents(token: String, channelId: String): List<ChannelAgent>? =
        read(token, agentsName(channelId))?.let { runCatching { Http.json.decodeFromString(AGENTS, it) }.getOrNull() }

    fun keep(token: String, sessionId: String, detail: AgentConversationDetail) =
        write(token, sessionId, Http.json.encodeToString(AgentConversationDetail.serializer(), detail))

    fun keep(token: String, channelId: String, agents: List<ChannelAgent>) =
        write(token, agentsName(channelId), Http.json.encodeToString(AGENTS, agents))

    /** One login's chats, for a session that holds no token of its own. */
    inner class Login(private val token: String) {
        fun detail(sessionId: String) = this@LaunchChats.detail(token, sessionId)
        fun agents(channelId: String) = this@LaunchChats.agents(token, channelId)
        fun forgetChat(sessionId: String) = this@LaunchChats.forgetChat(token, sessionId)
        fun keep(sessionId: String, detail: AgentConversationDetail) = this@LaunchChats.keep(token, sessionId, detail)
        fun keep(channelId: String, agents: List<ChannelAgent>) = this@LaunchChats.keep(token, channelId, agents)
    }

    /** Every chat this login kept, as it signs out: an answer still on its way is not kept either. */
    fun forget(token: String) = synchronized(ended) {
        ended += File(dir, prefix(token)).path
        erase(token)
    }

    private fun erase(token: String) {
        val prefix = prefix(token)
        dir.listFiles()?.filter { it.name.startsWith(prefix) }?.forEach { it.delete() }
    }

    /** The server no longer gives this chat to the login. */
    fun forgetChat(token: String, sessionId: String) =
        listOf(sessionId, agentsName(sessionId), "$sessionId.model").forEach { remove(token, it) }

    /**
     * The login's teams as the server lists them. Leaving one drops the chats kept while in it, and so
     * does not knowing which teams the kept chats came from.
     */
    fun keepTeams(token: String, ids: List<String>) {
        val known = read(token, TEAMS)?.let { runCatching { Http.json.decodeFromString(IDS, it) }.getOrNull() }
        if (known == null || !ids.containsAll(known)) erase(token)
        write(token, TEAMS, Http.json.encodeToString(IDS, ids))
    }

    /** Drops what expired and what belongs to no login still saved on this device. */
    fun retain(tokens: Collection<String>) {
        val prefixes = tokens.map(::prefix)
        dir.listFiles { file -> file.name.endsWith(SUFFIX) }
            ?.filter { file -> prefixes.none { file.name.startsWith(it) } || !fresh(file) }?.forEach { it.delete() }
    }

    /** A date ahead of the clock counts as expired: it says nothing about when the server answered. */
    private fun fresh(file: File) = clock() - file.lastModified() in -60_000L until LIFETIME_MS

    fun read(token: String, name: String): String? = runCatching {
        val file = file(token, name).takeIf { it.isFile } ?: return null
        if (fresh(file)) file.readText() else { file.delete(); null }
    }.getOrNull()

    fun remove(token: String, name: String) { runCatching { file(token, name).delete() } }

    /** Run before any launch-cache write, never while a rename may still be in progress. */
    fun dropPartialWrites() {
        dir.listFiles { file -> file.isFile && file.name.endsWith(".partial") }?.forEach { it.delete() }
    }

    fun write(token: String, name: String, value: String) {
        runCatching {
            dir.mkdirs()
            val target = file(token, name)
            // Whole or not at all: a read never finds half a file.
            val partial = File.createTempFile(target.name, ".partial", dir)
            partial.writeText(value)
            synchronized(ended) {
                if (File(dir, prefix(token)).path in ended || !partial.renameTo(target)) { partial.delete(); return }
            }
            target.setLastModified(clock())
            // Only the chats opened last keep their read, whichever login opened them.
            dir.listFiles { file -> file.name.endsWith(SUFFIX) && !file.name.endsWith("-$TEAMS$SUFFIX") }?.sortedByDescending { it.lastModified() }
                ?.drop(CHAT_LIMIT)?.forEach { it.delete() }
        }
    }

    private fun file(token: String, name: String) = File(dir, prefix(token) + name.replace(UNSAFE, "_") + SUFFIX)

    companion object {
        /** As on iOS: the 40 chats opened last. */
        const val CHAT_LIMIT = 40
        const val DIRECTORY = "launch-chats"
        /** How long a list or a chat is kept after the server last gave it, as on iOS. */
        const val LIFETIME_MS = 14 * 24 * 60 * 60 * 1000L
        private const val SUFFIX = ".json"
        private const val TEAMS = "teams"
        private val IDS = ListSerializer(String.serializer())
        /** Logins signed out since the app opened, by folder and prefix. */
        private val ended = mutableSetOf<String>()
        private val UNSAFE = Regex("[^A-Za-z0-9._-]")
        private val AGENTS = ListSerializer(ChannelAgent.serializer())

        private fun prefix(token: String) = LaunchConsent.fingerprint(token).take(16) + "-"
        private fun agentsName(channelId: String) = "$channelId.agents"

        fun directory(context: Context) = File(context.cacheDir, DIRECTORY)
        fun cache(context: Context) = LaunchChats(directory(context))
    }
}
