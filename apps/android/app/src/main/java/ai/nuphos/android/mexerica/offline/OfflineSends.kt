package ai.nuphos.android.mexerica.offline

import ai.nuphos.android.NuphosApplication
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.AttachmentTransfers
import ai.nuphos.android.data.BackendOrigin
import ai.nuphos.android.data.Http
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.ComposerAttachment
import ai.nuphos.android.session.AiAccess
import ai.nuphos.android.session.AuthSession
import ai.nuphos.android.session.LaunchConsent
import android.net.ConnectivityManager
import android.net.Network
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.io.File
import java.util.concurrent.TimeUnit

/** Messages this device keeps while it has no connection, and sends by itself once it has one (MEP-725). */
internal object OfflineSends {
    @Volatile var hub: OfflineHub? = null
    private var ports: AppPorts? = null

    fun chat(token: String, teamId: String, sessionId: String): OfflineChat? = hub?.let { OfflineChat(it, token, teamId, sessionId) }

    /** Whether [token]'s server takes a file in parts and goes on from the ones it has. */
    fun resumes(token: String): Boolean = hub?.of(token)?.support?.resumeUploads == true

    /** The signed-in account is on [teamId]: only that team's messages go out. */
    fun inUse(token: String, teamId: String?) { if (teamId != null) hub?.inUse(token, teamId) }

    /** Signing out of an account takes its messages and their files with it. */
    fun forget(accountId: String?) { if (accountId != null) hub?.forget(accountId) }

    fun install(app: NuphosApplication) {
        val network = app.getSystemService(ConnectivityManager::class.java)
        val ports = AppPorts(app).also { ports = it }
        val hub = OfflineHub(
            OfflineOutbox(File(app.noBackupFilesDir, "mexerica-offline-sends")),
            ports,
            CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate),
            online = network.activeNetwork != null,
            waiting = { OfflineSendWorker.schedule(app) },
        )
        network.registerDefaultNetworkCallback(object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) = hub.connection(true)
            override fun onLost(network: Network) = hub.connection(false)
        })
        this.hub = hub
        hub.start(app.tokenStore.accounts.filter { it.token != null }.map { it.id })
    }

    /** One round with the app closed; true while something still waits. */
    suspend fun sendInBackground(): Boolean {
        withContext(Dispatchers.IO) { ports?.restoreInBackground() }
        return hub?.drain() == true
    }

    /** First messages of conversations the server does not know yet, and what waits behind them. */
    fun newChats(token: String, teamId: String): List<OfflineChat> {
        val sends = hub?.of(token)?.sends.orEmpty().filter { it.teamId == teamId }
        return sends.filter { it.first }.mapNotNull { chat(token, teamId, it.sessionId) }
    }
}

/** What the server and this phone answer; the hub adds whether there is a connection. */
internal interface OfflineServer {
    fun account(): OfflineAccount?
    suspend fun support(account: OfflineAccount, teamId: String): OfflineSupport?
    suspend fun upload(account: OfflineAccount, attachments: List<ComposerAttachment>, send: KeptSend, allowed: () -> Boolean,
        opened: (AttachmentTransfers.Intent?) -> Unit, percent: (Int) -> Unit): AttachmentTransfers.Ready
    suspend fun post(account: OfflineAccount, send: KeptSend, body: JsonValue): SendAnswer
}

/** The kept messages of the account in use, as the screens show them, and the one sender behind them. */
internal class OfflineHub(
    private val outbox: OfflineOutbox,
    private val server: OfflineServer,
    private val scope: CoroutineScope,
    online: Boolean,
    private val io: CoroutineDispatcher = Dispatchers.IO,
    private val now: () -> Long = System::currentTimeMillis,
    /** Something waits for a connection: the system may be asked to come back for it. */
    private val waiting: () -> Unit = {},
) {
    var online by mutableStateOf(online)
        private set
    private var shown by mutableStateOf<Pair<String, Kept>?>(null)
    val progress = mutableStateMapOf<String, Int>()
    /** Messages being copied to disk, by conversation: a later one waits behind them. */
    val saving = mutableStateMapOf<Pair<String, String>, Int>()
    /** How many of each conversation's messages the server took since the app opened. */
    val delivered = mutableStateMapOf<Pair<String, String>, Int>()
    private val order = Mutex()
    private var asked: Triple<String, String, Long>? = null

    private val sender = OfflineSender(outbox, object : OfflinePorts {
        override fun account() = server.account()
        override fun online() = this@OfflineHub.online
        override suspend fun support(account: OfflineAccount, teamId: String): OfflineSupport? {
            asked?.let { (id, team, at) -> if (id == account.id && team == teamId && now() - at < TTL_MS) return null }
            return server.support(account, teamId)?.also { asked = Triple(account.id, teamId, now()) }
        }
        override suspend fun upload(account: OfflineAccount, send: KeptSend, allowed: () -> Boolean,
            opened: (AttachmentTransfers.Intent?) -> Unit, percent: (Int) -> Unit) =
            server.upload(account, outbox.attachments(account.id, send), send, allowed, opened, percent)
        override suspend fun post(account: OfflineAccount, send: KeptSend, body: JsonValue) = server.post(account, send, body)
    }, now,
        changed = { kept -> scope.launch { show(kept) } },
        progress = { id, percent -> scope.launch { if (percent == null) progress.remove(id) else progress[id] = percent } },
        delivered = { send -> scope.launch { (send.teamId to send.sessionId).let { delivered[it] = (delivered[it] ?: 0) + 1 } } },
    )

    /** [signedIn]: the accounts with a session on this phone, as it starts. */
    fun start(signedIn: List<String>) { scope.launch(io) { outbox.eraseUnclaimed(signedIn, now()); sender.run() } }
    suspend fun drain(): Boolean = withContext(io) { sender.drain() }

    /** The record of the account [token] belongs to, once read. */
    fun of(token: String): Kept? = shown?.takeIf { it.first == token }?.second

    private fun show(kept: Kept) {
        val (token, before) = shown ?: return
        if (before.account == kept.account) shown = token to (outbox.latest(kept.account) ?: kept)
    }

    fun connection(up: Boolean) {
        online = up
        if (up) { ask(); sender.wake() }
    }

    fun inUse(token: String, teamId: String) {
        scope.launch {
            val account = server.account()?.takeIf { it.token == token } ?: return@launch
            val kept = withContext(io) { outbox.update(account.id) { it.copy(team = teamId) } }
            shown = token to kept
            ask()
            sender.wake()
        }
    }

    /** Learns what the server supports while there is a connection, for when there is none. */
    private fun ask() {
        scope.launch {
            val account = server.account() ?: return@launch
            val teamId = of(account.token)?.team ?: return@launch
            val support = server.support(account, teamId) ?: return@launch
            asked = Triple(account.id, teamId, now())
            if (of(account.token) != null) show(withContext(io) { outbox.update(account.id) { it.copy(support = support) } })
        }
    }

    /** Keeps [send] with its own copy of [attachments], in the order asked; [done] hears whether it is on disk. */
    fun keep(token: String, send: KeptSend, attachments: List<ComposerAttachment>, refused: List<KeptSend>?, done: (Boolean) -> Unit) {
        val account = shown?.takeIf { it.first == token }?.second?.account ?: return done(false)
        val chat = send.teamId to send.sessionId
        val count = refused?.size ?: 1
        saving[chat] = (saving[chat] ?: 0) + count
        scope.launch {
            val saved = order.withLock {
                try {
                    withContext(io) {
                        if (refused != null) return@withContext outbox.update(account) {
                            it.appendRefused(token, server.account(), refused)
                        }
                        val files = outbox.copy(account, attachments)
                        try { outbox.update(account) { it.copy(sends = it.sends + send.copy(files = files)) } }
                        catch (failure: Exception) { outbox.discard(account, files); throw failure }
                    }
                } catch (failure: Exception) {
                    if (failure is CancellationException) throw failure
                    null
                }
            }
            saved?.let(::show)
            (saving.remove(chat) ?: count).let { if (it > count) saving[chat] = it - count }
            done(saved != null)
            if (saved != null) { waiting(); sender.wake() }
        }
    }

    fun tryNow(token: String, id: String) = edit(token) { kept ->
        kept.edit(id) { it.copy(state = if (it.state == KeptState.Failed) KeptState.Waiting else it.state, since = now()) }
    }

    fun cancel(token: String, id: String) = edit(token) { it.without(id) }

    private fun edit(token: String, change: (Kept) -> Kept) {
        val account = of(token)?.account ?: return
        scope.launch {
            show(withContext(io) { outbox.update(account, change) })
            asked = null
            waiting()
            sender.wake()
        }
    }

    fun forget(accountId: String) {
        if (shown?.second?.account == accountId) shown = null
        scope.launch(io) { outbox.erase(accountId) }
    }

    private companion object { const val TTL_MS = 5 * 60 * 1000L }
}

/** One conversation's kept messages. */
internal class OfflineChat(private val hub: OfflineHub, private val token: String, val teamId: String, val sessionId: String) {
    private val key = teamId to sessionId
    private val kept get() = hub.of(token)
    val supported get() = kept?.support?.sendOnce == true
    val online get() = hub.online
    val sends: List<KeptSend> get() = kept?.sends.orEmpty().filter { it.teamId == teamId && it.sessionId == sessionId }
    val delivered: Int get() = hub.delivered[key] ?: 0
    val full: Boolean get() = sends.size + (hub.saving[key] ?: 0) >= MAX_SENDS

    /** A message sent now is kept: there is no connection, the chat could not be read, or earlier ones still wait. */
    fun keeps(unread: Boolean): Boolean = supported && (!hub.online || unread || (hub.saving[key] ?: 0) > 0 || sends.any { it.state != KeptState.Failed })

    /** Percent of the message on its way now; null while it waits. */
    fun percent(id: String): Int? = hub.progress[id]
    fun tryNow(id: String) = hub.tryNow(token, id)
    fun cancel(id: String) = hub.cancel(token, id)
    fun keep(send: KeptSend, attachments: List<ComposerAttachment>, done: (Boolean) -> Unit) = hub.keep(token, send, attachments, null, done)
    fun keepRefused(batch: List<KeptSend>, done: (Boolean) -> Unit) =
        hub.keep(token, batch.first(), emptyList(), batch, done)

    companion object { const val MAX_SENDS = 20 }
}

internal class AppPorts(private val app: NuphosApplication) : OfflineServer {
    @Volatile private var background: OfflineAccount? = null
    private val transfers = AttachmentTransfers()
    private val client by lazy {
        Http.client.newBuilder().readTimeout(45, TimeUnit.SECONDS).callTimeout(45, TimeUnit.SECONDS).build()
    }

    override fun account(): OfflineAccount? {
        val auth = app.authSession
        val token = auth.token ?: return background?.takeIf { auth.state is AuthSession.State.Restoring && AiAccess.allows(it.token) }
        val user = auth.user ?: return null
        return if (AiAccess.allows(token)) OfflineAccount("${BackendOrigin.forToken(token)}|${user.id}", token) else null
    }

    /** With no screen open nothing has restored the session: the saved one, whose consent this phone saw accepted. */
    fun restoreInBackground() {
        if (app.authSession.token != null || app.authSession.state !is AuthSession.State.Restoring) return
        val token = app.tokenStore.read() ?: return
        val account = app.tokenStore.accounts.firstOrNull { it.token == token } ?: return
        if (!LaunchConsent.preferences(app).accepted(token, account.user.id)) return
        AiAccess.restore(token)
        background = OfflineAccount(account.id, token)
    }

    override suspend fun support(account: OfflineAccount, teamId: String): OfflineSupport? = try {
        OfflineSupport.decode(AgentChatApi.send("GET", "agent/mexerica-queue/capabilities", account.token, listOf("teamId" to teamId)))
    } catch (e: CancellationException) { throw e }
    catch (e: AgentChatApi.Conflict.Other) { if (e.status == 404) OfflineSupport() else null }
    catch (_: Exception) { null }

    override suspend fun upload(account: OfflineAccount, attachments: List<ComposerAttachment>, send: KeptSend, allowed: () -> Boolean,
        opened: (AttachmentTransfers.Intent?) -> Unit, percent: (Int) -> Unit): AttachmentTransfers.Ready {
        val pending = transfers.retain(attachments)
        pending.intent = send.transfer
        pending.opened = opened
        return transfers.prepare(account.token, send.teamId, pending, allowed) { percent(sentPercent(attachments, it)) }
    }

    override suspend fun post(account: OfflineAccount, send: KeptSend, body: JsonValue): SendAnswer = withContext(Dispatchers.IO) {
        client.newCall(AgentChatApi.chatRequest(account.token, send.teamId, send.sessionId, body.compact)).execute().use { response ->
            // A turn that started answers with a stream nobody reads here: its status is the answer.
            if (response.isSuccessful) SendAnswer(response.code)
            else SendAnswer(response.code, (AgentChatApi.conflict(response.code, response.body.string()) as? AgentChatApi.Conflict.Other)?.code)
        }
    }
}

/** How much of all the files is on the server, as [progress] of one of them says. */
internal fun sentPercent(attachments: List<ComposerAttachment>, progress: AttachmentTransfers.Progress): Int {
    if (progress.filesSent) return 100
    val index = attachments.indexOfFirst { it.id == progress.attachmentId }
    if (index < 0) return 0
    return ((attachments.take(index).sumOf { it.sizeBytes } + progress.bytesWritten) * 100 / attachments.sumOf { it.sizeBytes }).toInt()
}
