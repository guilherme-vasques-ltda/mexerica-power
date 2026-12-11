package ai.nuphos.android.mexerica.home

import ai.nuphos.android.model.AgentConversation

/** Why a Session name is refused, checked before saving as the server checks it. */
enum class SectionNameProblem { Empty, Taken, TooLong, TooMany }

/** One change to the Sessions. Re-applied as is over the latest copy when another device saved first. */
sealed interface SectionOp {
    fun apply(sections: List<BotSection>): List<BotSection>

    data class Create(val id: String, val name: String, val sessionIds: List<String> = emptyList()) : SectionOp {
        override fun apply(sections: List<BotSection>) =
            if (sections.any { it.id == id }) sections
            else sections.map { it.copy(sessionIds = it.sessionIds - sessionIds.toSet()) } + BotSection(id, name.trim(), false, sessionIds)
    }

    data class Rename(val id: String, val name: String) : SectionOp {
        override fun apply(sections: List<BotSection>) = sections.map { if (it.id == id) it.copy(name = name.trim()) else it }
    }

    /** The Session goes; its Bots fall back to "No session". No Bot is deleted. */
    data class Delete(val id: String) : SectionOp {
        override fun apply(sections: List<BotSection>) = sections.filterNot { it.id == id }
    }

    data class Collapse(val id: String, val collapsed: Boolean) : SectionOp {
        override fun apply(sections: List<BotSection>) = sections.map { if (it.id == id) it.copy(collapsed = collapsed) else it }
    }

    /**
     * Moves a Bots row into [to] (null = "No session"), at [index] or at the end. [aliases] are the other ids the
     * same row has been stored under (a Bot's id before its chat existed), so a row is never in two Sessions.
     */
    data class Move(val sessionId: String, val to: String?, val aliases: Set<String> = emptySet(), val index: Int? = null) : SectionOp {
        override fun apply(sections: List<BotSection>): List<BotSection> {
            val drop = aliases + sessionId
            return sections.map { section ->
                val rest = section.sessionIds.filterNot { it in drop }
                if (section.id != to) section.copy(sessionIds = rest)
                else section.copy(sessionIds = rest.toMutableList().apply { add((index ?: size).coerceIn(0, size), sessionId) })
            }
        }
    }

    /** Puts a deleted Session back where it was, for Undo. */
    data class Restore(val section: BotSection, val index: Int) : SectionOp {
        override fun apply(sections: List<BotSection>): List<BotSection> {
            if (sections.any { it.id == section.id }) return sections
            val taken = sections.flatMap { it.sessionIds }.toSet()
            return sections.toMutableList().apply {
                add(index.coerceIn(0, size), section.copy(sessionIds = section.sessionIds.filterNot { it in taken }))
            }
        }
    }
}

/** A group on the Bots page: a Session, or "No session" when [section] is null. */
data class BotGroup(val section: BotSection?, val rows: List<AgentConversation>)

object BotSections {
    /** Checked before saving: empty, the same name in any case, over 40 characters, or a 51st Session. */
    fun validateName(raw: String, sections: List<BotSection>, editingId: String? = null): SectionNameProblem? {
        val name = raw.trim()
        return when {
            name.isEmpty() -> SectionNameProblem.Empty
            name.length > MexericaHomeContract.MAX_NAME -> SectionNameProblem.TooLong
            sections.any { it.id != editingId && it.name.trim().equals(name, ignoreCase = true) } -> SectionNameProblem.Taken
            editingId == null && sections.size >= MexericaHomeContract.MAX_SECTIONS -> SectionNameProblem.TooMany
            else -> null
        }
    }

    /** The ids a row can be stored under: its own, and its Bot's when the row is that Bot's 1:1 chat. */
    fun ids(row: AgentConversation): Set<String> = setOfNotNull(row.sessionId, row.botId)

    /**
     * The Bots rows grouped by Session, in each Session's own order, then "No session" in the list's order.
     * An id that no longer names a row (a deleted or archived Bot) is ignored on screen.
     */
    fun group(rows: List<AgentConversation>, sections: List<BotSection>): List<BotGroup> {
        val claimed = mutableSetOf<String>()
        val byId = HashMap<String, AgentConversation>()
        rows.forEach { row -> ids(row).forEach { byId.putIfAbsent(it, row) } }
        val groups = sections.map { section ->
            val members = section.sessionIds.mapNotNull { id -> byId[id]?.takeIf { claimed.add(it.sessionId) } }
            BotGroup(section, members)
        }
        return groups + BotGroup(null, rows.filterNot { it.sessionId in claimed })
    }

    /** The Session a row sits in now, and its place there, for Undo. */
    fun locate(row: AgentConversation, sections: List<BotSection>): Pair<String?, Int?> {
        val ids = ids(row)
        sections.forEach { section ->
            val index = section.sessionIds.indexOfFirst { it in ids }
            if (index >= 0) return section.id to index
        }
        return null to null
    }

    fun newId(): String = "s" + java.util.UUID.randomUUID().toString().replace("-", "").take(20)
}
