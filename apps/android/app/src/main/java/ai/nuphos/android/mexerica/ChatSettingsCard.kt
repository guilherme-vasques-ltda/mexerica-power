package ai.nuphos.android.mexerica

import ai.nuphos.android.R
import ai.nuphos.android.session.BotQuestion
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
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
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
import kotlinx.coroutines.launch
import java.text.DateFormat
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

    /** Whether the card can be drawn: false on an older server, and on a failure on the way (offline, a timeout). */
    suspend fun ready(api: ChatSettingsApi, key: String): Boolean = try {
        ChatSettingsContract.ready(read(api, key))
    } catch (e: CancellationException) { throw e } catch (_: Exception) { false }
}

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
    val token = LocalAuthSession.current.token ?: return false
    val key = token.hashCode().toString()
    val ready by produceState(ChatSettingsCapabilities.cached(key)?.let(ChatSettingsContract::ready), key) {
        if (value == null) value = ChatSettingsCapabilities.ready(ChatSettingsApi(token), key)
    }
    when (ready) {
        false -> return false
        null -> Box(Modifier.fillMaxWidth().padding(vertical = 12.dp).testTag("mexerica-chat-settings-loading"),
            contentAlignment = Alignment.Center) { CircularProgressIndicator(Modifier.size(24.dp)) }
        true -> ChatSettingsCard(question, proposalId, remember(token) { ChatSettingsApi(token) })
    }
    return true
}

/**
 * The authorization card: exactly what changes, before and after, as the server recorded it. Only
 * Authorize runs the change, on the server, with this person's session; the card never answers with words.
 */
@Composable
private fun ChatSettingsCard(question: BotQuestion, proposalId: String, api: ChatSettingsApi) {
    val sessionId = question.sessionId
    var load by remember(question.id) { mutableStateOf<ChatSettingsLoad>(ChatSettingsLoad.Loading) }
    var busy by remember(question.id) { mutableStateOf<Boolean?>(null) }
    var problem by remember(question.id) { mutableStateOf<Int?>(null) }
    val scope = rememberCoroutineScope()
    val now by produceState(Instant.now()) {
        while (true) { delay(15_000); value = Instant.now() }
    }

    LaunchedEffect(question.id) {
        if (load == ChatSettingsLoad.Loading) load = loadSettingProposal(api, proposalId, sessionId)
    }
    val proposal = (load as? ChatSettingsLoad.Ready)?.proposal
    val view = proposal?.let { ChatSettingsContract.view(it, now) }

    LaunchedEffect(view?.status, busy) {
        if (view?.status != ProposalStatus.Executing || busy != null) return@LaunchedEffect
        repeat(20) {
            delay(3_000)
            val next = loadSettingProposal(api, proposalId, sessionId)
            if (next is ChatSettingsLoad.Ready) load = next
            if ((next as? ChatSettingsLoad.Ready)?.proposal?.status != ProposalStatus.Executing) return@LaunchedEffect
        }
    }

    fun decide(approve: Boolean) {
        if (busy != null) return
        busy = approve
        problem = null
        scope.launch {
            try {
                when (val decided = api.decide(proposalId, approve, sessionId, question.request.id)) {
                    is ChatSettingsDecided.Saved ->
                        if (decided.proposal.id == proposalId && decided.proposal.sessionId == sessionId) load = ChatSettingsLoad.Ready(decided.proposal)
                        else {
                            problem = R.string.mexerica_chat_settings_error_failed
                            load = loadSettingProposal(api, proposalId, sessionId)
                        }
                    is ChatSettingsDecided.Refused -> {
                        problem = ChatSettingsContract.errorText(decided.error)
                        load = loadSettingProposal(api, proposalId, sessionId)
                    }
                }
            } finally {
                busy = null
            }
        }
    }

    Surface(shape = RoundedCornerShape(16.dp), color = MaterialTheme.colorScheme.surfaceContainerHigh,
        modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp).testTag("mexerica-chat-settings")) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(question.request.question, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold,
                modifier = Modifier.semantics { heading() })
            when (val current = load) {
                ChatSettingsLoad.Loading -> Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(Modifier.size(24.dp))
                }
                ChatSettingsLoad.Failed -> Text(stringResource(R.string.mexerica_chat_settings_load_failed),
                    style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error,
                    modifier = Modifier.testTag("mexerica-chat-settings-load-failed"))
                is ChatSettingsLoad.Ready -> ChatSettingsBody(current.proposal, view!!, busy, problem, ::decide)
            }
        }
    }
}

@Composable
private fun ChatSettingsBody(proposal: SettingProposal, view: ChatSettingsView, busy: Boolean?, problem: Int?, decide: (Boolean) -> Unit) {
    val label = ChatSettingsContract.settingLabel(proposal.setting)?.let { stringResource(it) } ?: proposal.label
    Text(stringResource(R.string.mexerica_chat_settings_item, label, proposal.target), style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant)
    ChatSettingsValue(stringResource(R.string.mexerica_chat_settings_before), proposal.before, emphasis = false, tag = "mexerica-chat-settings-before")
    ChatSettingsValue(stringResource(R.string.mexerica_chat_settings_after), proposal.after, emphasis = true, tag = "mexerica-chat-settings-after")
    if (view.decidable) {
        val deadline = remember(proposal.expiresAt) {
            DateFormat.getDateTimeInstance(DateFormat.SHORT, DateFormat.SHORT).format(Date.from(proposal.expiresAt))
        }
        Text(stringResource(R.string.mexerica_chat_settings_expires, deadline), style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
    problem?.let {
        Text(stringResource(it), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error,
            modifier = Modifier.testTag("mexerica-chat-settings-problem"))
    }
    val outcome = if (busy == true) R.string.mexerica_chat_settings_executing else view.outcome
    when {
        outcome != null -> Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp),
            modifier = Modifier.testTag("mexerica-chat-settings-outcome")) {
            if (busy == true || view.status == ProposalStatus.Executing) CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp)
            Text(stringResource(outcome), style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
        }
        view.decidable -> Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)) {
            OutlinedButton({ decide(false) }, enabled = busy == null, modifier = Modifier.testTag("mexerica-chat-settings-keep")) {
                Text(stringResource(R.string.mexerica_chat_settings_keep))
            }
            Button({ decide(true) }, enabled = busy == null, modifier = Modifier.testTag("mexerica-chat-settings-authorize")) {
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
