package ai.nuphos.android.mexerica.nextprompt

import ai.nuphos.android.R
import ai.nuphos.android.ui.LocalAuthSession
import ai.nuphos.android.ui.theme.IosText
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Checkbox
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch

/** The text itself is in the empty editor. Read it with the button for TalkBack. */
@Composable
internal fun UseSuggestion(text: String, tag: String, onUse: () -> Unit) {
    val use = stringResource(R.string.mexerica_next_prompt_use)
    TextButton(
        onClick = onUse,
        contentPadding = PaddingValues(horizontal = 8.dp),
        modifier = Modifier.sizeIn(minWidth = 48.dp, minHeight = 48.dp, maxWidth = 136.dp).testTag(tag)
            .semantics { contentDescription = "$use: $text" },
    ) {
        Text(use, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/**
 * The suggested next message above the composer: Use, Dismiss and the options menu. Hiding is per device;
 * generation changes only after the server confirms, and only for whoever manages it.
 */
@Suppress("DEPRECATION")
@Composable
fun NextPromptControls(
    offer: NextPromptOffer?,
    capability: NextPromptCapability?,
    idle: Boolean,
    onAct: (NextPromptOffer, Boolean) -> Boolean,
    setGeneration: suspend (Boolean) -> Boolean,
) {
    val colors = MaterialTheme.colorScheme
    val context = LocalContext.current
    val view = LocalView.current
    val account = LocalAuthSession.current.user?.id
    val scope = rememberCoroutineScope()
    var saving by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf(false) }
    val turnedOn = stringResource(R.string.mexerica_next_prompt_turned_on)
    val turnedOff = stringResource(R.string.mexerica_next_prompt_turned_off)
    val dismissed = stringResource(R.string.mexerica_next_prompt_dismissed)
    val hidden = stringResource(R.string.mexerica_next_prompt_hidden)
    val manages = capability?.mayChangeGeneration == true

    fun generate(enabled: Boolean) {
        if (saving) return
        saving = true
        failed = false
        scope.launch {
            val done = runCatching { setGeneration(enabled) }.getOrDefault(false)
            saving = false
            failed = !done
            if (done) view.announceForAccessibility(if (enabled) turnedOn else turnedOff)
        }
    }

    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        if (offer != null) {
            Row(Modifier.fillMaxWidth().testTag("next-prompt-bar"), verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                UseSuggestion(offer.text, "composer-suggestion-chip") { onAct(offer, true) }
                Spacer(Modifier.weight(1f))
                IconButton(onClick = { if (onAct(offer, false)) view.announceForAccessibility(dismissed) },
                    modifier = Modifier.size(48.dp).testTag("next-prompt-dismiss")) {
                    Icon(painterResource(R.drawable.dock_lucide_x),
                        contentDescription = stringResource(R.string.mexerica_next_prompt_dismiss),
                        modifier = Modifier.size(16.dp), tint = colors.secondary)
                }
                NextPromptMenu(manages, capability?.generationEnabled == true, saving,
                    onHide = {
                        if (account != null) NextPromptPreference.setShows(context, account, false)
                        view.announceForAccessibility(hidden)
                    },
                    onGenerate = ::generate)
            }
        } else if (manages && !capability.generationEnabled && idle) {
            Row(Modifier.fillMaxWidth().testTag("next-prompt-off"), verticalAlignment = Alignment.CenterVertically) {
                Text(stringResource(R.string.mexerica_next_prompt_off), style = IosText.footnote,
                    color = colors.secondary, modifier = Modifier.weight(1f))
                TextButton(onClick = { generate(true) }, enabled = !saving, modifier = Modifier.testTag("next-prompt-turn-on")) {
                    Text(stringResource(if (saving) R.string.mexerica_next_prompt_saving else R.string.mexerica_next_prompt_turn_on))
                }
            }
        }
        if (failed) Text(stringResource(R.string.mexerica_next_prompt_failed), style = IosText.footnote,
            color = colors.error, modifier = Modifier.testTag("next-prompt-error"))
    }
}

@Composable
private fun NextPromptMenu(
    manages: Boolean, generating: Boolean, saving: Boolean, onHide: () -> Unit, onGenerate: (Boolean) -> Unit,
) {
    var open by remember { mutableStateOf(false) }
    val hint = MaterialTheme.colorScheme.onSurfaceVariant
    Box {
        IconButton(onClick = { open = true }, modifier = Modifier.size(48.dp).testTag("next-prompt-options")) {
            Icon(painterResource(R.drawable.bot_access_sliders),
                contentDescription = stringResource(R.string.mexerica_next_prompt_options),
                modifier = Modifier.size(16.dp), tint = MaterialTheme.colorScheme.secondary)
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }, modifier = Modifier.widthIn(max = 300.dp)) {
            DropdownMenuItem(
                text = { Text(stringResource(R.string.mexerica_next_prompt_show_here)) },
                trailingIcon = { Checkbox(checked = true, onCheckedChange = null) },
                onClick = { open = false; onHide() },
                modifier = Modifier.testTag("next-prompt-show-here"),
            )
            if (manages) DropdownMenuItem(
                text = { Text(stringResource(if (saving) R.string.mexerica_next_prompt_saving else R.string.mexerica_next_prompt_generate_here)) },
                trailingIcon = { Switch(checked = generating, onCheckedChange = null, enabled = !saving) },
                enabled = !saving,
                onClick = { onGenerate(!generating) },
                modifier = Modifier.testTag("next-prompt-generate-here"),
            )
            Text(stringResource(R.string.mexerica_next_prompt_hide_hint), style = IosText.footnote, color = hint,
                modifier = Modifier.padding(horizontal = 12.dp, vertical = 4.dp))
            if (manages) Text(stringResource(R.string.mexerica_next_prompt_off_hint), style = IosText.footnote, color = hint,
                modifier = Modifier.padding(horizontal = 12.dp, vertical = 4.dp))
        }
    }
}

/** Settings -> Conversations: show or hide the suggestion on this device, for the signed-in account. */
@Composable
fun NextPromptSetting() {
    val context = LocalContext.current
    val account = LocalAuthSession.current.user?.id ?: return
    val label = stringResource(R.string.mexerica_next_prompt_setting)
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(stringResource(R.string.composer_suggested_next), modifier = Modifier.semantics { heading() })
            Text(label, style = MaterialTheme.typography.bodySmall)
            Text(stringResource(R.string.mexerica_next_prompt_hide_hint), style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(stringResource(R.string.mexerica_replies_space_hint), style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Switch(checked = NextPromptPreference.shows(context, account),
            onCheckedChange = { NextPromptPreference.setShows(context, account, it) },
            modifier = Modifier.testTag("mexerica-next-prompt-setting").semantics { contentDescription = label })
    }
}
