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
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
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
    save: suspend (ReplyPreferences) -> Boolean,
) {
    var draft by remember(saved) { mutableStateOf(saved) }
    var menu by remember { mutableStateOf(false) }
    var saving by remember { mutableStateOf(false) }
    var failed by remember(saved) { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val hint = MaterialTheme.colorScheme.onSurfaceVariant
    val automatic = stringResource(R.string.mexerica_look_automatic)
    val selected = models.find { it.selection == draft.selection }
    val unavailable = draft.selection != null && selected == null
    val styleLabel = stringResource(R.string.mexerica_replies_style)
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Box {
            Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable(enabled = !saving) { menu = true }
                .testTag("reply-model"), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(stringResource(R.string.composer_model))
                    Text(if (unavailable) stringResource(R.string.mexerica_replies_model_missing) else selected?.label ?: automatic,
                        style = MaterialTheme.typography.bodySmall, color = hint)
                }
                Icon(painterResource(R.drawable.home_toolbar_chevron_down), contentDescription = null,
                    modifier = Modifier.size(18.dp), tint = hint)
            }
            DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                DropdownMenuItem(text = { Text(automatic) }, onClick = {
                    menu = false
                    draft = draft.copy(selection = null)
                })
                models.forEach { model ->
                    DropdownMenuItem(text = { Text(model.label) }, onClick = {
                        menu = false
                        draft = draft.copy(selection = model.selection)
                    })
                }
            }
        }
        OutlinedTextField(
            value = draft.prompt,
            onValueChange = { if (it.length <= ReplyPreferences.MAX_PROMPT_LENGTH) draft = draft.copy(prompt = it) },
            label = { Text(stringResource(R.string.chat_bot_edit_instructions)) },
            supportingText = { Text(stringResource(R.string.mexerica_replies_default)) },
            enabled = !saving, minLines = 2, maxLines = 5,
            modifier = Modifier.fillMaxWidth().testTag("reply-instructions"),
        )
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(styleLabel)
                Text(stringResource(R.string.mexerica_replies_style_hint), style = MaterialTheme.typography.bodySmall, color = hint)
            }
            Switch(checked = draft.personalize, enabled = !saving, onCheckedChange = { draft = draft.copy(personalize = it) },
                modifier = Modifier.testTag("reply-style").semantics { contentDescription = styleLabel })
        }
        if (failed) Text(stringResource(R.string.mexerica_replies_failed), color = MaterialTheme.colorScheme.error,
            style = MaterialTheme.typography.bodySmall)
        if (draft != saved) Button(
            modifier = Modifier.align(Alignment.End).testTag("reply-save"),
            enabled = !saving && !unavailable,
            onClick = {
                saving = true
                failed = false
                scope.launch {
                    val value = draft.copy(prompt = draft.prompt.trim())
                    failed = !save(value)
                    if (!failed) draft = value
                    saving = false
                }
            },
        ) {
            Text(stringResource(if (saving) R.string.mexerica_next_prompt_saving else R.string.chat_save))
        }
    }
}
