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
 * The reactions under one message, once the server announces them: one chip per emoji, and a way
 * to add one for anyone who may reply. A reply drawn in several text rows shows them under its last ([textRow]).
 */
@Composable
fun MexericaReactionBar(session: ChatSession, messageId: String, alignEnd: Boolean = false, textRow: String? = null) {
    val message = session.messages.firstOrNull { it.id == messageId } ?: return
    if (textRow != null && MessageReactions.lastTextRow(message) != textRow) return
    MexericaReactionBar(session.sessionId, session.teamId, messageId, message.reactions,
        session.loaded && !session.readOnly, alignEnd, reload = { session.reloadFromServer() })
}

/** The same bar under a post in a chat with Bots or people, which keeps its own posts. */
@OptIn(ExperimentalLayoutApi::class, ExperimentalFoundationApi::class)
@Composable
fun MexericaReactionBar(sessionId: String, teamId: String, messageId: String, reactions: List<MessageReaction>?,
                        mayReply: Boolean, alignEnd: Boolean = false, reload: suspend () -> Unit = {}) {
    val auth = LocalAuthSession.current
    val token = auth.token
    val store = MexericaReactionsStore.shared
    LaunchedEffect(token) { store.refresh(token, teamId) }
    if (!store.capabilities(token).reactions) return
    val user = auth.user
    val groups = store.pending.reactions(messageId, reactions).orEmpty()
    val canReact = mayReply && user != null && token != null
    if (groups.isEmpty() && !canReact) return
    val scope = rememberCoroutineScope()
    var picking by remember { mutableStateOf(false) }
    var who by remember { mutableStateOf<MessageReaction?>(null) }
    fun toggle(emoji: String) {
        if (user == null || token == null) return
        val me = MessageReaction.Reactor("user", user.id, user.displayName)
        scope.launch { store.toggle(emoji, messageId, reactions, me, token, teamId, sessionId, reload) }
    }
    FlowRow(
        Modifier.fillMaxWidth().padding(top = 4.dp).testTag("mexerica-reactions"),
        horizontalArrangement = Arrangement.spacedBy(6.dp, if (alignEnd) Alignment.End else Alignment.Start),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        groups.forEach { group ->
            val mine = group.includes(user?.id)
            val names = group.by.joinToString(", ") { it.name }
            val label = stringResource(R.string.mexerica_reactions_chip, group.emoji, names)
            val state = stringResource(R.string.mexerica_reactions_mine)
            Surface(
                shape = RoundedCornerShape(50),
                color = if (mine) MaterialTheme.colorScheme.secondaryContainer else MaterialTheme.colorScheme.surfaceContainerLow,
                border = BorderStroke(1.dp, if (mine) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant),
                modifier = Modifier
                    .combinedClickable(enabled = true, onClick = { if (canReact) toggle(group.emoji) else who = group }, onLongClick = { who = group })
                    .semantics { contentDescription = label; selected = mine; if (mine) stateDescription = state }
                    .testTag("mexerica-reaction-${group.emoji}"),
            ) {
                Row(Modifier.padding(horizontal = 8.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(group.emoji)
                    Text(" ${group.by.size}", style = MaterialTheme.typography.labelMedium,
                        color = if (mine) MaterialTheme.colorScheme.onSecondaryContainer else MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
        if (canReact) IconButton(onClick = { picking = true }, modifier = Modifier.size(32.dp).testTag("mexerica-reactions-add")) {
            Icon(Icons.Outlined.AddReaction, contentDescription = stringResource(R.string.mexerica_reactions_add),
                modifier = Modifier.size(18.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
    if (picking) ReactionPicker(onDismiss = { picking = false }) { emoji ->
        picking = false
        val shown = store.pending.reactions(messageId, reactions)
        if (shown?.firstOrNull { it.emoji == emoji }?.includes(user?.id) != true) toggle(emoji)
    }
    who?.let { group ->
        AlertDialog(onDismissRequest = { who = null },
            confirmButton = { TextButton(onClick = { who = null }) { Text(stringResource(android.R.string.ok)) } },
            title = { Text(group.emoji) },
            text = { Column { group.by.forEach { Text(it.name.ifEmpty { stringResource(R.string.mexerica_reactions_someone) }) } } })
    }
    store.notice?.let { notice ->
        AlertDialog(onDismissRequest = { store.notice = null },
            confirmButton = { TextButton(onClick = { store.notice = null }) { Text(stringResource(android.R.string.ok)) } },
            text = { Text(stringResource(notice)) })
    }
}

/** The common emoji in one short row, and a field for any other. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ReactionPicker(onDismiss: () -> Unit, onPick: (String) -> Unit) {
    var other by remember { mutableStateOf("") }
    val typed = MessageReactions.single(other.trim())
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.mexerica_reactions_add)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    MessageReactions.COMMON.forEach { emoji ->
                        TextButton(onClick = { onPick(emoji) }, modifier = Modifier.width(48.dp).testTag("mexerica-reactions-pick-$emoji")) {
                            Text(emoji, style = MaterialTheme.typography.titleLarge)
                        }
                    }
                }
                OutlinedTextField(other, { other = it }, singleLine = true,
                    label = { Text(stringResource(R.string.mexerica_reactions_other)) },
                    modifier = Modifier.testTag("mexerica-reactions-other"))
            }
        },
        confirmButton = { TextButton(onClick = { typed?.let(onPick) }, enabled = typed != null) { Text(stringResource(R.string.mexerica_reactions_add_other)) } },
        dismissButton = { TextButton(onClick = onDismiss) { Text(stringResource(android.R.string.cancel)) } },
    )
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
