// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.mexerica.mail

import ai.nuphos.android.R
import android.content.Context
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ExpandLess
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp

/** Where the choice of the short folder list stays, on this phone only. */
private const val PREFERENCES = "mexerica_mail"
private const val COMPACT = "compactFolders"

/** Where to read: every account together, the drafts, or one account's folder. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun PlaceSheet(box: MailboxState, onDismiss: () -> Unit, onAccounts: () -> Unit) {
    val accounts = box.accounts.orEmpty()
    val at = box.place
    var open by remember { mutableStateOf((at as? MailPlace.Folder)?.accountId ?: accounts.singleOrNull()?.id) }
    LaunchedEffect(open) {
        open?.takeIf { it !in box.folders }?.let { try { box.loadFolders(it) } catch (_: MailFailure) { } }
    }
    val preferences = LocalContext.current.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)
    var compact by remember { mutableStateOf(preferences.getBoolean(COMPACT, false)) }
    fun toggle() {
        compact = !compact
        preferences.edit().putBoolean(COMPACT, compact).apply()
    }
    fun go(place: MailPlace) { box.show(place); onDismiss() }
    // The short list leaves this out, so it gets a line of its own that leads back to the full one.
    val hidden = when {
        !compact -> null
        at == MailPlace.Drafts -> stringResource(R.string.mexerica_mail_drafts)
        else -> box.folder?.takeUnless(MailFolderTree::inCompactList)?.let { folderName(it) }
    }
    ModalBottomSheet(onDismissRequest = onDismiss) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).navigationBarsPadding().testTag("mail-places")) {
            PlaceRow(stringResource(if (compact) R.string.mexerica_mail_folders_all else R.string.mexerica_mail_folders_fewer), false,
                modifier = Modifier.testTag("mail-compact"), onClick = ::toggle)
            if (accounts.size > 1) PlaceRow(stringResource(R.string.mexerica_mail_all_accounts), at == MailPlace.All) { go(MailPlace.All) }
            if (!compact) PlaceRow(stringResource(R.string.mexerica_mail_drafts), at == MailPlace.Drafts) { go(MailPlace.Drafts) }
            HorizontalDivider(Modifier.padding(vertical = 8.dp), color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.08f))
            accounts.forEach { account ->
                PlaceRow(account.address, false, dot = account.color) { open = account.id }
                if (account.needsReconnect) TextButton(onClick = onAccounts, Modifier.padding(start = 36.dp).heightIn(min = 48.dp)) {
                    Text(stringResource(R.string.mexerica_mail_reconnect))
                }
                if (open == account.id) {
                    val folders = box.folders[account.id]
                    val here = if ((at as? MailPlace.Folder)?.accountId == account.id) box.folder?.path else null
                    if (folders == null) PlaceRow(stringResource(R.string.mexerica_mail_inbox), false, indent = true) { go(MailPlace.Folder(account.id, null)) }
                    else {
                        MailRules.ordered(folders.filter { it.role != "other" })
                            .filter { !compact || MailFolderTree.inCompactList(it) }
                            .forEach { folder ->
                                PlaceRow(folderName(folder), here == folder.path, count = folder.unread, indent = true) {
                                    go(MailPlace.Folder(account.id, folder.path))
                                }
                            }
                        if (!compact) OwnFolders(box, account.id, MailFolderTree.of(folders, account.provider == "gmail"), 0, here) {
                            go(MailPlace.Folder(account.id, it.path))
                        }
                    }
                }
            }
            if (hidden != null) PlaceRow(hidden, true, onClick = ::toggle)
            HorizontalDivider(Modifier.padding(vertical = 8.dp), color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.08f))
            PlaceRow(stringResource(R.string.mexerica_mail_accounts), false, onClick = onAccounts)
        }
    }
}

/** A branch of the person's own folders. One opened or closed by hand stays so while the page is open. */
@Composable
private fun OwnFolders(box: MailboxState, accountId: String, nodes: List<FolderNode>, depth: Int, here: String?, onFolder: (MailFolder) -> Unit) {
    nodes.forEach { node ->
        val id = "$accountId\n${node.key}"
        val open = node.children.isNotEmpty() && (box.branches[id] ?: (here != null && node.holds(here)))
        val toggle = { box.branches[id] = !open }
        val folder = node.folder
        val branch = if (node.children.isEmpty()) null else Branch(
            open,
            stringResource(if (open) R.string.mexerica_mail_folder_collapse else R.string.mexerica_mail_folder_expand, node.key),
            toggle,
        )
        PlaceRow(node.label, folder != null && folder.path == here, count = folder?.unread ?: 0, indent = true, depth = depth, branch = branch) {
            if (folder != null) onFolder(folder) else toggle()
        }
        if (open) OwnFolders(box, accountId, node.children, depth + 1, here, onFolder)
    }
}

/** The arrow of a folder that holds others. */
private class Branch(val open: Boolean, val label: String, val toggle: () -> Unit)

@Composable
private fun PlaceRow(
    label: String,
    current: Boolean,
    modifier: Modifier = Modifier,
    dot: String? = null,
    count: Int = 0,
    indent: Boolean = false,
    depth: Int = 0,
    branch: Branch? = null,
    onClick: () -> Unit,
) = Row(
    modifier.fillMaxWidth().heightIn(min = 48.dp).clickable(onClick = onClick).semantics { selected = current }
        .padding(start = (if (indent) 48.dp else 24.dp) + 16.dp * depth, end = if (branch == null) 24.dp else 12.dp),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(12.dp),
) {
    if (dot != null) AccountDot(dot)
    Text(label, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis,
        color = if (current) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface,
        fontWeight = if (current) FontWeight.SemiBold else FontWeight.Normal)
    if (count > 0) Text(count.toString(), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    if (branch != null) IconButton(onClick = branch.toggle) {
        Icon(if (branch.open) Icons.Outlined.ExpandLess else Icons.Outlined.ExpandMore, branch.label, tint = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}
