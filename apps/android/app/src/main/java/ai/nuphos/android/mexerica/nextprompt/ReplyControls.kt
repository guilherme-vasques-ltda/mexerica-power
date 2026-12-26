package ai.nuphos.android.mexerica.nextprompt

import ai.nuphos.android.R
import ai.nuphos.android.ui.LocalAuthSession
import ai.nuphos.android.ui.theme.IosText
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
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
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch

/** The suggested next message's place when a Bot wrote: up to three replies, each one only filling the field. */
@Suppress("DEPRECATION")
@Composable
fun ReplyControls(offer: ReplyOffer, onUse: (String) -> Boolean, onDismiss: () -> Unit, setEnabled: suspend (Boolean) -> Boolean) {
    val first = offer.options.firstOrNull() ?: return
    val colors = MaterialTheme.colorScheme
    val view = LocalView.current
    val scope = rememberCoroutineScope()
    var open by remember { mutableStateOf(false) }
    var saving by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf(false) }
    val dismissed = stringResource(R.string.mexerica_next_prompt_dismissed)
    val off = stringResource(R.string.mexerica_replies_off)

    fun turnOff() {
        if (saving) return
        saving = true
        failed = false
        scope.launch {
            val done = setEnabled(false)
            saving = false
            failed = !done
            if (done) view.announceForAccessibility(off)
        }
    }

    Column(Modifier.fillMaxWidth().testTag("reply-suggestions"), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            UseSuggestion(first, "reply-option-0") { onUse(first) }
            // Only the alternatives scroll. Keep Use, dismiss and settings reachable on small screens.
            key(offer.messageId, offer.revision) {
                Row(Modifier.weight(1f).horizontalScroll(rememberScrollState())) {
                    for (index in 1 until offer.options.size) {
                        val text = offer.options[index]
                        TextButton(
                            onClick = { onUse(text) },
                            contentPadding = PaddingValues(horizontal = 8.dp),
                            modifier = Modifier.sizeIn(minWidth = 48.dp, minHeight = 48.dp).testTag("reply-option-$index"),
                        ) {
                            Text(text, style = IosText.footnote, color = colors.onSurfaceVariant, maxLines = 1)
                        }
                    }
                }
            }
            IconButton(onClick = { onDismiss(); view.announceForAccessibility(dismissed) },
                modifier = Modifier.size(48.dp).testTag("reply-dismiss")) {
                Icon(painterResource(R.drawable.dock_lucide_x), stringResource(R.string.mexerica_next_prompt_dismiss),
                    Modifier.size(16.dp), tint = colors.secondary)
            }
            Box {
                IconButton(onClick = { open = true }, modifier = Modifier.size(48.dp).testTag("reply-options")) {
                    Icon(painterResource(R.drawable.bot_access_sliders), stringResource(R.string.mexerica_next_prompt_options),
                        Modifier.size(16.dp), tint = colors.secondary)
                }
                DropdownMenu(expanded = open, onDismissRequest = { open = false }, modifier = Modifier.widthIn(max = 300.dp)) {
                    DropdownMenuItem(
                        text = { Text(stringResource(if (saving) R.string.mexerica_next_prompt_saving else R.string.mexerica_replies_toggle)) },
                        trailingIcon = { Switch(checked = true, onCheckedChange = null, enabled = !saving) },
                        enabled = !saving,
                        onClick = ::turnOff,
                        modifier = Modifier.testTag("reply-turn-off"),
                    )
                    Text(stringResource(R.string.mexerica_replies_hint), style = IosText.footnote, color = colors.onSurfaceVariant,
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 4.dp))
                }
            }
        }
        if (failed) Text(stringResource(R.string.mexerica_replies_failed), style = IosText.footnote, color = colors.error,
            modifier = Modifier.testTag("reply-error"))
    }
}

/** Settings -> Conversations: hide the extra options until the server supports them. */
@Composable
fun ReplySuggestionsSetting(teamId: String?, teamName: String? = null) {
    if (teamId == null) return
    val auth = LocalAuthSession.current
    val account = auth.user?.id ?: return
    val token = auth.token ?: return
    val api = remember(token) { ReplySuggestionsApi(token) }
    LaunchedEffect(account, teamId, api) { ReplySuggestions.load(account, teamId, api) }
    val current = ReplySuggestions.of(account, teamId) ?: return
    key(account, teamId) {
        ReplySuggestionsRow(current, NextPromptPreference.shows(LocalContext.current, account)) { ReplySuggestions.set(account, it, api) }
        if (current.enabled && current.preferences != null) {
            val team = if (teamName.isNullOrBlank()) stringResource(R.string.profile_workspace_current)
                else stringResource(R.string.chat_memory_team_label, teamName)
            Text(team, style = MaterialTheme.typography.titleSmall,
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp).semantics { heading() })
            ReplyPreferencesEditor(current.preferences, current.models, current.decisionModels) {
                ReplySuggestions.configure(account, teamId, it, api)
            }
        }
    }
}

@Composable
internal fun ReplySuggestionsRow(current: ReplySwitch, shown: Boolean, save: suspend (Boolean) -> Boolean) {
    val colors = MaterialTheme.colorScheme
    val scope = rememberCoroutineScope()
    var saving by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf(false) }
    val label = stringResource(R.string.mexerica_replies_setting)
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(stringResource(R.string.mexerica_replies_title), modifier = Modifier.semantics { heading() })
            Text(label, style = MaterialTheme.typography.bodySmall)
            Text(stringResource(R.string.mexerica_replies_hint), style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant)
            val note = when {
                current.ai == ReplyAi.Missing -> R.string.mexerica_replies_missing
                current.ai == ReplyAi.Unsupported -> R.string.mexerica_replies_unsupported
                current.enabled && !shown -> R.string.mexerica_replies_hidden
                else -> null
            }
            if (note != null) Text(stringResource(note), style = MaterialTheme.typography.bodySmall, modifier = Modifier.testTag("reply-setting-note"))
            if (failed) Text(stringResource(R.string.mexerica_replies_failed), style = MaterialTheme.typography.bodySmall, color = colors.error)
        }
        Switch(checked = current.enabled, enabled = !saving,
            onCheckedChange = { next ->
                saving = true
                failed = false
                scope.launch {
                    failed = !save(next)
                    saving = false
                }
            },
            modifier = Modifier.testTag("mexerica-replies-setting").semantics { contentDescription = label })
    }
}
