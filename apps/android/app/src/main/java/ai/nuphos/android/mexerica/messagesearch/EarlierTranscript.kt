package ai.nuphos.android.mexerica.messagesearch

import ai.nuphos.android.model.ChatMessage
import ai.nuphos.android.model.ChatRow
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay

/** A message to open a conversation at: its position finds it when it is older than what the app reads at first. */
data class MessageTarget(val messageId: String, val index: Int, val words: String? = null) {
    companion object {
        /** What each conversation about to open should go to, by session. */
        val pending = mutableStateMapOf<String, MessageTarget>()

        /** The row that shows [target]: the piece of the message with the words, else its first row. */
        fun row(rows: List<ChatRow>, target: MessageTarget): Int {
            fun ChatRow.shows(): Boolean = when (this) {
                is ChatRow.User -> messageId == target.messageId
                is ChatRow.AssistantText -> messageId == target.messageId
                is ChatRow.Tool -> messageId == target.messageId
                is ChatRow.Event -> content.messageId == target.messageId
                is ChatRow.Work -> rows.any { it.shows() }
                is ChatRow.ToolRun -> rows.any { it.shows() }
                is ChatRow.Answered -> id.startsWith("answered.${target.messageId}")
                else -> false
            }
            fun ChatRow.says(words: String): Boolean = when (this) {
                is ChatRow.User -> text.contains(words, ignoreCase = true)
                is ChatRow.AssistantText -> text.contains(words, ignoreCase = true)
                is ChatRow.Work -> rows.any { it.shows() && it.says(words) }
                else -> false
            }
            val exact = target.words?.let { words -> rows.indexOfFirst { it.shows() && it.says(words) } } ?: -1
            return if (exact >= 0) exact else rows.indexOfFirst { it.shows() }
        }
    }
}

/** Messages read before the ones a session keeps, for display only: what the app writes back never includes them. */
data class EarlierMessages(val first: Int = 0, val messages: List<ChatMessage> = emptyList()) {
    /** Whether these run up to [base], the position of the session's first message, with no gap. */
    fun reaches(base: Int): Boolean = messages.isNotEmpty() && base > first && base <= first + messages.size

    fun shown(tail: List<ChatMessage>, base: Int): List<ChatMessage> {
        if (!reaches(base)) return tail
        val ids = tail.mapTo(HashSet()) { it.id }
        return messages.take(base - first).filterNot { it.id in ids } + tail
    }

    /** Keeps what the session shows now, so messages it lets go as new ones arrive stay in place. */
    fun following(tail: List<ChatMessage>, base: Int): EarlierMessages =
        if (reaches(base)) EarlierMessages(first, messages.take(base - first) + tail) else EarlierMessages()
}

enum class Reached { Found, Gone, Failed }

/** Reads back from a session's first message until a message is there. */
@Stable
class EarlierTranscript(private val page: suspend (before: Int, limit: Int) -> MessagePage) {
    var kept by mutableStateOf(EarlierMessages())
        private set

    fun follow(tail: List<ChatMessage>, base: Int) {
        if (kept.messages.isEmpty()) return
        val next = kept.following(tail, base)
        if (next != kept) kept = next
    }

    suspend fun reach(target: MessageTarget, tail: () -> List<ChatMessage>, base: () -> Int): Reached {
        var waits = 10
        while (true) {
            follow(tail(), base())
            if (kept.shown(tail(), base()).any { it.id == target.messageId }) return Reached.Found
            val first = if (kept.reaches(base())) kept.first else base()
            if (target.index >= first) {
                // The session may still be reading its newest messages.
                if (waits-- == 0) return Reached.Gone
                delay(500)
                continue
            }
            if (first <= 0) return Reached.Gone
            val read = try {
                page(first, (first - target.index + CONTEXT).coerceAtMost(PAGE))
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                return Reached.Failed
            }
            if (read.messages.isEmpty() || read.firstIndex >= first) return Reached.Gone
            follow(tail(), base())
            // The conversation moved on while this page was read: ask again from where it starts now.
            val start = if (kept.reaches(base())) kept.first else base()
            if (start != first) continue
            val after = if (kept.reaches(base())) kept.messages else tail()
            kept = EarlierMessages(read.firstIndex, read.messages + after)
        }
    }

    private companion object {
        const val PAGE = 500
        /** How many messages before the one asked for are read too. */
        const val CONTEXT = 20
    }
}
