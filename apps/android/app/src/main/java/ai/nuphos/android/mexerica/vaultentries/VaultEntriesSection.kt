package ai.nuphos.android.mexerica.vaultentries

import ai.nuphos.android.R
import ai.nuphos.android.data.VaultDevice
import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.PersistableBundle
import android.provider.OpenableColumns
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.time.LocalDate

/** How long a revealed value stays on screen, and a copied one on the clipboard. */
private const val REVEAL_MS = 20_000L
private const val CLIPBOARD_MS = 30_000L
private const val CLIP_LABEL = "mexerica-vault-entry"

/**
 * Typed Vault entries (MEP-561) on the phone, shown once the server keeps them: search, filter,
 * an entry with its masked fields revealed one at a time, copy, create, edit and delete, and a
 * document's file picked or saved as a copy. On open and whenever the devices change (one left),
 * the entries a departed device held are sealed again.
 */
@Composable
fun VaultEntriesSection(client: EntryClient, deviceIds: List<String>, enabled: Boolean) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var on by remember { mutableStateOf(false) }
    var documents by remember { mutableStateOf(false) }
    var list by remember { mutableStateOf<List<EntryClient.Summary>?>(null) }
    var search by remember { mutableStateOf("") }
    var filter by remember { mutableStateOf<String?>(null) }
    var selected by remember { mutableStateOf<String?>(null) }
    var form by remember { mutableStateOf<FormState?>(null) }
    var notice by remember { mutableStateOf<String?>(null) }
    val failed = stringResource(R.string.mexerica_vault_entries_failed)

    fun run(block: suspend () -> Unit) {
        notice = null
        scope.launch {
            try { block() } catch (e: CancellationException) { throw e } catch (_: Exception) { notice = failed }
        }
    }
    suspend fun refresh() { list = client.list() }

    LaunchedEffect(Unit) {
        on = runCatching { client.available() }.getOrDefault(false)
        documents = on && runCatching { client.documents() }.getOrDefault(false)
    }
    LaunchedEffect(on, deviceIds) {
        if (!on) return@LaunchedEffect
        runCatching { client.rotateLeft() }
        runCatching { refresh() }.onFailure { notice = failed }
    }
    if (!on) return

    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(stringResource(R.string.mexerica_vault_entries_title), Modifier.weight(1f), style = MaterialTheme.typography.titleSmall)
        var menu by remember { mutableStateOf(false) }
        Box {
            TextButton(onClick = { menu = true }, enabled = enabled) { Text(stringResource(R.string.mexerica_vault_entries_new)) }
            DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                EntrySchema.TYPES.filter { it != "document" || documents }.forEach { type ->
                    DropdownMenuItem(text = { Text(typeLabel(type)) }, onClick = { menu = false; form = FormState(type) })
                }
            }
        }
    }
    OutlinedTextField(search, { search = it }, Modifier.fillMaxWidth(), singleLine = true,
        label = { Text(stringResource(R.string.mexerica_vault_entries_search)) })
    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        FilterChip(filter == null, { filter = null }, { Text(stringResource(R.string.mexerica_vault_entries_all_types)) })
        EntrySchema.TYPES.forEach { type -> FilterChip(filter == type, { filter = type }, { Text(typeLabel(type)) }) }
    }
    val shown = list.orEmpty().filter { (filter == null || it.type == filter) && (search.isBlank() || it.title?.contains(search.trim(), ignoreCase = true) == true) }
    when {
        list == null -> CircularProgressIndicator(Modifier.padding(8.dp))
        list!!.isEmpty() -> Text(stringResource(R.string.mexerica_vault_entries_empty), color = MaterialTheme.colorScheme.onSurfaceVariant)
        shown.isEmpty() -> Row(verticalAlignment = Alignment.CenterVertically) {
            Text(stringResource(R.string.mexerica_vault_entries_no_match), Modifier.weight(1f), color = MaterialTheme.colorScheme.onSurfaceVariant)
            TextButton(onClick = { search = ""; filter = null }) { Text(stringResource(R.string.mexerica_vault_entries_clear)) }
        }
        else -> Surface(shape = RoundedCornerShape(16.dp), color = MaterialTheme.colorScheme.surfaceContainerLow) {
            Column(Modifier.fillMaxWidth()) {
                shown.forEachIndexed { index, entry ->
                    if (index > 0) HorizontalDivider()
                    Column(Modifier.fillMaxWidth().clickable(enabled = entry.type != null) {
                        selected = if (selected == entry.id) null else entry.id
                    }.padding(horizontal = 16.dp, vertical = 12.dp)) {
                        Text(entry.title ?: stringResource(R.string.mexerica_vault_entries_unavailable), maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(entry.type?.let { typeLabel(it) } ?: stringResource(R.string.mexerica_vault_entries_unavailable_body),
                            style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    if (selected == entry.id) EntryDetail(client, entry, enabled,
                        onEdit = { opened -> form = FormState(opened.entry.type, entry.id, opened) },
                        onDeleted = { selected = null; run { refresh() } },
                        onFailed = { notice = failed })
                }
            }
        }
    }
    notice?.let { Text(it, color = MaterialTheme.colorScheme.error) }
    form?.let { state ->
        EntryFormDialog(client, state, onDismiss = { form = null }, onSaved = { id ->
            form = null; selected = id; run { refresh() }
        })
    }
}

/** What the form edits: a new entry of [type], or [opened] as read for an edit. */
private data class FormState(val type: String, val id: String? = null, val opened: EntryClient.Opened? = null)

@Composable
private fun EntryDetail(client: EntryClient, summary: EntryClient.Summary, enabled: Boolean,
                        onEdit: (EntryClient.Opened) -> Unit, onDeleted: () -> Unit, onFailed: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var opened by remember(summary.id, summary.revision) { mutableStateOf<EntryClient.Opened?>(null) }
    // A revealed value lives here only, and goes after REVEAL_MS or when the entry closes.
    var revealed by remember(summary.id) { mutableStateOf(setOf<String>()) }
    var deleting by remember { mutableStateOf(false) }
    var confirmingCopy by remember { mutableStateOf(false) }
    val saveCopy = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/octet-stream")) { uri ->
        if (uri != null) scope.launch {
            runCatching {
                val (_, bytes) = client.fileOf(summary.id)
                context.contentResolver.openOutputStream(uri)?.use { it.write(bytes) }
            }.onFailure { onFailed() }
        }
    }
    LaunchedEffect(summary.id, summary.revision) { opened = runCatching { client.read(summary.id) }.getOrNull() ?: run { onFailed(); null } }
    val hiddenLabel = stringResource(R.string.mexerica_vault_entries_hidden_value)
    val entry = opened?.entry ?: return
    Column(Modifier.fillMaxWidth().padding(start = 16.dp, end = 8.dp, bottom = 8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        entry.alias?.let { Text(stringResource(R.string.mexerica_vault_entries_alias_shown, it), style = MaterialTheme.typography.bodySmall) }
        for (spec in EntrySchema.FIELDS.getValue(entry.type)) {
            val value = entry.fields[spec.id] ?: continue
            val visible = spec.bot || spec.id in revealed
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(fieldLabel(spec.id), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text(if (visible) value else "••••••••", Modifier.semantics {
                        if (!visible) contentDescription = hiddenLabel
                    })
                }
                if (!spec.bot) TextButton(onClick = {
                    if (spec.id in revealed) revealed = revealed - spec.id else {
                        revealed = revealed + spec.id
                        scope.launch { delay(REVEAL_MS); revealed = revealed - spec.id }
                    }
                }) { Text(stringResource(if (spec.id in revealed) R.string.vault_hide else R.string.vault_show)) }
                TextButton(onClick = { copySensitive(context, value) }) { Text(stringResource(R.string.vault_copy)) }
            }
        }
        entry.file?.let { file ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(fieldLabel("file"), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text(file.name, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                TextButton(onClick = { confirmingCopy = true }) {
                    Text(stringResource(R.string.mexerica_vault_entries_save_copy))
                }
            }
        }
        Row {
            Spacer(Modifier.weight(1f))
            TextButton(onClick = { onEdit(opened!!) }, enabled = enabled) { Text(stringResource(R.string.vault_edit)) }
            TextButton(onClick = { deleting = true }, enabled = enabled) { Text(stringResource(R.string.vault_delete), color = MaterialTheme.colorScheme.error) }
        }
    }
    // As on Desktop: the copy leaves the Vault readable, wherever the picker puts it (a cloud drive included).
    if (confirmingCopy) entry.file?.let { file ->
        AlertDialog(
            onDismissRequest = { confirmingCopy = false },
            title = { Text(stringResource(R.string.mexerica_vault_entries_copy_title)) },
            text = { Text(stringResource(R.string.mexerica_vault_entries_copy_body)) },
            confirmButton = { TextButton(onClick = {
                confirmingCopy = false
                saveCopy.launch(EntryFiles.withExtension(file.name, file.mime))
            }) { Text(stringResource(R.string.mexerica_vault_entries_copy_confirm)) } },
            dismissButton = { TextButton(onClick = { confirmingCopy = false }) { Text(stringResource(R.string.cancel)) } },
        )
    }
    if (deleting) AlertDialog(
        onDismissRequest = { deleting = false },
        title = { Text(stringResource(R.string.mexerica_vault_entries_delete_title, entry.title)) },
        text = { Text(stringResource(R.string.mexerica_vault_entries_delete_body)) },
        confirmButton = { TextButton(onClick = {
            deleting = false
            scope.launch { runCatching { client.remove(summary.id, opened!!.revision) }.onSuccess { onDeleted() }.onFailure { onFailed() } }
        }) { Text(stringResource(R.string.vault_delete), color = MaterialTheme.colorScheme.error) } },
        dismissButton = { TextButton(onClick = { deleting = false }) { Text(stringResource(R.string.cancel)) } },
    )
}

@Composable
private fun EntryFormDialog(client: EntryClient, state: FormState, onDismiss: () -> Unit, onSaved: (String) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val old = state.opened?.entry
    var title by remember { mutableStateOf(old?.title ?: "") }
    var alias by remember { mutableStateOf(old?.alias ?: "") }
    // A masked field starts empty on an edit; left empty, it keeps the saved value.
    var values by remember { mutableStateOf(old?.fields?.filterKeys { id -> EntrySchema.FIELDS.getValue(state.type).first { it.id == id }.bot } ?: emptyMap()) }
    var file by remember { mutableStateOf(old?.file) }
    var errors by remember { mutableStateOf(mapOf<String, String>()) }
    var busy by remember { mutableStateOf(false) }
    val tooBig = stringResource(R.string.mexerica_vault_entries_file_refused)
    val pick = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
        if (uri != null) scope.launch {
            busy = true
            val bytes = runCatching { context.contentResolver.openInputStream(uri)?.use { it.readBytes() } }.getOrNull()
            val ref = bytes?.let { runCatching { client.attach(displayName(context, uri), it) }.getOrNull() }
            if (ref == null) errors = errors + ("file" to tooBig) else { file = ref; errors = errors - "file" }
            busy = false
        }
    }
    val messages = errorMessages()
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(if (state.opened == null) stringResource(R.string.mexerica_vault_entries_new_type, typeLabel(state.type)) else stringResource(R.string.vault_edit)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(title, { title = it }, singleLine = true, label = { Text(fieldLabel("title")) },
                    isError = "title" in errors, supportingText = { Text(errors["title"] ?: stringResource(R.string.mexerica_vault_entries_title_hint)) })
                if (state.type != "note") OutlinedTextField(alias, { alias = it }, singleLine = true, label = { Text(fieldLabel("alias")) },
                    isError = "alias" in errors, supportingText = { Text(errors["alias"] ?: stringResource(R.string.mexerica_vault_entries_alias_hint)) })
                if (state.type == "document") Column {
                    Text(fieldLabel("file"), style = MaterialTheme.typography.labelSmall)
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        OutlinedButton(onClick = { pick.launch(arrayOf("application/pdf", "image/jpeg", "image/png")) }, enabled = !busy) {
                            Text(stringResource(R.string.mexerica_vault_entries_choose_file))
                        }
                        Text(file?.name ?: stringResource(R.string.mexerica_vault_entries_no_file), Modifier.padding(start = 8.dp), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    Text(errors["file"] ?: stringResource(R.string.mexerica_vault_entries_file_hint), style = MaterialTheme.typography.bodySmall,
                        color = if ("file" in errors) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant)
                }
                for (spec in EntrySchema.FIELDS.getValue(state.type)) {
                    val keep = !spec.bot && old?.fields?.containsKey(spec.id) == true
                    OutlinedTextField(values[spec.id] ?: "", { values = values + (spec.id to it) },
                        singleLine = spec.kind != EntrySchema.Kind.MULTILINE,
                        label = { Text(fieldLabel(spec.id)) },
                        placeholder = if (keep) ({ Text(stringResource(R.string.mexerica_vault_entries_keep)) }) else null,
                        isError = spec.id in errors,
                        supportingText = { Text(errors[spec.id] ?: stringResource(if (spec.bot) R.string.mexerica_vault_entries_bot_hint else R.string.mexerica_vault_entries_masked_hint)) },
                        visualTransformation = if (spec.kind == EntrySchema.Kind.SECRET) PasswordVisualTransformation() else androidx.compose.ui.text.input.VisualTransformation.None,
                        keyboardOptions = KeyboardOptions(keyboardType = when (spec.kind) {
                            EntrySchema.Kind.SECRET -> KeyboardType.Password
                            EntrySchema.Kind.PHONE -> KeyboardType.Phone
                            EntrySchema.Kind.ORIGIN -> KeyboardType.Uri
                            else -> KeyboardType.Text
                        }))
                }
            }
        },
        confirmButton = { TextButton(enabled = !busy, onClick = {
            busy = true
            val fields = EntrySchema.FIELDS.getValue(state.type).mapNotNull { spec ->
                val typed = values[spec.id].orEmpty()
                val kept = if (typed.isEmpty() && !spec.bot) old?.fields?.get(spec.id) else null
                (kept ?: typed).takeIf { it.isNotEmpty() }?.let { spec.id to it }
            }.toMap()
            val entry = EntrySchema.Entry(state.type, title, alias.trim().ifEmpty { null }.takeIf { state.type != "note" }, fields,
                file.takeIf { state.type == "document" })
            scope.launch {
                try {
                    val (id) = client.save(entry, state.id, state.opened?.revision, state.opened?.deviceIds.orEmpty())
                    onSaved(id)
                } catch (e: EntryClient.Refused) {
                    errors = e.errors.associate { it.field to (messages[it.code] ?: messages.getValue("")) }
                } catch (e: CancellationException) { throw e
                } catch (_: Exception) { errors = mapOf("title" to messages.getValue("")) }
                busy = false
            }
        }) { Text(stringResource(R.string.vault_save)) } },
        dismissButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.cancel)) } },
    )
}

private fun displayName(context: Context, uri: Uri): String =
    context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
        if (it.moveToFirst()) it.getString(0) else null
    } ?: "file"

private fun copySensitive(context: Context, value: String) {
    val clipboard = context.getSystemService(ClipboardManager::class.java)
    val clip = ClipData.newPlainText(CLIP_LABEL, value)
    clip.description.extras = PersistableBundle().apply { putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true) }
    clipboard.setPrimaryClip(clip)
    Handler(Looper.getMainLooper()).postDelayed({
        if (clipboard.primaryClipDescription?.label == CLIP_LABEL) clipboard.clearPrimaryClip()
    }, CLIPBOARD_MS)
}

/** Today in the phone's zone, as YYYY-MM-DD, for a birth date not in the future. */
fun vaultEntriesToday(): String = LocalDate.now().toString()

@Composable
private fun typeLabel(type: String) = stringResource(when (type) {
    "site" -> R.string.mexerica_vault_entries_type_site
    "api_key" -> R.string.mexerica_vault_entries_type_api_key
    "login" -> R.string.mexerica_vault_entries_type_login
    "document" -> R.string.mexerica_vault_entries_type_document
    "identity" -> R.string.mexerica_vault_entries_type_identity
    else -> R.string.mexerica_vault_entries_type_note
})

@Composable
private fun fieldLabel(id: String) = stringResource(when (id) {
    "site" -> R.string.mexerica_vault_entries_field_site
    "login" -> R.string.mexerica_vault_entries_field_login
    "password" -> R.string.mexerica_vault_entries_field_password
    "key" -> R.string.mexerica_vault_entries_field_key
    "username" -> R.string.mexerica_vault_entries_field_username
    "category" -> R.string.mexerica_vault_entries_field_category
    "number" -> R.string.mexerica_vault_entries_field_number
    "issuer" -> R.string.mexerica_vault_entries_field_issuer
    "issued" -> R.string.mexerica_vault_entries_field_issued
    "expires" -> R.string.mexerica_vault_entries_field_expires
    "fullName" -> R.string.mexerica_vault_entries_field_full_name
    "gender" -> R.string.mexerica_vault_entries_field_gender
    "birthDate" -> R.string.mexerica_vault_entries_field_birth_date
    "occupation" -> R.string.mexerica_vault_entries_field_occupation
    "workAddress" -> R.string.mexerica_vault_entries_field_work_address
    "homeAddress" -> R.string.mexerica_vault_entries_field_home_address
    "workPhone" -> R.string.mexerica_vault_entries_field_work_phone
    "mainPhone" -> R.string.mexerica_vault_entries_field_main_phone
    "text" -> R.string.mexerica_vault_entries_field_text
    "file" -> R.string.mexerica_vault_entries_field_file
    "alias" -> R.string.mexerica_vault_entries_field_alias
    else -> R.string.mexerica_vault_entries_field_title
})

@Composable
private fun errorMessages() = mapOf(
    "required" to stringResource(R.string.mexerica_vault_entries_error_required),
    "too_long" to stringResource(R.string.mexerica_vault_entries_error_too_long),
    "invalid_site" to stringResource(R.string.mexerica_vault_entries_error_site),
    "invalid_date" to stringResource(R.string.mexerica_vault_entries_error_date),
    "future_date" to stringResource(R.string.mexerica_vault_entries_error_future),
    "before_issued" to stringResource(R.string.mexerica_vault_entries_error_before_issued),
    "invalid_phone" to stringResource(R.string.mexerica_vault_entries_error_phone),
    "too_large" to stringResource(R.string.mexerica_vault_entries_error_too_large),
    "invalid_file" to stringResource(R.string.mexerica_vault_entries_file_refused),
    "" to stringResource(R.string.mexerica_vault_entries_error_check),
)
