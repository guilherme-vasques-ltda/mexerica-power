package ai.nuphos.android.mexerica

import ai.nuphos.android.R
import ai.nuphos.android.data.NuphosApi
import ai.nuphos.android.session.BotQuestion
import ai.nuphos.android.session.AiAccess
import ai.nuphos.android.ui.LocalAgentStore
import ai.nuphos.android.ui.LocalAuthSession
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import java.text.DateFormat
import java.time.Duration
import java.time.Instant
import java.util.Date

/** The card's version, read once per sign-in and kept for five minutes; a network failure is not kept. */
internal object ChatSettingsCapabilities {
    private const val TTL_MS = 5 * 60 * 1000L
    private val cache = mutableMapOf<String, Pair<Int, Long>>()

    @Synchronized fun cached(key: String, now: Long = System.currentTimeMillis()) = cache[key]?.takeIf { now - it.second < TTL_MS }?.first
    @Synchronized private fun keep(key: String, value: Int, now: Long) { cache[key] = value to now }
    @Synchronized fun clear() = cache.clear()

    suspend fun read(api: ChatSettingsApi, key: String, now: Long = System.currentTimeMillis()): Int {
        cached(key, now)?.let { return it }
        return api.capabilities().also { keep(key, it, now) }
    }

    /** One key per server, account and sign-in, never the token itself. */
    fun keyOf(server: String, account: String?, token: String): String {
        val digest = java.security.MessageDigest.getInstance("SHA-256").digest(token.toByteArray())
        return listOf(server, account.orEmpty(), digest.joinToString("") { "%02x".format(it) }).joinToString("\n")
    }

    /** Whether the card can be drawn: false on an older server, and on a failure on the way (offline, a timeout). */
    suspend fun ready(api: ChatSettingsApi, key: String): Boolean = try {
        ChatSettingsContract.ready(read(api, key))
    } catch (e: CancellationException) { throw e } catch (_: Exception) { false }
}

/** Whether one server, account and sign-in draws the card: unknown (null) until read, starting over for another key. */
internal class ChatSettingsAvailability(val key: String, private val api: ChatSettingsApi) {
    var ready by mutableStateOf(ChatSettingsCapabilities.cached(key)?.let(ChatSettingsContract::ready))
        private set

    suspend fun resolve() {
        if (ready == null) ready = ChatSettingsCapabilities.ready(api, key)
    }
}

/** The question's own team and its screen's check before an answer, as the screen that draws the question knows them. */
internal class ChatSettingsHost(val teamId: String?, val allowed: () -> Boolean)

internal val LocalChatSettingsHost = staticCompositionLocalOf<ChatSettingsHost?> { null }

/** Gives the settings card under [content] the question's team and the screen's own check; without it the card cannot decide. */
@Composable
fun MexericaChatSettingsHost(teamId: String?, allowed: () -> Boolean, content: @Composable () -> Unit) {
    CompositionLocalProvider(LocalChatSettingsHost provides ChatSettingsHost(teamId, allowed), content = content)
}

/** A settings tool's details in the app's language instead of its raw result; null for any other tool. */
@Composable
internal fun chatSettingsDetailText(part: ai.nuphos.android.model.ChatPart.Tool): String? =
    ChatSettingsContract.detailText(part.toolName, part.output, part.errorText, part.state == ai.nuphos.android.model.ChatPart.Tool.State.OutputError)
        ?.let { stringResource(it) }

/** The proposal the card shows, or why it cannot. */
internal sealed class ChatSettingsLoad {
    data object Loading : ChatSettingsLoad()
    data object Failed : ChatSettingsLoad()
    data class Ready(val proposal: SettingProposal) : ChatSettingsLoad()
}

/** Reads the proposal; one of another conversation, or of any shape the contract refuses, is a failure. */
internal suspend fun loadSettingProposal(api: ChatSettingsApi, id: String, sessionId: String): ChatSettingsLoad = try {
    api.proposal(id).let { if (it.id == id && it.sessionId == sessionId) ChatSettingsLoad.Ready(it) else ChatSettingsLoad.Failed }
} catch (e: CancellationException) { throw e } catch (_: Exception) { ChatSettingsLoad.Failed }

/**
 * Draws the settings card in place of [question] and answers true when the open request asks for one
 * (`preference` with `mexericaSettings`) and the server announces it (`chatSettings >= 1`). Any other case
 * answers false: the plain question an older app draws stays. Until that is known, the card shows loading,
 * so none of its plain answers can be picked meanwhile.
 */
@Composable
internal fun mexericaChatSettingsCard(question: BotQuestion): Boolean {
    val proposalId = ChatSettingsContract.parseCard(question.request.category, question.request.mexericaSettings) ?: return false
    val auth = LocalAuthSession.current
    val token = auth.token ?: return false
    val key = ChatSettingsCapabilities.keyOf(NuphosApi.baseUrl(token), auth.user?.id, token)
    val availability = remember(key) { ChatSettingsAvailability(key, ChatSettingsApi(token)) }
    LaunchedEffect(availability) { availability.resolve() }
    when (availability.ready) {
        false -> return false
        null -> Box(Modifier.fillMaxWidth().padding(vertical = 12.dp).testTag("mexerica-chat-settings-loading"),
            contentAlignment = Alignment.Center) { CircularProgressIndicator(Modifier.size(24.dp)) }
        true -> {
            val store = LocalAgentStore.current
            val host = LocalChatSettingsHost.current
            val currentHost by rememberUpdatedState(host)
            val identity = ChatSettingsIdentity(token, host?.teamId, AiAccess.revision, proposalId, question.id,
                question.sessionId, question.request.id)
            key(identity) {
                val flow = remember {
                    val inContext = {
                        identity.teamId != null && currentHost?.teamId == identity.teamId && store.selectedTeam?.id == identity.teamId &&
                            auth.token == identity.token
                    }
                    ChatSettingsFlow(identity, ChatSettingsApi(token), allowed = {
                        inContext() && currentHost?.allowed() == true && identity.current(auth.token, store.selectedTeam?.id, AiAccess.revision, auth.aiAllowed)
                    }, inContext = inContext)
                }
                DisposableEffect(flow) { onDispose(flow::close) }
                ChatSettingsCard(question, flow)
            }
        }
    }
    return true
}

/**
 * The authorization card: exactly what changes, before and after, as the server recorded it. Only
 * Authorize runs the change, on the server, with this person's session; the card never answers with words.
 */
@Composable
private fun ChatSettingsCard(question: BotQuestion, flow: ChatSettingsFlow) {
    val scope = rememberCoroutineScope()
    val expiresAt = flow.proposal?.expiresAt
    val now by produceState(Instant.now(), expiresAt) {
        while (true) {
            val untilExpiry = expiresAt?.let { Duration.between(Instant.now(), it).toMillis() + 1 }
            delay(untilExpiry?.takeIf { it in 1..15_000 } ?: 15_000)
            value = Instant.now()
        }
    }
    val shown = flow.shown()
    LaunchedEffect(flow, shown) { if (shown) flow.start(scope) { open() } }

    Surface(shape = RoundedCornerShape(16.dp), color = MaterialTheme.colorScheme.surfaceContainerHigh,
        modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp).testTag("mexerica-chat-settings")) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            val heading = flow.heading(question.request.question)
            if (heading == null) Text(stringResource(R.string.mexerica_chat_settings_other_team), style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.testTag("mexerica-chat-settings-other-team"))
            else Text(heading, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold,
                modifier = Modifier.semantics { heading() })
            if (heading != null) when (val current = flow.load) {
                ChatSettingsLoad.Loading -> Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(Modifier.size(24.dp))
                }
                ChatSettingsLoad.Failed -> {
                    Text(stringResource(R.string.mexerica_chat_settings_load_failed),
                        style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error,
                        modifier = Modifier.testTag("mexerica-chat-settings-load-failed"))
                    CheckAgain(flow.checking) { flow.start(scope) { checkAgain() } }
                }
                is ChatSettingsLoad.Ready -> ChatSettingsBody(current.proposal, ChatSettingsContract.view(current.proposal, now), flow, now,
                    decide = { approve -> flow.start(scope) { decide(approve) } }, checkAgain = { flow.start(scope) { checkAgain() } })
            }
        }
    }
}

@Composable
private fun CheckAgain(checking: Boolean, onClick: () -> Unit) {
    OutlinedButton(onClick, enabled = !checking, modifier = Modifier.testTag("mexerica-chat-settings-check-again")) {
        Text(stringResource(R.string.mexerica_chat_settings_check_again))
    }
}

@Composable
private fun ChatSettingsBody(proposal: SettingProposal, view: ChatSettingsView, flow: ChatSettingsFlow, now: Instant,
    decide: (Boolean) -> Unit, checkAgain: () -> Unit) {
    val busy = flow.busy
    val label = ChatSettingsContract.settingLabel(proposal.setting)?.let { stringResource(it) } ?: proposal.label
    Text(stringResource(R.string.mexerica_chat_settings_item, label, proposal.target), style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant)
    ChatSettingsValue(stringResource(R.string.mexerica_chat_settings_before), proposal.before, emphasis = false, tag = "mexerica-chat-settings-before")
    ChatSettingsValue(stringResource(R.string.mexerica_chat_settings_after), proposal.after, emphasis = true, tag = "mexerica-chat-settings-after")
    if (view.decidable && !flow.stalled) {
        val deadline = remember(proposal.expiresAt) {
            DateFormat.getDateTimeInstance(DateFormat.SHORT, DateFormat.SHORT).format(Date.from(proposal.expiresAt))
        }
        Text(stringResource(R.string.mexerica_chat_settings_expires, deadline), style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
    flow.problem?.let {
        Text(stringResource(it), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error,
            modifier = Modifier.testTag("mexerica-chat-settings-problem"))
    }
    val outcome = if (busy == true) R.string.mexerica_chat_settings_executing else view.outcome
    when {
        flow.stalled -> CheckAgain(flow.checking, checkAgain)
        outcome != null -> Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp),
            modifier = Modifier.testTag("mexerica-chat-settings-outcome")) {
            if (busy == true || view.status == ProposalStatus.Executing) CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp)
            Text(stringResource(outcome), style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
        }
        view.decidable -> Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)) {
            val open = flow.decidable(now)
            OutlinedButton({ decide(false) }, enabled = open, modifier = Modifier.testTag("mexerica-chat-settings-keep")) {
                Text(stringResource(R.string.mexerica_chat_settings_keep))
            }
            Button({ decide(true) }, enabled = open, modifier = Modifier.testTag("mexerica-chat-settings-authorize")) {
                Text(stringResource(R.string.mexerica_chat_settings_authorize))
            }
        }
    }
}

/** A value shown in full: a long one scrolls inside its box, never cut. */
@Composable
private fun ChatSettingsValue(title: String, value: String, emphasis: Boolean, tag: String) {
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(title, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Surface(shape = RoundedCornerShape(10.dp), color = MaterialTheme.colorScheme.surface, modifier = Modifier.fillMaxWidth()) {
            SelectionContainer(Modifier.heightIn(max = 180.dp).verticalScroll(rememberScrollState()).padding(10.dp).testTag(tag)) {
                Text(value.ifEmpty { stringResource(R.string.mexerica_chat_settings_empty) }, style = MaterialTheme.typography.bodyMedium,
                    fontWeight = if (emphasis) FontWeight.Medium else FontWeight.Normal)
            }
        }
    }
}
