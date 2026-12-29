package ai.nuphos.android.mexerica

import ai.nuphos.android.R
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.session.AuthSession
import ai.nuphos.android.session.BotQuestion
import ai.nuphos.android.ui.LocalAgentStore
import ai.nuphos.android.ui.LocalAuthSession
import android.content.Intent
import androidx.activity.ComponentActivity
import androidx.activity.compose.LocalActivity
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import androidx.core.util.Consumer
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

/** What the card needs once the server, the conversation and the catalog all agree it can be drawn. */
/** [service] is null for a card with nothing found in Mexerica Plugins: the team MCP server step. */
internal data class ChatConnectGate(val teamId: String, val service: CatalogService?, val thisBot: String)

/** Capabilities read once per account and team, kept for five minutes. */
private object ChatConnectCapabilities {
    private const val TTL_MS = 5 * 60 * 1000L
    private val cache = mutableMapOf<String, Pair<CatalogCapabilities, Long>>()

    @Synchronized private fun cached(key: String, now: Long) = cache[key]?.takeIf { now - it.second < TTL_MS }?.first
    @Synchronized private fun keep(key: String, value: CatalogCapabilities, now: Long) { cache[key] = value to now }

    @Synchronized fun clear() = cache.clear()

    suspend fun read(api: ChatConnectApi, key: String): CatalogCapabilities {
        val now = System.currentTimeMillis()
        cached(key, now)?.let { return it }
        return api.capabilities().also { keep(key, it, now) }
    }
}

/** A decided question: its card, or null when the plain question stays. */
internal class ChatConnectDecided(val gate: ChatConnectGate?)

/**
 * What each question decided, kept for the signed-in account. A failure on the way (offline, a timeout)
 * shows the plain question on the current screen only, so reopening the question asks again.
 */
internal object ChatConnectGates {
    private val decided = mutableMapOf<String, ChatConnectDecided>()

    @Synchronized operator fun get(key: String) = decided[key]
    @Synchronized private fun keep(key: String, value: ChatConnectDecided) { decided[key] = value }
    @Synchronized fun clear() = decided.clear()

    suspend fun decide(key: String, load: suspend () -> ChatConnectGate?): ChatConnectDecided = try {
        ChatConnectDecided(load()).also { keep(key, it) }
    } catch (e: CancellationException) { throw e } catch (_: Exception) { ChatConnectDecided(null) }
}

/** What the cards keep belongs to the signed-in account: signing out, or in as someone else, drops it. */
internal object ChatConnectSession {
    private var watching: AuthSession? = null

    @Synchronized fun account(id: String?) {
        if (ChatConnectReturns.account(id)) {
            ChatConnectGates.clear()
            ChatConnectCapabilities.clear()
        }
    }

    fun watch(auth: AuthSession) {
        synchronized(this) { if (watching === auth) return; watching = auth }
        MainScope().launch { snapshotFlow { auth.signedInId() }.collect(::account) }
    }
}

internal fun AuthSession.signedInId() = (state as? AuthSession.State.SignedIn)?.user?.id

/**
 * Draws the Mexerica Plugins card in place of [question] and answers true when the open request is one
 * (`preference` with `mexericaConnect`, as the server keeps it), the server answers it (version 2), the
 * service starts on the plain sign-in and is in the catalog, and the conversation is this team's. Any other
 * case answers false: the plain question an older app draws stays. Until that is known, a question that
 * asks for a card shows loading, so none of its plain answers can be picked meanwhile.
 */
@Composable
internal fun mexericaChatConnectCard(question: BotQuestion): Boolean {
    if (question.request.category != "preference") return false
    if (mexericaChatSettingsCard(question)) return true
    val auth = LocalAuthSession.current
    ChatConnectSession.watch(auth)
    val token = auth.token ?: return false
    ChatConnectSession.account(auth.signedInId() ?: return false)
    val teamId = LocalAgentStore.current.selectedTeam?.id ?: return false
    val key = "$teamId|${question.id}"
    val decided by produceState(ChatConnectGates[key], key, token) {
        if (value != null) return@produceState
        value = ChatConnectGates.decide(key) { loadGate(ChatConnectApi(token), "$teamId|${token.hashCode()}", teamId, question) }
    }
    val display = ChatConnectContract.display(question.request.category, question.request.mexericaConnect, decided?.let { it.gate != null })
    when (display) {
        ChatConnectDisplay.Plain -> return false
        ChatConnectDisplay.Loading -> Box(Modifier.fillMaxWidth().padding(vertical = 12.dp).testTag("mexerica-chat-connect-loading"),
            contentAlignment = Alignment.Center) { CircularProgressIndicator(Modifier.size(24.dp)) }
        ChatConnectDisplay.Card -> {
            val ready = decided!!.gate!!
            if (ready.service == null) ChatConnectMcpCard(question, ready, ChatConnectApi(token))
            else ChatConnectCard(question, ready, ready.service, ChatConnectApi(token))
        }
    }
    return true
}

internal suspend fun loadGate(api: ChatConnectApi, cacheKey: String, teamId: String, question: BotQuestion): ChatConnectGate? {
    val capabilities = ChatConnectCapabilities.read(api, cacheKey)
    if (!ChatConnectContract.ready(capabilities)) return null
    val conversation = api.conversation(teamId, question.sessionId)
    val asked = ChatConnectContract.asked(capabilities, conversation, teamId, question.request.id) ?: return null
    val service = asked.service?.let { slug -> api.service(slug)?.takeIf { it.authState != "needs_setup" } ?: return null }
    return ChatConnectGate(teamId, service, ChatConnectContract.thisBotOf(conversation, question.sessionId))
}

/** The catalog card's steps, in order; the team MCP server step is [ChatConnectMcpCard]. */
internal enum class ChatConnectStep { Connect, OtherAccount, Choose, Done }

internal fun ChatConnectProgress.step(): ChatConnectStep = when {
    done != null -> ChatConnectStep.Done
    connection != null -> ChatConnectStep.Choose
    otherAccount != null -> ChatConnectStep.OtherAccount
    else -> ChatConnectStep.Connect
}

/**
 * The Mexerica Plugins card: connect the service (sign-in or key, on the hosted page in a Custom Tab), or
 * use a connection the person already has; name it; choose the Bots that use it and what they may do.
 * The server checks all of it and answers the bot; the app never answers this card with words.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ChatConnectCard(question: BotQuestion, gate: ChatConnectGate, service: CatalogService, api: ChatConnectApi) {
    val progress = remember(question.id) { ChatConnectReturns.progress("${gate.teamId}|${question.id}") }
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val activity = LocalActivity.current as? ComponentActivity
    val teamId = gate.teamId

    DisposableEffect(activity) {
        val listener = Consumer<Intent> { intent -> intent.data?.toString()?.let(ChatConnectReturns::route) }
        activity?.intent?.data?.toString()?.let(ChatConnectReturns::route)
        activity?.addOnNewIntentListener(listener)
        onDispose { activity?.removeOnNewIntentListener(listener) }
    }
    val connections by produceState<List<CatalogConnection>?>(null, teamId, progress.done) {
        value = runCatching { api.connections(teamId) }.getOrNull()
    }
    val (bots, thisBot) = cardBots(api, gate)
    val botIds = progress.chosen ?: listOfNotNull(thisBot)
    val existing = connections.orEmpty().filter { it.toolkit == service.slug && it.status == "active" }

    fun pick(row: CatalogConnection) {
        progress.connection = row
        progress.name = row.name ?: row.displayName
    }
    fun connectProblem(code: String?) {
        val reason = ChatConnectContract.connectError(code)
        if (reason != CatalogConnectError.Cancelled) {
            progress.problem = ChatConnectProblem(R.string.mexerica_chat_connect_connect_failed, connectMessage(reason))
        }
    }
    suspend fun complete(returned: ChatConnectReturn, asNew: Boolean) {
        val code = returned.code
        if (returned.error != null || code == null) return connectProblem(returned.error ?: "missing_code")
        try {
            pick(api.complete(teamId, returned.state, code, asNew))
        } catch (e: CancellationException) { throw e } catch (e: Exception) {
            val reason = (e as? AgentChatApi.Conflict.Other)?.code
            if (reason == "composio_identity_mismatch" && !asNew) progress.otherAccount = returned
            else connectProblem(if (reason == "composio_identity_mismatch") null else reason)
        }
    }

    LaunchedEffect(progress) {
        ChatConnectReturns.deliver(progress) { complete(it, asNew = false) }
    }

    fun connect() {
        progress.problem = null
        progress.busy = ChatConnectProgress.Busy.Connect
        scope.launch {
            var started = false
            try {
                val (state, url) = api.start(teamId, service.slug)
                ChatConnectReturns.begin(progress, state)
                started = true
                CustomTabsIntent.Builder().setShareState(CustomTabsIntent.SHARE_STATE_OFF).build().launchUrl(context, url.toUri())
                lifecycle.currentStateFlow.first { !it.isAtLeast(Lifecycle.State.RESUMED) }
                lifecycle.currentStateFlow.first { it.isAtLeast(Lifecycle.State.RESUMED) }
            } catch (e: CancellationException) { throw e } catch (e: Exception) {
                progress.problem = ChatConnectProblem(R.string.mexerica_chat_connect_connect_failed,
                    text = (e as? AgentChatApi.Conflict.Other)?.message)
            } finally {
                if (!started || progress.flow != null) progress.busy = null
            }
        }
    }

    fun submit() {
        val connection = progress.connection ?: return
        progress.problem = null
        progress.busy = ChatConnectProgress.Busy.Finish
        scope.launch {
            try {
                progress.told(ChatConnectFinish.run(api, teamId, question.sessionId, question.request.id, connection,
                    progress.name, botIds, progress.effects))
            } catch (e: CancellationException) { throw e } catch (e: Exception) {
                progress.problem = ChatConnectProblem(R.string.mexerica_chat_connect_finish_failed,
                    text = (e as? AgentChatApi.Conflict.Other)?.message)
            } finally {
                progress.busy = null
            }
        }
    }

    Surface(shape = RoundedCornerShape(16.dp), color = MaterialTheme.colorScheme.surfaceContainerHigh,
        modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp).testTag("mexerica-chat-connect")) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            ChatConnectHeading(question.request.question,
                stringResource(R.string.mexerica_chat_connect_service_with, service.name, PluginsCopy.NAME))
            when (progress.step()) {
                ChatConnectStep.Done -> ChatConnectDoneLine(progress.done!!)
                ChatConnectStep.Choose -> {
                    val connection = progress.connection!!
                    OutlinedTextField(progress.name, { progress.name = it.take(ChatConnectContract.NAME_LIMIT) },
                        label = { Text(stringResource(R.string.mexerica_chat_connect_name)) },
                        placeholder = { Text(connection.displayName) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    ChatConnectAccess(progress, bots, thisBot, botIds, allActions = false,
                        onBack = { progress.connection = null; progress.problem = null }, onDone = ::submit)
                }
                ChatConnectStep.OtherAccount -> {
                    val other = progress.otherAccount!!
                    Text(stringResource(R.string.mexerica_chat_connect_other_account), style = MaterialTheme.typography.bodyMedium)
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)) {
                        OutlinedButton({ progress.otherAccount = null }) { Text(stringResource(R.string.mexerica_chat_connect_cancel)) }
                        Button({
                            progress.otherAccount = null
                            progress.busy = ChatConnectProgress.Busy.Connect
                            scope.launch { try { complete(other, asNew = true) } finally { progress.busy = null } }
                        }) { Text(stringResource(R.string.mexerica_chat_connect_add_as_new)) }
                    }
                }
                ChatConnectStep.Connect -> {
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        existing.forEach { row ->
                            OutlinedButton({ progress.problem = null; pick(row) }) {
                                Text(stringResource(R.string.mexerica_chat_connect_use, row.displayName))
                            }
                        }
                        Button(::connect, enabled = progress.busy == null, modifier = Modifier.testTag("mexerica-chat-connect-sign-in")) {
                            Text(if (service.authState == "personal_key") stringResource(R.string.mexerica_chat_connect_enter_key, service.name)
                                else stringResource(R.string.mexerica_chat_connect_sign_in, service.name))
                        }
                    }
                    if (progress.busy == ChatConnectProgress.Busy.Connect) Text(stringResource(R.string.mexerica_chat_connect_waiting),
                        style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            ChatConnectProblemText(progress.problem)
        }
    }
}

/** This chat's Bots the card may enable, this chat's Bot first. */
@Composable
internal fun cardBots(api: ChatConnectApi, gate: ChatConnectGate): Pair<List<ChatConnectBot>, String?> {
    val rows by produceState<List<ChatConnectBotRow>>(emptyList(), gate.teamId) {
        value = runCatching { api.botRows(gate.teamId) }.getOrDefault(emptyList())
    }
    return ChatConnectContract.bots(rows, gate.thisBot)
}

/** The card's question and what it connects. */
@Composable
internal fun ChatConnectHeading(question: String, subtitle: String) {
    Column {
        Text(question, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold,
            modifier = Modifier.semantics { heading() })
        Text(subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/** The card's closing line, from what the server confirmed. */
@Composable
internal fun ChatConnectDoneLine(done: ChatConnectAnswered) {
    Text(if (done.forThisBot) pluralStringResource(R.plurals.mexerica_chat_connect_done_this, done.bots.size, done.bots.size)
        else stringResource(R.string.mexerica_chat_connect_done_not_this),
        style = MaterialTheme.typography.bodyMedium, modifier = Modifier.testTag("mexerica-chat-connect-done"))
}

/**
 * The card's last step, whatever it connected: the Bots that use it (at most [ChatConnectContract.MAX_BOTS])
 * and what they may do; for a connection whose actions are not classified, [allActions] asks the explicit
 * consent to all of them instead, and Done waits for it.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun ChatConnectAccess(
    progress: ChatConnectProgress,
    bots: List<ChatConnectBot>,
    thisBot: String?,
    botIds: List<String>,
    allActions: Boolean,
    onBack: () -> Unit,
    onDone: () -> Unit,
) {
    Text(stringResource(R.string.mexerica_chat_connect_which_bots), style = MaterialTheme.typography.labelLarge)
    if (bots.isEmpty()) Text(stringResource(R.string.mexerica_chat_connect_no_bots),
        style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    bots.forEach { bot ->
        val title = bot.title.ifBlank { stringResource(R.string.chats_bot) }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Checkbox(bot.id in botIds, { on -> progress.chosen = if (on) botIds + bot.id else botIds - bot.id },
                enabled = bot.id in botIds || botIds.size < ChatConnectContract.MAX_BOTS,
                modifier = Modifier.testTag("mexerica-chat-connect-bot"))
            Text(if (bot.id == thisBot) stringResource(R.string.mexerica_chat_connect_this_chat, title) else title)
        }
    }
    if (botIds.isNotEmpty() && allActions) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Checkbox(progress.allActions, { progress.allActions = it }, modifier = Modifier.testTag("mexerica-chat-connect-all-actions"))
            Text(stringResource(R.string.mexerica_chat_connect_mcp_all_actions))
        }
    }
    if (botIds.isNotEmpty() && !allActions) {
        Text(stringResource(R.string.mexerica_chat_connect_what_they_may_do), style = MaterialTheme.typography.labelLarge)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            ChatConnectContract.EFFECTS.forEach { effect ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(effect in progress.effects, { on ->
                        progress.effects = if (on) progress.effects + effect else progress.effects - effect
                    })
                    Text(stringResource(effectLabel(effect)))
                }
            }
        }
    }
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)) {
        OutlinedButton(onBack) { Text(stringResource(R.string.mexerica_chat_connect_back)) }
        Button(onDone, enabled = progress.busy == null &&
            (botIds.isEmpty() || if (allActions) progress.allActions else progress.effects.isNotEmpty()),
            modifier = Modifier.testTag("mexerica-chat-connect-finish")) {
            Text(stringResource(R.string.mexerica_chat_connect_finish))
        }
    }
}

/** A failure the card tells, under its steps. */
@Composable
internal fun ChatConnectProblemText(problem: ChatConnectProblem?) {
    problem ?: return
    Column(Modifier.testTag("mexerica-chat-connect-problem")) {
        Text(stringResource(problem.title), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.error)
        val body = problem.plural?.let { pluralStringResource(it, problem.count ?: 0, problem.count ?: 0) }
            ?: problem.body?.let { stringResource(it) } ?: problem.text
        body?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error) }
    }
}

/** How Done ended, told on the card. */
internal fun ChatConnectProgress.told(result: ChatConnectFinish) {
    when (result) {
        is ChatConnectFinish.Answered -> ChatConnectReturns.finish(this, result.answered)
        ChatConnectFinish.Refused -> problem = ChatConnectProblem(R.string.mexerica_chat_connect_finish_failed,
            R.string.mexerica_chat_connect_refused)
        is ChatConnectFinish.Saved -> problem = ChatConnectProblem(R.string.mexerica_chat_connect_finish_failed,
            plural = R.plurals.mexerica_chat_connect_partial, count = result.count)
        ChatConnectFinish.TooManyBots -> problem = ChatConnectProblem(R.string.mexerica_chat_connect_finish_failed,
            plural = R.plurals.mexerica_chat_connect_too_many_bots, count = ChatConnectContract.MAX_BOTS)
    }
}

private fun effectLabel(effect: String) = when (effect) {
    "read" -> R.string.mexerica_chat_connect_effect_read
    "create" -> R.string.mexerica_chat_connect_effect_create
    "edit" -> R.string.mexerica_chat_connect_effect_edit
    else -> R.string.mexerica_chat_connect_effect_delete
}

private fun connectMessage(reason: CatalogConnectError) = when (reason) {
    CatalogConnectError.Limit -> R.string.mexerica_chat_connect_error_limit
    CatalogConnectError.PendingLimit -> R.string.mexerica_chat_connect_error_pending_limit
    CatalogConnectError.NeedsSetup -> R.string.mexerica_chat_connect_error_needs_setup
    CatalogConnectError.NotConfigured -> R.string.mexerica_chat_connect_error_not_configured
    else -> R.string.mexerica_chat_connect_error_failed
}
