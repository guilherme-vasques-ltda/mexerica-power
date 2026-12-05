package ai.nuphos.android.mexerica

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.withContext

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
    /** The team MCP server the card enables, once a Bot's permissions named it. */
    var mcp by mutableStateOf<McpChosen?>(null)
    var mcpBlocked by mutableStateOf(false)
    /** The consent to every action of a server whose actions are not classified. */
    var allActions by mutableStateOf(false)
    internal var flow: String? = null
    internal var flowStartedAt = 0L
    internal var touchedAt = 0L

    enum class Busy { Connect, Finish, Mcp }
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
    /** A card nobody has looked at for this long is dropped, unless its sign-in is still pending. */
    private const val IDLE_MS = 30 * 60 * 1000L
    /** The error an expired sign-in's return brings, so the card stops waiting and can be retried. */
    const val EXPIRED = "expired"
    private val cards = mutableMapOf<String, ChatConnectProgress>()
    private var account: String? = null

    /**
     * The signed-in account the cards belong to. Another account, or none, drops every card; answers
     * true when it did, for the caller to drop what it keeps for the cards too.
     */
    @Synchronized
    fun account(id: String?): Boolean {
        if (id == account) return false
        account = id
        cards.clear()
        return true
    }

    @Synchronized
    fun progress(key: String, now: Long = System.currentTimeMillis()): ChatConnectProgress {
        sweep(now)
        return cards.getOrPut(key) { ChatConnectProgress(key) }.also { it.touchedAt = now }
    }

    /**
     * A new sign-in for this card: any earlier one of the card no longer finishes it. The card is kept
     * again, so a card still shown after it was dropped for being idle gets its return.
     */
    @Synchronized
    fun begin(progress: ChatConnectProgress, state: String, now: Long = System.currentTimeMillis()) {
        progress.flow = state
        progress.flowStartedAt = now
        progress.touchedAt = now
        cards[progress.key] = progress
        progress.returned = null
    }

    /** The server answered the card: only what the closing line shows stays. */
    @Synchronized
    fun finish(progress: ChatConnectProgress, answered: ChatConnectAnswered) {
        progress.done = answered
        progress.connection = null
        progress.name = ""
        progress.chosen = null
        progress.otherAccount = null
        progress.returned = null
        progress.problem = null
        progress.mcp = null
        progress.allActions = false
        progress.flow = null
    }

    /**
     * Completes each return the card's sign-in brings, one at a time, for as long as the card is shown.
     * Taking the return does not restart this, and the completion is not cut short: the one-time code is
     * spent once the server sees it, so its connection reaches the card even if the card scrolls away.
     */
    suspend fun deliver(progress: ChatConnectProgress, complete: suspend (ChatConnectReturn) -> Unit) {
        snapshotFlow { progress.returned }.filterNotNull().collect { returned ->
            progress.returned = null
            progress.busy = ChatConnectProgress.Busy.Connect
            withContext(NonCancellable) {
                try { complete(returned) } finally { progress.busy = null }
            }
        }
    }

    @Synchronized
    fun forget(progress: ChatConnectProgress) {
        progress.flow = null
    }

    /**
     * True when [uri] was this card flow's return and was handed to it. An expired one is not, but tells
     * its card the sign-in expired, so the card stops waiting and Connect can be tried again.
     */
    @Synchronized
    fun route(uri: String, now: Long = System.currentTimeMillis()): Boolean {
        val query = ChatConnectContract.returnQuery(uri) ?: return false
        val state = query["state"]?.takeIf { it.isNotEmpty() } ?: return false
        val card = cards.values.firstOrNull { it.flow == state } ?: return false
        card.flow = null
        card.touchedAt = now
        if (now - card.flowStartedAt > PENDING_MS) {
            card.returned = ChatConnectReturn(state, null, EXPIRED)
            return false
        }
        card.returned = ChatConnectReturn(state, query["code"]?.takeIf { it.isNotEmpty() }, query["error"])
        return true
    }

    private fun sweep(now: Long) {
        cards.values.removeAll { now - it.touchedAt > IDLE_MS && (it.flow == null || now - it.flowStartedAt > PENDING_MS) }
    }

    @Synchronized
    internal fun clear() {
        cards.clear()
        account = null
    }
}
