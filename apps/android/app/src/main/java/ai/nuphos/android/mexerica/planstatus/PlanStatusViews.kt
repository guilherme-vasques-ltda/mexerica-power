package ai.nuphos.android.mexerica.planstatus

import ai.nuphos.android.R
import ai.nuphos.android.ui.chat.SummaryCard
import ai.nuphos.android.ui.theme.NuphosRadius
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** The body of a plan-progress card (MEP-775): which plan, for how long, and the answer. */
@Composable
internal fun PlanStatusActions(request: PlanStatusRequest, enabled: Boolean, decide: (PlanStatusAnswer) -> Unit) {
    val durable by produceState(System.currentTimeMillis() < request.waitUntil, request) {
        val left = request.waitUntil - System.currentTimeMillis()
        if (left > 0) withContext(Dispatchers.Default) { delay(left) }
        value = false
    }
    var picked by rememberSaveable(request.waitId) { mutableStateOf(PlanStatusAnswer.Once) }
    val answer = if (durable) picked else PlanStatusAnswer.Once
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    Column(Modifier.testTag("mexerica-plan-status:${request.toolCallId}"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(stringResource(R.string.mexerica_plan_status_view, request.planRef), style = MaterialTheme.typography.bodyMedium)
        listOfNotNull(
            request.botName,
            if (durable) stringResource(R.string.mexerica_plan_status_request_expires, planStatusDate(request.waitUntil)) else null,
        ).takeIf { it.isNotEmpty() }?.let { Text(it.joinToString(" · "), style = MaterialTheme.typography.bodySmall, color = muted) }
        val duration = stringResource(R.string.mexerica_plan_status_duration)
        Column(Modifier.selectableGroup().semantics { contentDescription = duration }) {
            DurationRow(R.string.mexerica_plan_status_once, "once", answer == PlanStatusAnswer.Once, enabled) { picked = PlanStatusAnswer.Once }
            if (durable) DurationRow(R.string.mexerica_plan_status_seven_days, "seven-days", answer == PlanStatusAnswer.SevenDays, enabled) {
                picked = PlanStatusAnswer.SevenDays
            }
        }
        if (answer == PlanStatusAnswer.SevenDays) Text(stringResource(R.string.mexerica_plan_status_expected, planStatusDate(request.sevenDaysUntil)),
            style = MaterialTheme.typography.bodySmall, color = muted, modifier = Modifier.testTag("mexerica-plan-status-expected"))
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            FilledTonalButton({ decide(PlanStatusAnswer.Deny) }, Modifier.weight(1f).heightIn(min = 48.dp).testTag("mexerica-plan-status-deny"),
                enabled = enabled, shape = NuphosRadius.button) { Text(stringResource(R.string.deny)) }
            Button({ decide(answer) }, Modifier.weight(1f).heightIn(min = 48.dp).testTag("mexerica-plan-status-confirm"),
                enabled = enabled, shape = NuphosRadius.button) { Text(stringResource(R.string.mexerica_plan_status_confirm)) }
        }
    }
}

@Composable
private fun DurationRow(label: Int, tag: String, selected: Boolean, enabled: Boolean, onPick: () -> Unit) {
    Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).selectable(selected, enabled = enabled, role = Role.RadioButton, onClick = onPick)
        .testTag("mexerica-plan-status-$tag"),
        horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
        RadioButton(selected, onClick = null, enabled = enabled)
        Text(stringResource(label), style = MaterialTheme.typography.bodyMedium)
    }
}

/** What the bot may read for a while, in its details, for its owner only. Hidden while nothing is allowed. */
@Composable
internal fun PlanStatusCard(teamId: String, botId: String, token: String, owner: Boolean) {
    if (!owner) return
    val model = remember(teamId, botId, token) { PlanStatusModel(PlanStatusApi(token), teamId, botId) }
    LaunchedEffect(model) { model.load() }
    PlanStatusRules(model)
}

@Composable
internal fun PlanStatusRules(model: PlanStatusModel) {
    if (model.rules.isEmpty()) return
    val scope = rememberCoroutineScope()
    var revoking by remember(model) { mutableStateOf<PlanStatusRule?>(null) }
    SummaryCard {
        Column(Modifier.fillMaxWidth().testTag("mexerica-plan-status-card"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(stringResource(R.string.mexerica_plan_status_title), style = MaterialTheme.typography.titleSmall)
            model.rules.forEach { rule ->
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(stringResource(R.string.mexerica_plan_status_plan, rule.planRef), style = MaterialTheme.typography.bodyMedium)
                        Text(stringResource(R.string.mexerica_plan_status_valid_until, planStatusDate(rule.expiresAt)),
                            style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    TextButton({ revoking = rule }, enabled = !model.busy, modifier = Modifier.testTag("mexerica-plan-status-revoke:${rule.id}")) {
                        Text(stringResource(R.string.mexerica_plan_status_revoke))
                    }
                }
            }
            if (model.failed) Text(stringResource(R.string.mexerica_plan_status_revoke_failed), color = MaterialTheme.colorScheme.error,
                style = MaterialTheme.typography.bodySmall, modifier = Modifier.testTag("mexerica-plan-status-problem"))
        }
    }
    revoking?.let { rule ->
        AlertDialog(
            onDismissRequest = { revoking = null },
            title = { Text(stringResource(R.string.mexerica_plan_status_revoke_title)) },
            text = { Text(stringResource(R.string.mexerica_plan_status_revoke_body)) },
            confirmButton = {
                TextButton({ revoking = null; scope.launch { model.revoke(rule) } }, modifier = Modifier.testTag("mexerica-plan-status-revoke-confirm")) {
                    Text(stringResource(R.string.mexerica_plan_status_revoke), color = MaterialTheme.colorScheme.error)
                }
            },
            dismissButton = { TextButton({ revoking = null }) { Text(stringResource(R.string.cancel)) } },
        )
    }
}
