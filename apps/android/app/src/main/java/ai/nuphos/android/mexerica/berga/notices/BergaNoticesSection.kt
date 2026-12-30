package ai.nuphos.android.mexerica.berga.notices

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.whatsapp.SwitchRow
import ai.nuphos.android.session.returnTime
import ai.nuphos.android.ui.theme.LocalAttention
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** The Tower's private notices: answer, dismiss, what waits for the summary and what Berga learned. */
@Composable
internal fun BergaNoticesSection(
    model: BergaNoticesModel,
    header: @Composable (title: String, count: Int) -> Unit,
    followUps: @Composable () -> Unit = {},
    openSession: (String) -> Unit,
) {
    val scope = rememberCoroutineScope()
    val act = { change: suspend () -> Unit -> scope.launch { change() }; Unit }
    // Leaving the page must not cancel the note that the summary was opened.
    val open = { notice: BergaNotice, sessionId: String ->
        scope.launch { withContext(NonCancellable) { model.opened(notice) } }
        openSession(sessionId)
    }

    if (model.loadFailed) NoticeCard {
        Message(stringResource(R.string.mexerica_notices_load_failed), stringResource(R.string.try_again), "berga-notices-retry") {
            act { model.refresh() }
        }
    }
    model.agendaDraft?.let { MeetingAgendaEditor(it, model, act) }
    val notices = model.notices ?: return
    val title = stringResource(R.string.mexerica_notices_title)

    if (notices.items.isNotEmpty()) header(title, notices.items.size)
    model.created?.let { rule ->
        NoticeCard {
            Message("${stringResource(R.string.mexerica_notices_learned_now)}\n${subject(rule)}: ${effect(rule.answer)}",
                stringResource(R.string.mexerica_notices_undo), "berga-rule-created", enabled = !model.saving) { act { model.undo(rule) } }
        }
    }
    model.failure?.let { failure ->
        Text(
            stringResource(if (failure == BergaNoticesModel.Failure.RulesFull) R.string.mexerica_notices_rules_full else R.string.mexerica_notices_save_failed),
            Modifier.padding(horizontal = 4.dp).testTag("berga-notices-failure").semantics { liveRegion = LiveRegionMode.Polite },
            style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error,
        )
    }
    notices.items.forEach { NoticeRow(it, it.answers, model, act, open) }
    followUps()
    if (notices.later.isNotEmpty()) Kept(notices.later, model, act, open)
    // The summary on screen already offers it.
    notices.pace?.takeIf { notices.items.none { item -> item.offersDaily } }?.let { DailySwitch(it, model, act) }
    notices.learned?.let { Learned(it, model, header, act) }
}

@Composable
private fun NoticeRow(
    notice: BergaNotice,
    answers: List<NoticeAnswer>,
    model: BergaNoticesModel,
    act: (suspend () -> Unit) -> Unit,
    open: (BergaNotice, String) -> Unit,
) = NoticeCard {
    val urgent = stringResource(R.string.mexerica_notices_urgent)
    Row(verticalAlignment = Alignment.Top) {
        if (notice.urgent) Box(Modifier.padding(top = 20.dp, end = 10.dp).size(8.dp).clip(CircleShape)
            .background(LocalAttention.current).semantics { contentDescription = urgent })
        Column(Modifier.weight(1f).padding(top = 12.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(notice.title, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
            if (notice.detail.isNotEmpty()) Secondary(notice.detail)
            notice.at?.let { Secondary(returnTime(it)) }
        }
        IconButton(onClick = { act { model.dismiss(notice) } }, enabled = !model.saving, modifier = Modifier.testTag("berga-dismiss:${notice.id}")) {
            Icon(Icons.Outlined.Close, stringResource(R.string.mexerica_notices_dismiss), Modifier.size(18.dp))
        }
    }
    // The buttons' own padding, so their words line up with the title.
    FlowRow(Modifier.offset(x = (-12).dp)) {
        notice.meetingAgenda?.let { offer ->
            TextButton(onClick = { act { model.openAgenda(offer) } }, enabled = !model.saving,
                modifier = Modifier.testTag("berga-meeting-agenda")) { Text(offer.label) }
        }
        notice.sessionId?.let { sessionId ->
            TextButton(onClick = { open(notice, sessionId) }) { Text(stringResource(R.string.mexerica_open)) }
        }
        if (notice.offersDaily) TextButton(
            onClick = { act { model.keepDaily(true) } },
            enabled = !model.saving,
            modifier = Modifier.testTag("berga-keep-daily"),
        ) { Text(stringResource(R.string.mexerica_notices_keep_daily)) }
        answers.forEach { answer ->
            val twice = stringResource(R.string.mexerica_notices_twice, effect(answer))
            TextButton(
                onClick = { act { model.answer(notice, answer) } },
                enabled = !model.saving,
                modifier = Modifier.testTag("berga-answer:${answer.raw}:${notice.id}").semantics { stateDescription = twice },
            ) { Text(label(answer), color = MaterialTheme.colorScheme.onSurfaceVariant) }
        }
    }
}

@Composable
private fun DailySwitch(pace: SummaryPace, model: BergaNoticesModel, act: (suspend () -> Unit) -> Unit) = NoticeCard {
    val help = if (pace.everyDays > 1) stringResource(R.string.mexerica_notices_pace, pace.everyDays)
        else stringResource(R.string.mexerica_notices_keep_daily_help)
    Column(Modifier.padding(top = 8.dp, bottom = 8.dp, end = 10.dp)) {
        SwitchRow(stringResource(R.string.mexerica_notices_keep_daily), help, pace.daily, !model.saving, "berga-daily-switch") { on ->
            act { model.keepDaily(on) }
        }
    }
}

@Composable
private fun Kept(
    later: List<BergaNotice>,
    model: BergaNoticesModel,
    act: (suspend () -> Unit) -> Unit,
    open: (BergaNotice, String) -> Unit,
) {
    var shown by remember { mutableStateOf(false) }
    TextButton(onClick = { shown = !shown }, modifier = Modifier.heightIn(min = 48.dp).testTag("berga-kept")) {
        Text("${stringResource(R.string.mexerica_notices_kept)} · ${later.size}  ${if (shown) "−" else "+"}")
    }
    // Already kept for later: what is left to say is the opposite.
    if (shown) later.forEach { NoticeRow(it, it.answers - NoticeAnswer.Later, model, act, open) }
}

@Composable
private fun Learned(
    rules: List<LearnedRule>,
    model: BergaNoticesModel,
    header: @Composable (String, Int) -> Unit,
    act: (suspend () -> Unit) -> Unit,
) {
    header(stringResource(R.string.mexerica_notices_learned), rules.size)
    NoticeCard {
        Column(Modifier.padding(vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Secondary(stringResource(R.string.mexerica_notices_learned_help))
            if (rules.isEmpty()) Secondary(stringResource(R.string.mexerica_notices_learned_none))
            rules.forEach { rule ->
                val undo = "${stringResource(R.string.mexerica_notices_undo)}: ${subject(rule)}"
                Row(Modifier.heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(subject(rule), style = MaterialTheme.typography.bodyMedium)
                        Secondary(effect(rule.answer) +
                            if (rule.silenced > 0) " · ${stringResource(R.string.mexerica_notices_held, rule.silenced)}" else "")
                    }
                    TextButton(onClick = { act { model.undo(rule) } }, enabled = !model.saving,
                        modifier = Modifier.testTag("berga-undo:${rule.id}").semantics { contentDescription = undo }) {
                        Text(stringResource(R.string.mexerica_notices_undo))
                    }
                }
            }
        }
    }
}

@Composable
private fun NoticeCard(content: @Composable ColumnScope.() -> Unit) = Surface(
    shape = RoundedCornerShape(14.dp),
    color = MaterialTheme.colorScheme.surfaceContainer,
    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
) { Column(Modifier.fillMaxWidth().padding(start = 14.dp, end = 4.dp), content = content) }

@Composable
private fun Message(text: String, action: String, tag: String, enabled: Boolean = true, onClick: () -> Unit) =
    Row(Modifier.testTag(tag), verticalAlignment = Alignment.CenterVertically) {
        Text(text, Modifier.weight(1f).padding(vertical = 12.dp).semantics { liveRegion = LiveRegionMode.Polite },
            style = MaterialTheme.typography.bodySmall)
        TextButton(onClick = onClick, enabled = enabled, modifier = Modifier.testTag("$tag-action")) { Text(action) }
    }

@Composable
private fun Secondary(text: String) =
    Text(text, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)

@Composable
private fun label(answer: NoticeAnswer) = stringResource(when (answer) {
    NoticeAnswer.Earlier -> R.string.mexerica_notices_sooner
    NoticeAnswer.Later -> R.string.mexerica_notices_later
    NoticeAnswer.Never -> R.string.mexerica_notices_not_needed
})

@Composable
private fun effect(answer: NoticeAnswer) = stringResource(when (answer) {
    NoticeAnswer.Earlier -> R.string.mexerica_notices_effect_sooner
    NoticeAnswer.Later -> R.string.mexerica_notices_effect_later
    NoticeAnswer.Never -> R.string.mexerica_notices_effect_never
})

@Composable
private fun subject(rule: LearnedRule): String {
    val kind = stringResource(when (rule.kind) {
        LearnedRule.Kind.Mail -> R.string.mexerica_notices_mail
        LearnedRule.Kind.Meeting -> R.string.mexerica_notices_meetings
        LearnedRule.Kind.PullUnblocked -> R.string.mexerica_notices_pull
    })
    return rule.name?.takeIf { rule.kind != LearnedRule.Kind.PullUnblocked }?.let { "$kind · $it" } ?: kind
}
