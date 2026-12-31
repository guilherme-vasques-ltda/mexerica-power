package ai.nuphos.android.mexerica.offline

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.AttachmentTransfers
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.NuphosApi
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull
import java.io.IOException
import java.net.ConnectException
import java.net.NoRouteToHostException
import java.net.UnknownHostException

internal class OfflineAccount(val id: String, val token: String)

/** What the server said to a message: its HTTP status, and the error code when it refused. */
internal data class SendAnswer(val status: Int, val code: String? = null)

internal interface OfflinePorts {
    /** The account in use; null while signed out or without its AI consent. */
    fun account(): OfflineAccount?
    fun online(): Boolean
    /** Null when the server could not be asked. */
    suspend fun support(account: OfflineAccount, teamId: String): OfflineSupport?
    suspend fun upload(account: OfflineAccount, send: KeptSend, allowed: () -> Boolean,
        opened: (AttachmentTransfers.Intent?) -> Unit, percent: (Int) -> Unit): AttachmentTransfers.Ready
    /** Throws an [IOException] when no answer came. */
    suspend fun post(account: OfflineAccount, send: KeptSend, body: JsonValue): SendAnswer
}

/**
 * Sends what [outbox] keeps: in order and one at a time within a conversation, again with the same id
 * until the server says it took the message, and only as the account and in the team in use. A message
 * that waits for its person ([KeptState.Failed]) does not hold the ones after it.
 */
internal class OfflineSender(
    private val outbox: OfflineOutbox,
    private val ports: OfflinePorts,
    private val now: () -> Long = System::currentTimeMillis,
    private val changed: (Kept) -> Unit = {},
    /** Percent of a message's files already sent, 100 while the message itself goes, null once it stopped. */
    private val progress: (id: String, percent: Int?) -> Unit = { _, _ -> },
    private val delivered: (KeptSend) -> Unit = {},
) {
    private enum class Result { Done, Later, Stop }

    private val wakes = Channel<Unit>(Channel.CONFLATED)
    private val turn = Mutex()

    /** Tries now: the network is back, a message was kept, or its person asked. */
    fun wake() { wakes.trySend(Unit) }

    suspend fun run() {
        var tries = 0
        while (true) {
            val waiting = drain()
            val woken = if (waiting) withTimeoutOrNull(waitMillis(tries)) { wakes.receive() } else wakes.receive()
            tries = if (woken == null) tries + 1 else 0
        }
    }

    /** One round over every conversation; true while something may still go without its person. */
    suspend fun drain(): Boolean = turn.withLock {
        val account = ports.account() ?: return false
        val kept = outbox.read(account.id)
        val teamId = kept.team ?: return false
        val sends = kept.sends.filter { it.teamId == teamId }
        if (sends.none { it.state != KeptState.Failed }) return false
        if (!ports.online()) return true
        val support = ports.support(account, teamId)?.also { asked -> save(account) { it.copy(support = asked) } } ?: kept.support
        if (!support.sendOnce) return false
        coroutineScope {
            sends.map { it.sessionId }.distinct().map { async { conversation(account, teamId, it) } }.awaitAll().any { it }
        }
    }

    private suspend fun conversation(account: OfflineAccount, teamId: String, sessionId: String): Boolean {
        while (true) {
            val send = outbox.read(account.id).sends.firstOrNull {
                it.teamId == teamId && it.sessionId == sessionId && it.state != KeptState.Failed
            } ?: return false
            if (!inUse(account, teamId)) return false
            if (now() - send.since >= TOO_OLD_MS) { mark(account, send.id, KeptState.Failed); continue }
            val result = try { deliver(account, send) } finally { progress(send.id, null) }
            when (result) {
                Result.Done -> Unit
                Result.Later -> return true
                Result.Stop -> return false
            }
        }
    }

    private suspend fun deliver(account: OfflineAccount, send: KeptSend): Result {
        val allowed = { inUse(account, send.teamId) && kept(account, send.id) }
        try {
            var body = send.body
            if (send.files.isNotEmpty()) {
                val ready = ports.upload(account, send, allowed,
                    opened = { transfer -> save(account) { it.edit(send.id) { held -> held.copy(transfer = transfer) } } },
                    percent = { progress(send.id, it) })
                body = withFiles(body, ready, send.structured)
            }
            if (!allowed()) return if (kept(account, send.id)) Result.Stop else Result.Done
            progress(send.id, 100)
            // Saved first: if the app ends now, the next try knows this one may have arrived.
            mark(account, send.id, KeptState.Unconfirmed)
            val answer = ports.post(account, send, JsonValue.Obj(body.objectValue.orEmpty() +
                ("sendOnce" to JsonValue.Bool(true)) + ("streamId" to JsonValue.Str(KeptSend.turnId(send.id)))))
            return when {
                answer.status in 200..299 -> {
                    save(account) { it.without(send.id) }
                    delivered(send)
                    Result.Done
                }
                passing(answer.status, answer.code) -> Result.Later
                else -> refused(account, send.id)
            }
        } catch (failure: Exception) {
            currentCoroutineContext().ensureActive()
            // Cancelled by its person while it went: the conversation goes on with the next one.
            if (!kept(account, send.id)) return Result.Done
            return when (failure) {
                is CancellationException -> Result.Stop
                is UnknownHostException, is ConnectException, is NoRouteToHostException -> {
                    // Never left this device, unless an earlier try did.
                    mark(account, send.id, send.state)
                    Result.Later
                }
                is IOException, is AttachmentTransfers.Failure, NuphosApi.Failure.Unauthorized -> Result.Later
                is AgentChatApi.Conflict.Other -> if (passing(failure.status, failure.code)) Result.Later else refused(account, send.id)
                else -> refused(account, send.id)
            }
        }
    }

    private fun inUse(account: OfflineAccount, teamId: String) =
        ports.account()?.let { it.id == account.id && it.token == account.token } == true && outbox.read(account.id).team == teamId

    private fun kept(account: OfflineAccount, id: String) = outbox.read(account.id).sends.any { it.id == id }

    private fun refused(account: OfflineAccount, id: String): Result {
        mark(account, id, KeptState.Failed)
        return Result.Done
    }

    private fun mark(account: OfflineAccount, id: String, state: KeptState) = save(account) { it.edit(id) { send -> send.copy(state = state) } }

    private fun save(account: OfflineAccount, change: (Kept) -> Kept) = changed(outbox.update(account.id, change))

    companion object {
        const val TOO_OLD_MS = 24 * 60 * 60 * 1000L

        /** 2 s, then twice as long each time, up to a minute. */
        fun waitMillis(tries: Int) = minOf(60_000L, 2_000L shl minOf(tries, 5))

        /** Whether the same request may work later without its person sending it again: new Terms are accepted on their own screen. */
        fun passing(status: Int, code: String?) = status in setOf(401, 408, 425, 429) || status >= 500 ||
            code in setOf("send_in_progress", "legal_consent_required")

        private fun withFiles(body: JsonValue, ready: AttachmentTransfers.Ready, structured: Boolean): JsonValue {
            val part = if (structured) ready.part
                else JsonValue.obj("type" to JsonValue.Str("text"), "text" to JsonValue.Str(ready.instruction), "state" to JsonValue.Str("done"))
            val message = body["messages"]?.get(0)?.objectValue.orEmpty()
            val parts = JsonValue.Arr(message["parts"]?.arrayValue.orEmpty() + part)
            return JsonValue.Obj(body.objectValue.orEmpty() + ("messages" to JsonValue.arr(JsonValue.Obj(message + ("parts" to parts)))))
        }
    }
}
