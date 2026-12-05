package ai.nuphos.android.mexerica

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue

/** A sign-in's return: its state and either the one-time code or the error the server page gave. */
data class ChatConnectReturn(val state: String, val code: String?, val error: String?)

/** What a card is doing, kept apart from the screen so a Custom Tab or a scrolled list does not lose it. */
class ChatConnectProgress(val key: String) {
    var connection by mutableStateOf<CatalogConnection?>(null)
    var name by mutableStateOf("")
    var chosen by mutableStateOf<List<String>?>(null)
    var effects by mutableStateOf(ChatConnectContract.DEFAULT_EFFECTS)
    var busy by mutableStateOf<Busy?>(null)
    /** "Another account was connected": the flow's state and code, kept for "Add as new" only. */
    var otherAccount by mutableStateOf<ChatConnectReturn?>(null)
    var done by mutableStateOf<ChatConnectAnswered?>(null)
    var problem by mutableStateOf<ChatConnectProblem?>(null)
    /** The return this card's own sign-in brought, for the card to complete. */
    var returned by mutableStateOf<ChatConnectReturn?>(null)
    internal var flow: String? = null
    internal var flowStartedAt = 0L

    enum class Busy { Connect, Finish }
}

/** A failure the card tells: a title, then a string resource, a plural with its count, or the server's words. */
data class ChatConnectProblem(val title: Int, val body: Int? = null, val plural: Int? = null, val count: Int? = null, val text: String? = null)

/**
 * The cards' progress by question, and the routing of `<scheme>://composio-connection` returns: a return
 * goes only to the card whose sign-in started that state, and is used once. Any other return (an
 * unknown, expired or finished state, or another flow's) concludes nothing.
 */
object ChatConnectReturns {
    private const val PENDING_MS = 10 * 60 * 1000L
    private val cards = mutableMapOf<String, ChatConnectProgress>()

    @Synchronized
    fun progress(key: String): ChatConnectProgress = cards.getOrPut(key) { ChatConnectProgress(key) }

    /** A new sign-in for this card: any earlier one of the card no longer finishes it. */
    @Synchronized
    fun begin(progress: ChatConnectProgress, state: String, now: Long = System.currentTimeMillis()) {
        progress.flow = state
        progress.flowStartedAt = now
        progress.returned = null
    }

    @Synchronized
    fun forget(progress: ChatConnectProgress) {
        progress.flow = null
    }

    /** True when [uri] was this card flow's return and was handed to it. */
    @Synchronized
    fun route(uri: String, now: Long = System.currentTimeMillis()): Boolean {
        val query = ChatConnectContract.returnQuery(uri) ?: return false
        val state = query["state"]?.takeIf { it.isNotEmpty() } ?: return false
        val card = cards.values.firstOrNull { it.flow == state } ?: return false
        card.flow = null
        if (now - card.flowStartedAt > PENDING_MS) return false
        card.returned = ChatConnectReturn(state, query["code"]?.takeIf { it.isNotEmpty() }, query["error"])
        return true
    }

    @Synchronized
    internal fun clear() = cards.clear()
}
