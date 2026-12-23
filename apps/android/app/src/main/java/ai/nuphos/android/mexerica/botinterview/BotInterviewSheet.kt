package ai.nuphos.android.mexerica.botinterview

import ai.nuphos.android.R
import ai.nuphos.android.ui.chat.SummaryCard
import ai.nuphos.android.ui.theme.IosText
import ai.nuphos.android.ui.theme.LocalMuted
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private const val POLL_MS = 1500L

/** Sample cases for a Bot before it works for real, in its details and for its owner only (MEP-1793). Nothing on an older server. */
@Composable
internal fun BotInterviewCard(team: String, botId: String, name: String, token: String, owner: Boolean, save: suspend (String) -> Unit) {
    if (!owner) return
    val saving by rememberUpdatedState(save)
    val model = remember(team, botId, token) { BotInterviewModel(BotInterviewApi(token, team, botId)) { saving(it) } }
    LaunchedEffect(model) { model.askOffer() }
    BotInterviewEntry(model, name)
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun BotInterviewEntry(model: BotInterviewModel, name: String) {
    var open by remember(model) { mutableStateOf(false) }
    if (!model.offered) return
    SummaryCard {
        Text(stringResource(R.string.mexerica_bot_interview_card), style = MaterialTheme.typography.titleSmall)
        Note(stringResource(R.string.mexerica_bot_interview_intro))
        OutlinedButton({ open = true }, Modifier.testTag("bot-interview-open")) { Text(stringResource(R.string.mexerica_bot_interview_open)) }
    }
    if (open) {
        ModalBottomSheet(onDismissRequest = { open = false }, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
            containerColor = MaterialTheme.colorScheme.background) {
            LaunchedEffect(model) { model.load() }
            BotInterviewContent(model, name)
        }
    }
}

@Composable
internal fun BotInterviewContent(model: BotInterviewModel, name: String) {
    LaunchedEffect(model.running) {
        while (model.running) {
            delay(POLL_MS)
            model.refresh()
        }
    }
    Column(Modifier.fillMaxWidth().navigationBarsPadding().imePadding().verticalScroll(rememberScrollState())
        .padding(horizontal = 20.dp).padding(bottom = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(stringResource(R.string.mexerica_bot_interview_title, name), style = IosText.headline,
            color = MaterialTheme.colorScheme.onSurface, modifier = Modifier.semantics { heading() })
        model.problem?.let {
            Text(stringResource(it), style = IosText.footnote, color = MaterialTheme.colorScheme.error,
                modifier = Modifier.testTag("bot-interview-problem").semantics { liveRegion = LiveRegionMode.Polite })
        }
        val list = model.list
        val shown = model.shown
        when (val page = model.page) {
            is BotInterviewModel.Page.Write -> WriteCase(model, page.draft)
            is BotInterviewModel.Page.Tried -> if (shown != null) TriedCase(model, shown)
            is BotInterviewModel.Page.Adjust -> if (shown != null) AdjustCase(model, shown)
            BotInterviewModel.Page.Cases -> when {
                list == null -> Loading(model)
                !list.supported -> {
                    Text(stringResource(R.string.mexerica_bot_interview_unsupported_title), style = IosText.body, color = MaterialTheme.colorScheme.onSurface)
                    Note(stringResource(R.string.mexerica_bot_interview_unsupported))
                }
                else -> Cases(model, list.items)
            }
        }
    }
}

@Composable
private fun Loading(model: BotInterviewModel) {
    val scope = rememberCoroutineScope()
    if (model.problem == null) CircularProgressIndicator(Modifier.padding(24.dp))
    else OutlinedButton({ scope.launch { model.load() } }) { Text(stringResource(R.string.try_again)) }
}

@Composable
private fun Cases(model: BotInterviewModel, items: List<Interview>) {
    val scope = rememberCoroutineScope()
    val locale = LocalConfiguration.current.locales[0].toLanguageTag()
    val suggesting = model.work == BotInterviewModel.Work.Suggest
    Note(stringResource(R.string.mexerica_bot_interview_intro))
    Actions {
        Button({ scope.launch { model.suggest(locale) } }, Modifier.testTag("bot-interview-suggest"), enabled = model.work == null) {
            Text(stringResource(if (suggesting) R.string.mexerica_bot_interview_suggesting else R.string.mexerica_bot_interview_suggest))
        }
        OutlinedButton({ model.go(BotInterviewModel.Page.Write(null)) }, Modifier.testTag("bot-interview-write"), enabled = model.work == null) {
            Text(stringResource(R.string.mexerica_bot_interview_write))
        }
    }
    model.drafts.forEachIndexed { index, draft ->
        CaseRow(draft.title, stringResource(R.string.mexerica_bot_interview_suggested), "bot-interview-draft:$index", model.work == null) {
            model.go(BotInterviewModel.Page.Write(draft))
        }
    }
    items.forEach { item ->
        CaseRow(item.case.title, stringResource(status(item)), "bot-interview-case:${item.id}", model.work == null) {
            model.go(BotInterviewModel.Page.Tried(item.id))
        }
    }
    Note(stringResource(R.string.mexerica_bot_interview_cost))
}

@Composable
private fun CaseRow(title: String, status: String, tag: String, enabled: Boolean, onClick: () -> Unit) {
    Column(Modifier.fillMaxWidth().clickable(enabled = enabled, role = Role.Button, onClick = onClick)
        .heightIn(min = 56.dp).padding(vertical = 8.dp).testTag(tag), verticalArrangement = Arrangement.Center) {
        Text(title, style = IosText.body, color = MaterialTheme.colorScheme.onSurface)
        Note(status)
    }
}

@Composable
private fun WriteCase(model: BotInterviewModel, draft: InterviewCase?) {
    val scope = rememberCoroutineScope()
    var prompt by remember(draft) { mutableStateOf(draft?.prompt.orEmpty()) }
    var watch by remember(draft) { mutableStateOf(draft?.watch.orEmpty()) }
    val enabled = model.work == null
    Field(R.string.mexerica_bot_interview_prompt, R.string.mexerica_bot_interview_prompt_hint, prompt, enabled, "bot-interview-prompt") { prompt = it }
    Field(R.string.mexerica_bot_interview_watch_optional, R.string.mexerica_bot_interview_watch_hint, watch, enabled, "bot-interview-watch") { watch = it }
    Note(stringResource(R.string.mexerica_bot_interview_made_up))
    Actions {
        Button({
            val asked = prompt.trim()
            scope.launch { model.start(InterviewCase(draft?.title ?: titleOf(asked), asked, watch.trim()), draft) }
        }, Modifier.testTag("bot-interview-start"), enabled = enabled && !model.running && prompt.isNotBlank()) {
            Text(stringResource(R.string.mexerica_bot_interview_start))
        }
        TextButton(model::back, enabled = enabled) { Text(stringResource(R.string.chat_back)) }
    }
}

@Composable
private fun TriedCase(model: BotInterviewModel, item: Interview) {
    val scope = rememberCoroutineScope()
    val idle = model.work == null
    val answered = item.status == InterviewStatus.Answered
    Passage(R.string.mexerica_bot_interview_prompt, item.case.prompt)
    if (item.case.watch.isNotEmpty()) Passage(R.string.mexerica_bot_interview_watch, item.case.watch)
    Column(Modifier.fillMaxWidth().background(LocalMuted.current.copy(alpha = 0.12f), RoundedCornerShape(12.dp)).padding(14.dp)
        .semantics { liveRegion = LiveRegionMode.Polite }) {
        when (item.status) {
            InterviewStatus.Running -> Note(stringResource(R.string.mexerica_bot_interview_answering))
            InterviewStatus.Failed -> Text(stringResource((item.failure ?: InterviewFailure.NoAnswer).text), style = IosText.callout, color = MaterialTheme.colorScheme.error)
            InterviewStatus.Cancelled -> Note(stringResource(R.string.mexerica_bot_interview_you_stopped))
            InterviewStatus.Answered -> Passage(R.string.mexerica_bot_interview_answer, item.answer.orEmpty())
        }
    }
    if (answered && !item.current) Note(stringResource(R.string.mexerica_bot_interview_changed))
    Actions {
        when {
            item.status == InterviewStatus.Running ->
                OutlinedButton({ scope.launch { model.cancel(item.id) } }, Modifier.testTag("bot-interview-stop"), enabled = idle) {
                    Text(stringResource(R.string.mexerica_bot_interview_stop))
                }
            answered && item.current -> {
                Button({ scope.launch { model.pass(item.id) } }, Modifier.testTag("bot-interview-pass"),
                    enabled = idle && item.verdict != InterviewVerdict.Passed) { Text(stringResource(R.string.mexerica_bot_interview_passed)) }
                OutlinedButton({ model.go(BotInterviewModel.Page.Adjust(item.id)) }, Modifier.testTag("bot-interview-adjust"),
                    enabled = idle && !model.running) { Text(stringResource(R.string.mexerica_bot_interview_adjust)) }
            }
            else -> Button({ scope.launch { model.start(item.case) } }, Modifier.testTag("bot-interview-again"), enabled = idle && !model.running) {
                Text(stringResource(R.string.mexerica_bot_interview_again))
            }
        }
        TextButton(model::back, enabled = idle) { Text(stringResource(R.string.chat_back)) }
    }
}

@Composable
private fun AdjustCase(model: BotInterviewModel, item: Interview) {
    val scope = rememberCoroutineScope()
    var note by remember(item.id) { mutableStateOf(item.note.orEmpty()) }
    val idle = model.work == null
    val proposal = model.proposal
    val changed = proposal != null && proposal.proposed != proposal.instructions
    Field(R.string.mexerica_bot_interview_note, R.string.mexerica_bot_interview_note_hint, note, idle, "bot-interview-note") { note = it }
    if (proposal != null) Passage(R.string.mexerica_bot_interview_proposal, proposal.proposed)
    Note(stringResource(R.string.mexerica_bot_interview_writes))
    Actions {
        if (changed) Button({ scope.launch { model.accept() } }, Modifier.testTag("bot-interview-accept"), enabled = idle) {
            Text(stringResource(R.string.mexerica_bot_interview_accept))
        }
        val label = when {
            model.work == BotInterviewModel.Work.Adjust -> R.string.mexerica_bot_interview_writing
            proposal != null -> R.string.mexerica_bot_interview_rewrite
            else -> R.string.mexerica_bot_interview_new_text
        }
        OutlinedButton({ scope.launch { model.adjust(item.id, note.trim()) } }, Modifier.testTag("bot-interview-propose"), enabled = idle && note.isNotBlank()) {
            Text(stringResource(label))
        }
        TextButton(model::back, enabled = idle) { Text(stringResource(R.string.chat_back)) }
    }
}

@Composable
private fun Field(label: Int, hint: Int, value: String, enabled: Boolean, tag: String, onChange: (String) -> Unit) {
    OutlinedTextField(value, { onChange(it.take(BotInterviewContract.TEXT_MAX)) }, Modifier.fillMaxWidth().testTag(tag), enabled = enabled,
        label = { Text(stringResource(label)) }, placeholder = { Text(stringResource(hint)) }, minLines = 2, maxLines = 8)
}

@Composable
private fun Passage(label: Int, text: String) {
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Note(stringResource(label))
        SelectionContainer { Text(text, style = IosText.callout, color = MaterialTheme.colorScheme.onSurface) }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Actions(content: @Composable () -> Unit) =
    FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), itemVerticalAlignment = Alignment.CenterVertically) { content() }

@Composable
private fun Note(text: String) = Text(text, style = IosText.footnote, color = LocalMuted.current)

private fun titleOf(prompt: String): String {
    val line = prompt.lineSequence().first()
    return if (line.length > 60) line.take(59).trimEnd() + "…" else line
}

private fun status(item: Interview): Int = when {
    item.status == InterviewStatus.Running -> R.string.mexerica_bot_interview_status_running
    item.status == InterviewStatus.Failed -> R.string.mexerica_bot_interview_status_failed
    item.status == InterviewStatus.Cancelled -> R.string.mexerica_bot_interview_status_stopped
    item.verdict == null -> R.string.mexerica_bot_interview_status_waiting
    item.verdict == InterviewVerdict.Improve -> R.string.mexerica_bot_interview_status_improve
    item.current -> R.string.mexerica_bot_interview_passed
    else -> R.string.mexerica_bot_interview_status_old
}
