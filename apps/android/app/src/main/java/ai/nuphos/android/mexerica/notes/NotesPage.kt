package ai.nuphos.android.mexerica.notes

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.files.DiscardChangesDialog
import ai.nuphos.android.ui.profile.PushedPage
import ai.nuphos.android.ui.theme.LocalAttention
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
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.layout.imePadding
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

internal sealed interface NoteWriteOutcome {
    data object Saved : NoteWriteOutcome
    data class Conflict(val latest: PersonalNote?) : NoteWriteOutcome
    data object Gone : NoteWriteOutcome
    data class Failed(val message: String) : NoteWriteOutcome
}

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
    val listState = rememberLazyListState()
    var busy by remember(api) { mutableStateOf(false) }

    val loadErrorText = stringResource(R.string.mexerica_notes_load_error)
    val saveErrorText = stringResource(R.string.mexerica_notes_save_error)
    val savedRefreshErrorText = stringResource(R.string.mexerica_saved_refresh_error)

    suspend fun reload(preserveNotice: Boolean = false) {
        phase = NotesPhase.Loading
        if (!preserveNotice) notice = null
        try {
            val caps = api.capability()
            capabilities = caps
            notes = api.list()
            phase = NotesPhase.Ready
        } catch (_: NotesError.Unavailable) {
            capabilities = null
            notes = emptyList()
            phase = NotesPhase.Unavailable
        } catch (_: Exception) {
            phase = NotesPhase.Error
        }
    }

    suspend fun refreshListQuietly() {
        runCatching { api.list() }.getOrNull()?.let { updated ->
            notes = updated
        }
    }

    LaunchedEffect(api) { reload() }

    LaunchedEffect(query, phase, notes) {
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
            initialNote = editing,
            extras = capabilities?.extras == true,
            busy = busy,
            onBack = { creating = false; editing = null },
            onSave = { current, draftId, draftOpId, title, body, category, pinned ->
                busy = true
                try {
                    try {
                        if (current != null) {
                            api.edit(current, draftOpId, title, body, category, pinned, capabilities?.extras == true)
                        } else {
                            api.create(draftId, draftOpId, title, body, category, pinned, capabilities?.extras == true)
                        }
                    } catch (_: NotesError.Conflict) {
                        val latest = try {
                            api.read(current?.id ?: draftId)
                        } catch (_: NotesError.Gone) {
                            return@NoteEditorPage NoteWriteOutcome.Gone
                        } catch (_: Exception) {
                            return@NoteEditorPage NoteWriteOutcome.Failed(saveErrorText)
                        }
                        refreshListQuietly()
                        return@NoteEditorPage NoteWriteOutcome.Conflict(latest)
                    } catch (_: NotesError.Gone) {
                        if (current != null) {
                            notes = notes.filterNot { it.id == current.id }
                            searchResults = searchResults?.filterNot { it.id == current.id }
                        }
                        return@NoteEditorPage NoteWriteOutcome.Gone
                    } catch (_: Exception) {
                        return@NoteEditorPage NoteWriteOutcome.Failed(saveErrorText)
                    }

                    // Write succeeded: separate refresh so read failure never leaves create open for duplicate retry.
                    try {
                        notes = api.list()
                        notice = null
                    } catch (_: Exception) {
                        notice = savedRefreshErrorText
                    }
                    creating = false
                    editing = null
                    NoteWriteOutcome.Saved
                } finally {
                    busy = false
                }
            },
            onDelete = { current, opId ->
                busy = true
                try {
                    try {
                        api.delete(current, opId)
                        notes = notes.filterNot { it.id == current.id }
                        searchResults = searchResults?.filterNot { it.id == current.id }
                        notice = null
                        creating = false
                        editing = null
                        NoteWriteOutcome.Saved
                    } catch (_: NotesError.Conflict) {
                        val latest = runCatching { api.read(current.id) }.getOrNull()
                        refreshListQuietly()
                        NoteWriteOutcome.Conflict(latest)
                    } catch (_: NotesError.Gone) {
                        notes = notes.filterNot { it.id == current.id }
                        searchResults = searchResults?.filterNot { it.id == current.id }
                        creating = false
                        editing = null
                        NoteWriteOutcome.Saved
                    } catch (_: Exception) {
                        NoteWriteOutcome.Failed(saveErrorText)
                    }
                } finally {
                    busy = false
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
                        Text(it, color = LocalAttention.current, style = MaterialTheme.typography.bodySmall,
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
                            state = listState,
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
internal fun NoteEditorPage(
    initialNote: PersonalNote?,
    extras: Boolean,
    busy: Boolean,
    onBack: () -> Unit,
    onSave: suspend (current: PersonalNote?, draftId: String, draftOpId: String, title: String, body: String, category: String, pinned: Boolean) -> NoteWriteOutcome,
    onDelete: suspend (current: PersonalNote, opId: String) -> NoteWriteOutcome,
) {
    val scope = rememberCoroutineScope()
    var currentNote by remember(initialNote?.id) { mutableStateOf(initialNote) }
    var draftId by remember(initialNote?.id) { mutableStateOf(initialNote?.id ?: NotesApi.newId()) }
    var draftOpId by remember(initialNote?.id) { mutableStateOf(NotesApi.newOpId()) }
    var title by remember(initialNote?.id) { mutableStateOf(initialNote?.title.orEmpty()) }
    var category by remember(initialNote?.id) { mutableStateOf(initialNote?.category.orEmpty()) }
    var body by remember(initialNote?.id) { mutableStateOf(initialNote?.body.orEmpty()) }
    var pinned by remember(initialNote?.id) { mutableStateOf(initialNote?.pinned == true) }
    var editorError by remember(initialNote?.id) { mutableStateOf<String?>(null) }
    var conflictLatest by remember(initialNote?.id) { mutableStateOf<PersonalNote?>(null) }
    var noteGone by remember(initialNote?.id) { mutableStateOf(false) }
    var confirmDelete by remember { mutableStateOf(false) }
    var leaving by remember { mutableStateOf(false) }

    // A note removed elsewhere now exists only here.
    val changed = noteGone || title.trim() != currentNote?.title.orEmpty().trim() || category.trim() != currentNote?.category.orEmpty().trim() ||
        body != currentNote?.body.orEmpty() || pinned != (currentNote?.pinned == true)
    val problem = NotesLimits.validate(title, body, category)
    val conflictDraftText = stringResource(R.string.mexerica_notes_conflict_draft)
    val goneDraftText = stringResource(R.string.mexerica_notes_gone_draft)

    fun handleOutcome(outcome: NoteWriteOutcome) {
        when (outcome) {
            NoteWriteOutcome.Saved -> Unit
            is NoteWriteOutcome.Conflict -> {
                conflictLatest = outcome.latest
                noteGone = false
                editorError = conflictDraftText
            }
            NoteWriteOutcome.Gone -> {
                conflictLatest = null
                noteGone = true
                editorError = goneDraftText
            }
            is NoteWriteOutcome.Failed -> {
                editorError = outcome.message
            }
        }
    }

    fun triggerSave() {
        if (busy || problem != null) return
        editorError = null
        scope.launch {
            handleOutcome(onSave(currentNote, draftId, draftOpId, title, body, category, pinned))
        }
    }

    PushedPage(
        title = stringResource(if (currentNote == null) R.string.mexerica_notes_new else R.string.mexerica_notes_edit),
        onBack = { if (!busy) { if (changed) leaving = true else onBack() } },
        actions = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (currentNote != null) {
                    IconButton(onClick = { confirmDelete = true }, enabled = !busy) {
                        Icon(Icons.Outlined.Delete, contentDescription = stringResource(R.string.mexerica_delete), tint = MaterialTheme.colorScheme.error)
                    }
                }
                TextButton(
                    onClick = { triggerSave() },
                    enabled = !busy && problem == null,
                    modifier = Modifier.heightIn(min = 48.dp),
                ) {
                    Text(stringResource(R.string.mexerica_save))
                }
            }
        },
    ) {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).imePadding().navigationBarsPadding().padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            editorError?.let { errorText ->
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = MaterialTheme.colorScheme.surfaceContainer,
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                ) {
                    Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(errorText, color = LocalAttention.current, style = MaterialTheme.typography.bodySmall)
                        conflictLatest?.let { latest ->
                            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                TextButton(onClick = {
                                    currentNote = latest
                                    title = latest.title
                                    category = latest.category
                                    body = latest.body
                                    pinned = latest.pinned
                                    draftOpId = NotesApi.newOpId()
                                    conflictLatest = null
                                    editorError = null
                                }) {
                                    Text(stringResource(R.string.mexerica_load_latest))
                                }
                                Button(enabled = !busy && problem == null, onClick = {
                                    currentNote = latest
                                    draftOpId = NotesApi.newOpId()
                                    conflictLatest = null
                                    editorError = null
                                    triggerSave()
                                }) {
                                    Text(stringResource(R.string.mexerica_save_mine))
                                }
                            }
                        }
                        if (noteGone) {
                            Button(enabled = !busy && problem == null, onClick = {
                                currentNote = null
                                draftId = NotesApi.newId()
                                draftOpId = NotesApi.newOpId()
                                noteGone = false
                                editorError = null
                                triggerSave()
                            }) {
                                Text(stringResource(R.string.mexerica_notes_save_as_new))
                            }
                        }
                    }
                }
            }

            val titleOver = title.trim().length > NotesLimits.MAX_TITLE
            OutlinedTextField(
                enabled = !busy,
                value = title,
                onValueChange = { title = it },
                label = { Text(stringResource(R.string.mexerica_notes_title_label)) },
                isError = titleOver,
                supportingText = if (titleOver) {
                    { Text(stringResource(R.string.mexerica_limit_exceeded, title.trim().length, NotesLimits.MAX_TITLE)) }
                } else null,
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )

            val catOver = category.trim().length > NotesLimits.MAX_CATEGORY
            OutlinedTextField(
                enabled = !busy,
                value = category,
                onValueChange = { category = it },
                label = { Text(stringResource(R.string.mexerica_notes_category_label)) },
                isError = catOver,
                supportingText = if (catOver) {
                    { Text(stringResource(R.string.mexerica_limit_exceeded, category.trim().length, NotesLimits.MAX_CATEGORY)) }
                } else null,
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            if (extras) {
                Row(Modifier.fillMaxWidth().heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(stringResource(R.string.mexerica_notes_pin), Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge)
                    Switch(checked = pinned, enabled = !busy, onCheckedChange = { pinned = it })
                }
            }

            val bodyOver = body.length > NotesLimits.MAX_BODY
            OutlinedTextField(
                enabled = !busy,
                value = body,
                onValueChange = { body = it },
                label = { Text(stringResource(R.string.mexerica_notes_body_label)) },
                isError = bodyOver,
                supportingText = if (bodyOver) {
                    { Text(stringResource(R.string.mexerica_limit_exceeded, body.length, NotesLimits.MAX_BODY)) }
                } else null,
                minLines = 8,
                modifier = Modifier.fillMaxWidth(),
            )
        }
    }

    if (leaving) DiscardChangesDialog(onKeep = { leaving = false }, onDiscard = { leaving = false; onBack() })
    if (confirmDelete && currentNote != null) {
        val target = currentNote!!
        AlertDialog(
            onDismissRequest = { confirmDelete = false },
            text = { Text(stringResource(R.string.mexerica_notes_delete_confirm)) },
            confirmButton = {
                TextButton(onClick = {
                    confirmDelete = false
                    scope.launch { handleOutcome(onDelete(target, NotesApi.newOpId())) }
                }) {
                    Text(stringResource(R.string.mexerica_delete), color = MaterialTheme.colorScheme.error)
                }
            },
            dismissButton = {
                TextButton(onClick = { confirmDelete = false }) { Text(stringResource(R.string.cancel)) }
            },
        )
    }
}
