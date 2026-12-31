package ai.nuphos.android.mexerica.berga.notices

import ai.nuphos.android.R
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private data class Opened(val watch: Watch, val source: JsonValue)

private data class Watch(
    val account: String, val message: String, val version: String, val mode: String,
    val state: String, val reference: String?, val deadline: String, val address: String,
    val nextCheck: String?, val lastCheck: String?, val decisionNeedsReview: Boolean,
) {
    companion object {
        fun parse(item: JsonValue): Watch? {
            val account = item["accountId"]?.stringValue ?: return null
            val message = item["messageId"]?.stringValue ?: return null
            val version = item["version"]?.stringValue ?: return null
            val mode = item["mode"]?.stringValue ?: return null
            val state = item["state"]?.stringValue ?: return null
            val due = item["dueAt"]?.stringValue ?: return null
            val zone = item["timeZone"]?.stringValue ?: return null
            fun local(instant: String) = runCatching {
                DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.SHORT)
                    .withZone(ZoneId.of(zone)).format(Instant.parse(instant))
            }.getOrDefault(instant)
            return Watch(
                account, message, version, mode, state, item["reference"]?.stringValue,
                "${local(due)} · $zone", item["address"]?.stringValue.orEmpty(),
                item["nextAt"]?.stringValue?.let(::local),
                item["checkedAt"]?.stringValue?.let(::local),
                item["decisionNeedsReview"]?.boolValue == true,
            )
        }
    }
}

/** One private list across clients. The email reader and confirmation form are on Desktop. */
@Composable
internal fun BergaFollowUps(token: String, teamId: String) {
    key(token, teamId) { FollowUpContent(token, teamId) }
}

@Composable
private fun FollowUpContent(token: String, teamId: String) {
    val scope = rememberCoroutineScope()
    val base = "mexerica-mail/v1/$teamId"
    var supported by remember(token, teamId) { mutableStateOf(false) }
    var rows by remember(token, teamId) { mutableStateOf<List<Watch>>(emptyList()) }
    var failed by remember(token, teamId) { mutableStateOf(false) }
    var saving by remember(token, teamId) { mutableStateOf(false) }
    var writeFailed by remember(token, teamId) { mutableStateOf(false) }
    var emailNotices by remember { mutableStateOf(true) }
    var detailBusy by remember { mutableStateOf(false) }
    var generation by remember { mutableStateOf(0) }
    var source by remember(token, teamId) { mutableStateOf<Opened?>(null) }

    suspend fun call(method: String, suffix: String, body: JsonValue? = null) =
        requireNotNull(JsonValue.parse(AgentChatApi.send(method, "$base/$suffix", token, body = body)))

    suspend fun refresh() {
        if (saving) return
        val expected = generation
        try {
            val state = call("GET", "state")
            if (expected != generation) return
            supported = state["active"]?.boolValue == true && state["mail"]?.get("managedFollowUps")?.boolValue == true
            if (!supported) { rows = emptyList(); source = null; failed = false; return }
            val answer = call("POST", "follow-ups", JsonValue.obj("action" to JsonValue.Str("list")))
            if (expected != generation) return
            emailNotices = answer["emailNotices"]?.boolValue != false
            rows = answer["items"]?.arrayValue?.mapNotNull(Watch::parse).orEmpty()
            if (rows.none { it.version == source?.watch?.version && it.account == source?.watch?.account && it.state != "paused" }) source = null
            failed = false
        } catch (error: CancellationException) {
            throw error
        } catch (error: Exception) {
            if (expected != generation) return
            rows = emptyList()
            source = null
            if ((error as? AgentChatApi.Conflict.Other)?.status in setOf(403, 404, 409)) {
                supported = false
                failed = false
            } else failed = true
        }
    }

    fun change(watch: Watch, action: String) {
        if (saving) return
        saving = true
        generation++
        writeFailed = false
        detailBusy = false
        scope.launch {
            val body = mutableMapOf(
                "action" to JsonValue.Str(action), "accountId" to JsonValue.Str(watch.account),
                "messageId" to JsonValue.Str(watch.message), "version" to JsonValue.Str(watch.version),
            )
            if (action == "snooze") body["until"] = JsonValue.Str(Instant.ofEpochMilli(System.currentTimeMillis() + 3_600_000).toString())
            try {
                val result = call("POST", "follow-ups", JsonValue.Obj(body))
                if (action == "detail") {
                    detailBusy = result["busy"]?.boolValue == true
                    source = result["source"]?.let { Opened(watch, it) }
                }
            } catch (error: CancellationException) {
                throw error
            } catch (_: Exception) {
                writeFailed = true
            } finally {
                saving = false
            }
            refresh()
        }
    }

    LaunchedEffect(token, teamId) {
        while (true) {
            refresh()
            delay(60_000)
        }
    }

    if (!supported && !failed) return
    Text(stringResource(R.string.berga_email_commitments), style = MaterialTheme.typography.titleSmall)
    if (failed) {
        Text(stringResource(R.string.mexerica_notices_load_failed), style = MaterialTheme.typography.bodySmall)
        TextButton(onClick = { scope.launch { refresh() } }) { Text(stringResource(R.string.try_again)) }
    } else if (!emailNotices) Text(stringResource(R.string.berga_enable_email_notices), style = MaterialTheme.typography.bodySmall)
    else if (rows.isEmpty()) Text(stringResource(R.string.berga_no_email_follow_ups), style = MaterialTheme.typography.bodySmall)
    if (detailBusy) Text(stringResource(R.string.berga_follow_up_busy), style = MaterialTheme.typography.bodySmall)
    if (writeFailed) Text(stringResource(R.string.mexerica_notices_save_failed), style = MaterialTheme.typography.bodySmall)
    source?.let { opened ->
        val message = opened.source
        AlertDialog(
            onDismissRequest = { source = null },
            title = { Text(message["subject"]?.stringValue.orEmpty()) },
            text = { Text(message["text"]?.stringValue.orEmpty(), Modifier.verticalScroll(rememberScrollState())) },
            confirmButton = { TextButton(onClick = { source = null }) { Text(stringResource(R.string.shell_close)) } },
        )
    }
    rows.forEach { watch -> WatchRow(watch, saving) { change(watch, it) } }
}

@Composable
private fun WatchRow(watch: Watch, saving: Boolean, change: (String) -> Unit) {
    val title = stringResource(when (watch.mode) {
        "mine" -> R.string.berga_your_reply
        "approval" -> R.string.berga_waiting_for_approval
        else -> R.string.berga_waiting_for_response
    })
    val status = when (watch.state) {
        "paused" -> R.string.berga_follow_up_paused
        "unavailable" -> R.string.berga_follow_up_unavailable
        "review" -> R.string.berga_follow_up_review
        "scheduled" -> R.string.berga_follow_up_scheduled
        else -> null
    }
    Surface(shape = MaterialTheme.shapes.medium, color = MaterialTheme.colorScheme.surfaceContainer,
        modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(start = 12.dp, end = 12.dp, top = 8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(watch.reference?.let { "$title · \u202a#$it\u202c" } ?: title, style = MaterialTheme.typography.bodyMedium)
            Text(watch.address, style = MaterialTheme.typography.bodySmall)
            Text(watch.deadline, style = MaterialTheme.typography.bodySmall)
            if (watch.decisionNeedsReview) Text(stringResource(R.string.berga_check_deadline), style = MaterialTheme.typography.bodySmall)
            if (watch.state == "scheduled") watch.nextCheck?.let {
                Text(stringResource(R.string.berga_next_check) + " · " + it, style = MaterialTheme.typography.bodySmall)
            }
            watch.lastCheck?.let {
                Text(stringResource(R.string.berga_last_check) + " · " + it, style = MaterialTheme.typography.bodySmall)
            }
            status?.let { Text(stringResource(it), style = MaterialTheme.typography.bodySmall) }
            FlowRow {
                if (watch.state != "paused") TextButton(enabled = !saving, onClick = { change("detail") },
                    modifier = Modifier.heightIn(min = 48.dp)) { Text(stringResource(R.string.mexerica_home_section_open)) }
                if (watch.state == "unavailable") TextButton(enabled = !saving, onClick = { change("retry") },
                    modifier = Modifier.heightIn(min = 48.dp)) { Text(stringResource(R.string.try_again)) }
                if (watch.state in setOf("pending", "review")) TextButton(enabled = !saving, onClick = { change("snooze") },
                    modifier = Modifier.heightIn(min = 48.dp)) { Text(stringResource(R.string.chats_question_snooze) + " · " + stringResource(R.string.chats_question_snooze_hour)) }
                TextButton(enabled = !saving, onClick = { change("dismiss") },
                    modifier = Modifier.heightIn(min = 48.dp)) { Text(stringResource(R.string.mexerica_notices_dismiss)) }
            }
        }
    }
}
