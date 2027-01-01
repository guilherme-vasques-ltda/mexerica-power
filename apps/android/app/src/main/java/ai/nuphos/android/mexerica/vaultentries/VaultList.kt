package ai.nuphos.android.mexerica.vaultentries

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.home.SearchText
import ai.nuphos.android.mexerica.settings.SearchLine
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp

/** The kinds of information the Vault groups its list by, as on Desktop. Every entry type has one place in [types]. */
enum class VaultCategory(val title: Int, val hint: Int, val icon: Int, val types: List<String>) {
    Passwords(R.string.mexerica_vault_passwords, R.string.mexerica_vault_passwords_hint, R.drawable.settings_lucide_lock, listOf("site", "login")),
    Keys(R.string.mexerica_vault_keys, R.string.mexerica_vault_keys_hint, R.drawable.composer_lucide_key_round, listOf("api_key")),
    Documents(R.string.mexerica_vault_documents, R.string.mexerica_vault_documents_hint, R.drawable.composer_lucide_file, listOf("document")),
    Personal(R.string.mexerica_vault_personal, R.string.mexerica_vault_personal_hint, R.drawable.vault_lucide_user_round, listOf("identity")),
    Notes(R.string.mexerica_vault_notes, R.string.mexerica_vault_notes_hint, R.drawable.vault_lucide_sticky_note, listOf("note"));

    companion object {
        fun of(type: String) = entries.first { type in it.types }
    }
}

/** One line of the list. Without a [category] this phone cannot open it, so the line only says so. */
data class VaultLine(val id: String, val title: String, val about: String, val category: VaultCategory?)

/** Everything in the Vault in one list: search, a filter per category in use, and a group per category. */
@Composable
fun VaultList(lines: List<VaultLine>, selected: String?, onSelect: (String?) -> Unit, detail: @Composable (VaultLine) -> Unit) {
    var search by remember { mutableStateOf("") }
    var filter by remember { mutableStateOf<VaultCategory?>(null) }
    val present = VaultCategory.entries.filter { category -> lines.any { it.category == category } }
    // The last one of a kind was deleted: its filter goes with it.
    val only = filter?.takeIf { it in present }
    val shown = lines.filter { (only == null || it.category == only) && (search.isBlank() || it.category != null && SearchText.matches(search, it.title)) }

    SearchLine(search, { search = it }, stringResource(R.string.mexerica_vault_search), Modifier.testTag("vault-items-search"))
    if (present.size > 1) Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        FilterChip(only == null, { filter = null }, { Text("${stringResource(R.string.mexerica_vault_all)} ${lines.size}") })
        present.forEach { category ->
            FilterChip(only == category, { filter = category }, { Text("${stringResource(category.title)} ${lines.count { it.category == category }}") })
        }
    }
    if (shown.isEmpty()) Row(verticalAlignment = Alignment.CenterVertically) {
        Text(stringResource(R.string.mexerica_vault_entries_no_match), Modifier.weight(1f), color = MaterialTheme.colorScheme.onSurfaceVariant)
        TextButton(onClick = { search = ""; filter = null }) { Text(stringResource(R.string.mexerica_vault_entries_clear)) }
    }
    (VaultCategory.entries + null).forEach { category ->
        val own = shown.filter { it.category == category }
        if (own.isNotEmpty()) Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(Modifier.padding(top = 4.dp).semantics(mergeDescendants = true) { heading() }, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                category?.let { Icon(painterResource(it.icon), null, Modifier.size(18.dp), tint = MaterialTheme.colorScheme.primary) }
                Text(stringResource(category?.title ?: R.string.mexerica_vault_entries_unavailable), style = MaterialTheme.typography.titleSmall)
            }
            Surface(shape = RoundedCornerShape(16.dp), color = MaterialTheme.colorScheme.surface) {
                Column(Modifier.fillMaxWidth()) {
                    own.forEachIndexed { index, line ->
                        if (index > 0) HorizontalDivider()
                        val open = selected == line.id
                        Fold(line.title, line.about, open, (if (line.category != null) ({ onSelect(if (open) null else line.id) }) else null))
                        if (open) detail(line)
                    }
                }
            }
        }
    }
}

/** What keeps the Vault safe, after what people come for: folded until opened, or until something in it waits. */
@Composable
fun VaultSecurityRow(open: Boolean, waiting: Boolean, onToggle: () -> Unit) {
    Surface(Modifier.padding(top = 8.dp), shape = RoundedCornerShape(16.dp), color = MaterialTheme.colorScheme.surface) {
        Fold(stringResource(R.string.mexerica_vault_security),
            stringResource(if (waiting) R.string.mexerica_vault_security_waiting else R.string.mexerica_vault_security_hint),
            open, onToggle, R.drawable.chat_lucide_shield)
    }
}

/** A name, a line about it and an arrow that turns when open. Without [onToggle] it does not open. */
@Composable
private fun Fold(title: String, about: String, open: Boolean, onToggle: (() -> Unit)?, icon: Int? = null) {
    val colors = MaterialTheme.colorScheme
    Row((if (onToggle != null) Modifier.clickable(role = Role.Button, onClick = onToggle) else Modifier).fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        icon?.let { Icon(painterResource(it), null, Modifier.size(20.dp), tint = colors.primary) }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(title, style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(about, style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant)
        }
        if (onToggle != null) Icon(painterResource(R.drawable.home_toolbar_chevron_down), null, Modifier.size(16.dp).rotate(if (open) 180f else 0f), tint = colors.onSurfaceVariant)
    }
}

/** Asks what kind of information goes in, before any field. */
@Composable
fun VaultCategoryPicker(categories: List<VaultCategory>, onPick: (VaultCategory) -> Unit, onDismiss: () -> Unit) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.mexerica_vault_choose)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                categories.forEach { category ->
                    Row(Modifier.fillMaxWidth().clickable(role = Role.Button) { onPick(category) }.heightIn(min = 56.dp).padding(vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                        Icon(painterResource(category.icon), null, Modifier.size(22.dp), tint = MaterialTheme.colorScheme.primary)
                        Column(Modifier.weight(1f)) {
                            Text(stringResource(category.title), style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurface)
                            Text(stringResource(category.hint), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
            }
        },
        confirmButton = {},
        dismissButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.cancel)) } },
    )
}
