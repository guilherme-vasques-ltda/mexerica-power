package ai.nuphos.android.mexerica.nextprompt

import ai.nuphos.android.R
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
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
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch

@Composable
internal fun ReplyPreferencesEditor(
    saved: ReplyPreferences,
    models: List<ReplyModel>,
    decisionModels: List<ReplyModel> = emptyList(),
    save: suspend (ReplyPreferences) -> ReplySaveResult,
) {
    // Scoped to the account and team by the caller. A settings refresh must not replace an open edit.
    var draft by remember { mutableStateOf<String?>(null) }
    val prompt = draft ?: saved.prompt
    val overLimit = prompt.length > ReplyPreferences.MAX_PROMPT_LENGTH
    var saving by remember { mutableStateOf(false) }
    var savingPrompt by remember { mutableStateOf(false) }
    var invalid by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val hint = MaterialTheme.colorScheme.onSurfaceVariant
    val styleLabel = stringResource(R.string.mexerica_replies_style)

    fun persist(value: ReplyPreferences, instructions: Boolean = false) {
        if (saving) return
        saving = true
        savingPrompt = instructions
        failed = false
        scope.launch {
            try {
                when (save(value)) {
                    ReplySaveResult.Saved -> if (instructions) {
                        draft = null
                        invalid = false
                    }
                    ReplySaveResult.InvalidInstructions -> invalid = true
                    ReplySaveResult.Failed -> failed = true
                }
            } finally {
                saving = false
                savingPrompt = false
            }
        }
    }

    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        val legacy = saved.decision == null
        ReplyPicker(
            title = stringResource(if (legacy) R.string.composer_model else R.string.mexerica_replies_text_model),
            value = saved.selection?.let { ReplyDecision.Model(it) } ?: ReplyDecision.Chat,
            models = models, saving = saving, legacy = legacy,
        ) { persist(saved.copy(selection = (it as? ReplyDecision.Model)?.selection)) }
        if (saved.decision != null) {
            ReplyPicker(
                title = stringResource(R.string.mexerica_replies_decision_model),
                value = saved.decision, models = (models + decisionModels).distinctBy { it.selection },
                saving = saving, decision = true,
            ) { persist(saved.copy(decision = it)) }
            Text(stringResource(R.string.mexerica_replies_model_hint), style = MaterialTheme.typography.bodySmall, color = hint)
        }
        OutlinedTextField(
            value = prompt,
            onValueChange = {
                // Keep a long paste editable. The counter shows how much to remove before saving.
                draft = it.takeUnless { text -> text == saved.prompt }
                invalid = false
            },
            label = { Text(stringResource(R.string.chat_bot_edit_instructions)) },
            supportingText = {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (invalid) Text(stringResource(R.string.mexerica_replies_invalid_instructions),
                        Modifier.weight(1f).testTag("reply-invalid-instructions"))
                    else Text(stringResource(R.string.mexerica_replies_default), Modifier.weight(1f), color = hint)
                    Text("${prompt.length} / ${ReplyPreferences.MAX_PROMPT_LENGTH}", modifier = Modifier.testTag("reply-count"))
                }
            },
            isError = invalid || overLimit,
            enabled = !savingPrompt, minLines = 2, maxLines = 5,
            modifier = Modifier.fillMaxWidth().testTag("reply-instructions"),
        )
        if (prompt != saved.prompt) Row(Modifier.align(Alignment.End), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            TextButton(
                modifier = Modifier.testTag("reply-cancel"), enabled = !saving,
                onClick = { draft = null; invalid = false; failed = false },
            ) { Text(stringResource(R.string.cancel)) }
            Button(
                modifier = Modifier.testTag("reply-save"),
                enabled = !saving && !invalid && !overLimit,
                onClick = { persist(saved.copy(prompt = prompt.trim()), instructions = true) },
            ) {
                Text(stringResource(if (savingPrompt) R.string.mexerica_next_prompt_saving else R.string.chat_save))
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(styleLabel)
                Text(stringResource(R.string.mexerica_replies_style_hint), style = MaterialTheme.typography.bodySmall, color = hint)
            }
            Switch(checked = saved.personalize, enabled = !saving, onCheckedChange = { persist(saved.copy(personalize = it)) },
                modifier = Modifier.testTag("reply-style").semantics { contentDescription = styleLabel })
        }
        if (failed) Text(stringResource(R.string.mexerica_replies_failed), color = MaterialTheme.colorScheme.error,
            style = MaterialTheme.typography.bodySmall)
    }
}

@Composable
private fun ReplyPicker(
    title: String,
    value: ReplyDecision,
    models: List<ReplyModel>,
    saving: Boolean,
    legacy: Boolean = false,
    decision: Boolean = false,
    onChoose: (ReplyDecision) -> Unit,
) {
    var menu by remember { mutableStateOf(false) }
    var confirm by remember(value, models) { mutableStateOf<ReplyModel?>(null) }
    val chat = stringResource(if (legacy) R.string.mexerica_look_automatic else R.string.mexerica_replies_same_chat)
    val off = stringResource(R.string.mexerica_replies_no_check)
    val label = when (value) {
        ReplyDecision.Chat -> chat
        ReplyDecision.Off -> off
        is ReplyDecision.Model -> models.find { it.selection == value.selection }?.label
            ?: stringResource(R.string.mexerica_replies_model_missing)
    }
    fun choose(next: ReplyDecision) {
        menu = false
        if (!saving && next != value) onChoose(next)
    }
    Box {
        Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable(enabled = !saving) { menu = true }
            .testTag(if (decision) "reply-decision" else "reply-model"), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(title)
                Text(label, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Icon(painterResource(R.drawable.home_toolbar_chevron_down), contentDescription = null,
                modifier = Modifier.size(18.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
            if (decision) DropdownMenuItem(text = { Text(off) }, onClick = { choose(ReplyDecision.Off) })
            DropdownMenuItem(text = { Text(chat) }, onClick = { choose(ReplyDecision.Chat) })
            models.forEach { model ->
                DropdownMenuItem(text = { Text(model.label) }, onClick = {
                    menu = false
                    val next = ReplyDecision.Model(model.selection)
                    if (legacy) choose(next) else if (value != next) confirm = model
                })
            }
        }
    }
    confirm?.let { model ->
        AlertDialog(
            onDismissRequest = { confirm = null },
            title = { Text(model.label) },
            text = { Text(stringResource(R.string.mexerica_replies_confirm_model)) },
            confirmButton = {
                TextButton(modifier = Modifier.testTag("reply-confirm-model"), onClick = {
                    confirm = null
                    choose(ReplyDecision.Model(model.selection))
                }) { Text(stringResource(R.string.chat_save)) }
            },
            dismissButton = {
                TextButton(modifier = Modifier.testTag("reply-cancel-model"), onClick = { confirm = null }) {
                    Text(stringResource(R.string.cancel))
                }
            },
        )
    }
}
