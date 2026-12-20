package ai.nuphos.android.mexerica.notes

import ai.nuphos.android.R
import ai.nuphos.android.ui.profile.PushedPage
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.PushPin
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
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
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch

private enum class NotesPhase { Loading, Unavailable, Ready, Error }

@Composable
fun MexericaNotesPage(
    token: String,
    teamId: String,
    userId: String,
    onBack: () -> Unit,
) {
    val api = remember(token, teamId, userId) { NotesApi(token, teamId, userId) }
    val scope = rememberCoroutineScope()
    var phase by remember(api) { mutableStateOf(NotesPhase.Loading) }
    var capabilities by remember(api) { mutableStateOf<NotesCapabilities?>(null) }
    var notes by remember(api) { mutableStateOf<List<NoteSummary>>(emptyList()) }
    var searchResults by remember(api) { mutableStateOf<List<NoteSummary>?>(null) }
    var query by remember(api) { mutableStateOf("") }
    var selectedCategory by remember(api) { mutableStateOf<String?>(null) }
    var notice by remember(api) { mutableStateOf<String?>(null) }
    var creating by remember(api) { mutableStateOf(false) }
    var editing by remember(api) { mutableStateOf<PersonalNote?>(null) }
    var busy by remember(api) { mutableStateOf(false) }

    val loadErrorText = stringResource(R.string.mexerica_notes_load_error)
    val saveErrorText = stringResource(R.string.mexerica_notes_save_error)
    val conflictText = stringResource(R.string.mexerica_notes_conflict)

    suspend fun reload() {
        phase = NotesPhase.Loading
        notice = null
        val caps = api.capability()
        if (caps == null) {
            capabilities = null
            notes = emptyList()
            phase = NotesPhase.Unavailable
            return
        }
        capabilities = caps
        try {
            notes = api.list()
            phase = NotesPhase.Ready
        } catch (_: NotesError.Unavailable) {
            phase = NotesPhase.Unavailable
        } catch (_: Exception) {
            phase = NotesPhase.Error
        }
    }

    LaunchedEffect(api) { reload() }

    LaunchedEffect(query, phase) {
        if (phase != NotesPhase.Ready) return@LaunchedEffect
        val trimmed = query.trim()
        if (trimmed.isEmpty()) {
            searchResults = null
        } else {
            searchResults = try {
                api.search(trimmed)
            } catch (_: Exception) {
                notes.filter {
                    it.title.contains(trimmed, ignoreCase = true) ||
                        it.preview.contains(trimmed, ignoreCase = true) ||
                        it.category.contains(trimmed, ignoreCase = true)
                }
            }
        }
    }

    if (creating || editing != null) {
        NoteEditorPage(
            existing = editing,
            extras = capabilities?.extras == true,
            busy = busy,
            onBack = { creating = false; editing = null },
            onSave = { title, body, category, pinned ->
                scope.launch {
                    busy = true
                    try {
                        val current = editing
                        if (current != null) api.edit(current, title, body, category, pinned, capabilities?.extras == true)
                        else api.create(title, body, category, pinned, capabilities?.extras == true)
                        notes = api.list()
                        creating = false
                        editing = null
                        notice = null
                    } catch (_: NotesError.Conflict) {
                        notice = conflictText
                        reload()
                        creating = false
                        editing = null
                    } catch (_: Exception) {
                        notice = saveErrorText
                    } finally {
                        busy = false
                    }
                }
            },
            onDelete = editing?.let { note ->
                {
                    scope.launch {
                        busy = true
                        try {
                            api.delete(note)
                            notes = notes.filterNot { it.id == note.id }
                            editing = null
                        } catch (_: NotesError.Conflict) {
                            notice = conflictText
                            reload()
                            editing = null
                        } catch (_: Exception) {
                            notice = saveErrorText
                        } finally {
                            busy = false
                        }
                    }
                }
            },
        )
        return
    }

    PushedPage(
        title = stringResource(R.string.mexerica_drawer_notes),
        onBack = onBack,
        titleTag = "mexerica-notes-title",
        actions = {
            if (phase == NotesPhase.Ready) {
                IconButton(onClick = { creating = true }, modifier = Modifier.testTag("notes-add")) {
                    Icon(Icons.Outlined.Add, contentDescription = stringResource(R.string.mexerica_notes_new))
                }
            }
        },
    ) {
        when (phase) {
            NotesPhase.Loading -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator()
            }

            NotesPhase.Unavailable -> Column(
                Modifier.fillMaxSize().padding(32.dp),
                verticalArrangement = Arrangement.Center,
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Icon(painterResource(R.drawable.mexerica_home_notes), null, Modifier.size(36.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                Spacer(Modifier.height(12.dp))
                Text(stringResource(R.string.mexerica_notes_unavailable_title), style = MaterialTheme.typography.titleMedium)
                Spacer(Modifier.height(6.dp))
                Text(stringResource(R.string.mexerica_notes_unavailable_body), style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
            }

            NotesPhase.Error -> Column(
                Modifier.fillMaxSize().padding(32.dp),
                verticalArrangement = Arrangement.Center,
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text(loadErrorText, style = MaterialTheme.typography.bodyMedium, textAlign = TextAlign.Center)
                Spacer(Modifier.height(12.dp))
                Button(onClick = { scope.launch { reload() } }, modifier = Modifier.heightIn(min = 48.dp)) {
                    Text(stringResource(R.string.try_again))
                }
            }

            NotesPhase.Ready -> {
                val categories = remember(notes) { notes.mapNotNull { it.category.takeIf(String::isNotBlank) }.distinct().sorted() }
                val visible = remember(notes, searchResults, selectedCategory) {
                    (searchResults ?: notes)
                        .filter { !it.archived && (selectedCategory == null || it.category == selectedCategory) }
                        .sortedWith(compareByDescending<NoteSummary> { it.pinned }.thenByDescending { it.updatedAt })
                }

                Column(Modifier.fillMaxSize()) {
                    OutlinedTextField(
                        value = query,
                        onValueChange = { query = it },
                        singleLine = true,
                        leadingIcon = { Icon(Icons.Outlined.Search, null) },
                        placeholder = { Text(stringResource(R.string.mexerica_notes_search)) },
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
                    )
                    notice?.let {
                        Text(it, color = MaterialTheme.colorScheme.tertiary, style = MaterialTheme.typography.bodySmall,
                            modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp))
                    }
                    if (categories.isNotEmpty()) {
                        Row(
                            Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 4.dp),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            FilterChip(selected = selectedCategory == null, onClick = { selectedCategory = null },
                                label = { Text(stringResource(R.string.mexerica_notes_all)) })
                            categories.forEach { cat ->
                                FilterChip(selected = selectedCategory == cat,
                                    onClick = { selectedCategory = if (selectedCategory == cat) null else cat },
                                    label = { Text(cat) })
                            }
                        }
                    }

                    if (visible.isEmpty()) {
                        Column(
                            Modifier.fillMaxSize().padding(32.dp),
                            verticalArrangement = Arrangement.Center,
                            horizontalAlignment = Alignment.CenterHorizontally,
                        ) {
                            Icon(painterResource(R.drawable.mexerica_home_notes), null, Modifier.size(36.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                            Spacer(Modifier.height(12.dp))
                            Text(
                                stringResource(if (query.isBlank()) R.string.mexerica_notes_empty_title else R.string.mexerica_notes_no_match),
                                style = MaterialTheme.typography.titleMedium,
                            )
                            Spacer(Modifier.height(6.dp))
                            Text(stringResource(R.string.mexerica_notes_empty_body), style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
                            if (query.isBlank()) {
                                Spacer(Modifier.height(14.dp))
                                Button(onClick = { creating = true }, modifier = Modifier.heightIn(min = 48.dp)) {
                                    Text(stringResource(R.string.mexerica_notes_new))
                                }
                            }
                        }
                    } else {
                        LazyColumn(
                            Modifier.fillMaxSize().navigationBarsPadding(),
                            verticalArrangement = Arrangement.spacedBy(10.dp),
                            contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp),
                        ) {
                            items(visible, key = { it.id }) { item ->
                                Surface(
                                    shape = RoundedCornerShape(14.dp),
                                    color = MaterialTheme.colorScheme.surfaceContainer,
                                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                                    modifier = Modifier.fillMaxWidth().clickable {
                                        scope.launch {
                                            try { editing = api.read(item.id) }
                                            catch (_: Exception) { notice = loadErrorText }
                                        }
                                    },
                                ) {
                                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                        Row(verticalAlignment = Alignment.CenterVertically) {
                                            Text(
                                                item.title.ifBlank { stringResource(R.string.mexerica_untitled) },
                                                style = MaterialTheme.typography.titleSmall,
                                                fontWeight = FontWeight.SemiBold,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis,
                                                modifier = Modifier.weight(1f),
                                            )
                                            if (item.pinned) {
                                                Icon(Icons.Outlined.PushPin, contentDescription = null,
                                                    modifier = Modifier.size(16.dp), tint = MaterialTheme.colorScheme.primary)
                                            }
                                        }
                                        if (item.preview.isNotBlank()) {
                                            Text(item.preview, style = MaterialTheme.typography.bodyMedium,
                                                color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                        }
                                        if (item.category.isNotBlank()) {
                                            Surface(shape = CircleShape, color = MaterialTheme.colorScheme.surfaceVariant) {
                                                Text(item.category, style = MaterialTheme.typography.labelSmall,
                                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp))
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun NoteEditorPage(
    existing: PersonalNote?,
    extras: Boolean,
    busy: Boolean,
    onBack: () -> Unit,
    onSave: (title: String, body: String, category: String, pinned: Boolean) -> Unit,
    onDelete: (() -> Unit)?,
) {
    var title by remember(existing) { mutableStateOf(existing?.title.orEmpty()) }
    var category by remember(existing) { mutableStateOf(existing?.category.orEmpty()) }
    var body by remember(existing) { mutableStateOf(existing?.body.orEmpty()) }
    var pinned by remember(existing) { mutableStateOf(existing?.pinned == true) }
    var confirmDelete by remember { mutableStateOf(false) }

    PushedPage(
        title = stringResource(if (existing == null) R.string.mexerica_notes_new else R.string.mexerica_notes_edit),
        onBack = onBack,
        actions = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (onDelete != null) {
                    IconButton(onClick = { confirmDelete = true }, enabled = !busy) {
                        Icon(Icons.Outlined.Delete, contentDescription = stringResource(R.string.mexerica_delete), tint = MaterialTheme.colorScheme.error)
                    }
                }
                TextButton(
                    onClick = { onSave(title, body, category, pinned) },
                    enabled = !busy && (title.isNotBlank() || body.isNotBlank()),
                    modifier = Modifier.heightIn(min = 48.dp),
                ) {
                    Text(stringResource(R.string.mexerica_save))
                }
            }
        },
    ) {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).navigationBarsPadding().padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            OutlinedTextField(
                value = title,
                onValueChange = { title = it },
                label = { Text(stringResource(R.string.mexerica_notes_title_label)) },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            OutlinedTextField(
                value = category,
                onValueChange = { category = it },
                label = { Text(stringResource(R.string.mexerica_notes_category_label)) },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            if (extras) {
                Row(Modifier.fillMaxWidth().heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(stringResource(R.string.mexerica_notes_pin), Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge)
                    Switch(checked = pinned, onCheckedChange = { pinned = it })
                }
            }
            OutlinedTextField(
                value = body,
                onValueChange = { body = it },
                label = { Text(stringResource(R.string.mexerica_notes_body_label)) },
                minLines = 8,
                modifier = Modifier.fillMaxWidth(),
            )
        }
    }

    if (confirmDelete && onDelete != null) {
        AlertDialog(
            onDismissRequest = { confirmDelete = false },
            text = { Text(stringResource(R.string.mexerica_notes_delete_confirm)) },
            confirmButton = {
                TextButton(onClick = { confirmDelete = false; onDelete() }) {
                    Text(stringResource(R.string.mexerica_delete), color = MaterialTheme.colorScheme.error)
                }
            },
            dismissButton = {
                TextButton(onClick = { confirmDelete = false }) { Text(stringResource(R.string.cancel)) }
            },
        )
    }
}
