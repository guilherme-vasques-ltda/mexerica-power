package ai.nuphos.android.mexerica.nextprompt

import ai.nuphos.android.R
import ai.nuphos.android.ui.LocalAuthSession
import ai.nuphos.android.ui.theme.IosText
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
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
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch

/** The suggested next message's place when a Bot wrote: up to three replies, each one only filling the field. */
@Suppress("DEPRECATION")
@Composable
fun ReplyControls(offer: ReplyOffer, onUse: (String) -> Boolean, onDismiss: () -> Unit, setEnabled: suspend (Boolean) -> Boolean) {
    val colors = MaterialTheme.colorScheme
    val view = LocalView.current
    val scope = rememberCoroutineScope()
    var open by remember { mutableStateOf(false) }
    var saving by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf(false) }
    val dismissed = stringResource(R.string.mexerica_next_prompt_dismissed)
    val off = stringResource(R.string.mexerica_replies_off)
    val use = stringResource(R.string.mexerica_next_prompt_use)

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
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(stringResource(R.string.mexerica_replies_title), style = IosText.footnote, color = colors.secondary,
                    modifier = Modifier.semantics { heading() })
                Text(stringResource(R.string.mexerica_replies_own_ai), style = IosText.caption, color = colors.onSurfaceVariant)
            }
            IconButton(onClick = { onDismiss(); view.announceForAccessibility(dismissed) }, modifier = Modifier.testTag("reply-dismiss")) {
                Icon(painterResource(R.drawable.dock_lucide_x), stringResource(R.string.mexerica_next_prompt_dismiss),
                    Modifier.size(16.dp), tint = colors.secondary)
            }
            Box {
                IconButton(onClick = { open = true }, modifier = Modifier.testTag("reply-options")) {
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
        // The first reply is already visible in the empty editor. Keep its touch shortcut beside it.
        offer.options.indices.sortedBy { it == 0 }.forEach { index ->
            val text = offer.options[index]
            Surface(
                onClick = { onUse(text) },
                shape = RoundedCornerShape(18.dp),
                color = colors.surfaceContainerHigh,
                modifier = Modifier.heightIn(min = 36.dp).testTag("reply-option-$index")
                    .semantics {
                        if (index == 0) contentDescription = text
                        onClick(label = use) { onUse(text) }
                    },
            ) {
                Text(if (index == 0) stringResource(R.string.mexerica_replies_space) else text,
                    Modifier.padding(horizontal = 14.dp, vertical = 8.dp), style = IosText.footnote, color = colors.onSurface)
            }
        }
        if (failed) Text(stringResource(R.string.mexerica_replies_failed), style = IosText.footnote, color = colors.error,
            modifier = Modifier.testTag("reply-error"))
    }
}

/** Settings -> Conversations: hide the extra options until the server supports them. */
@Composable
fun ReplySuggestionsSetting(teamId: String?) {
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
            ReplyPreferencesEditor(current.preferences, current.models) {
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
