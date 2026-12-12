package ai.nuphos.android.mexerica.reactions

import ai.nuphos.android.R
import ai.nuphos.android.session.ChatSession
import ai.nuphos.android.ui.LocalAuthSession
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AddReaction
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch

/**
 * Whether the server turned reactions on. The app's reaction menus and chips follow it, so a server
 * with them off, or one that does not know them (404), offers none.
 */
@Composable
fun rememberMexericaReactionsOn(teamId: String?): Boolean {
    val token = LocalAuthSession.current.token
    val store = MexericaReactionsStore.shared
    LaunchedEffect(token, teamId) { store.refresh(token, teamId) }
    return store.capabilities(token).reactions
}

/** Settings -> "Bot reactions and emoji", shown only when the server offers the setting. */
@Composable
fun BotReactionsSetting(teamId: String? = null) {
    val token = LocalAuthSession.current.token
    val store = MexericaReactionsStore.shared
    LaunchedEffect(token) { store.refresh(token, teamId) }
    if (token == null || !store.capabilities(token).botReactionsSetting) return
    var on by remember(token) { mutableStateOf<Boolean?>(null) }
    var saving by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    LaunchedEffect(token) { on = store.botReactionsOrNull(token) }
    // Until the server gives the person's choice (no session, an older server, an error) there is no switch to show.
    if (on == null) return
    val label = stringResource(R.string.mexerica_reactions_bot_setting)
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(label)
            Text(stringResource(R.string.mexerica_reactions_bot_setting_help), style = MaterialTheme.typography.bodySmall)
            if (failed) Text(stringResource(R.string.mexerica_reactions_setting_failed), style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.error)
        }
        Switch(checked = on == true, enabled = !saving, onCheckedChange = { value ->
            val before = on
            on = value; saving = true; failed = false
            scope.launch {
                on = runCatching { store.setBotReactions(token, value) }.getOrElse { failed = true; before }
                saving = false
            }
        }, modifier = Modifier.testTag("mexerica-bot-reactions").semantics { contentDescription = label })
    }
}
