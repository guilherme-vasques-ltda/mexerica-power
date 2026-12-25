package ai.nuphos.android.mexerica.people

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.files.DiscardChangesDialog
import ai.nuphos.android.ui.profile.PushedPage
import ai.nuphos.android.ui.theme.LocalAttention
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

private enum class PeoplePhase { Loading, Unavailable, Ready, Error }

internal sealed interface PersonWriteOutcome {
    data object Saved : PersonWriteOutcome
    data class Conflict(val latest: PersonalPerson?) : PersonWriteOutcome
    data class Failed(val message: String) : PersonWriteOutcome
}

private fun formatHistoryTimestamp(iso: String): String = runCatching {
    val instant = Instant.parse(iso)
    DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.SHORT)
        .withZone(ZoneId.systemDefault())
        .format(instant)
}.getOrDefault("")

@Composable
fun MexericaPeoplePage(
    token: String,
    teamId: String,
    userId: String,
    openConversation: (String) -> Unit,
    onBack: () -> Unit,
) {
    val api = remember(token, teamId, userId) { PeopleApi(token, teamId, userId) }
    val scope = rememberCoroutineScope()
    var phase by remember(api) { mutableStateOf(PeoplePhase.Loading) }
    var capabilities by remember(api) { mutableStateOf<PeopleCapabilities?>(null) }
    var people by remember(api) { mutableStateOf<List<PersonalPerson>>(emptyList()) }
    var query by remember(api) { mutableStateOf("") }
    var notice by remember(api) { mutableStateOf<String?>(null) }
    var selectedId by remember(api) { mutableStateOf<String?>(null) }
    var creating by remember(api) { mutableStateOf(false) }
    var editing by remember(api) { mutableStateOf<PersonalPerson?>(null) }
    val listState = rememberLazyListState()
    var busy by remember(api) { mutableStateOf(false) }

    val loadErrorText = stringResource(R.string.mexerica_people_load_error)
    val saveErrorText = stringResource(R.string.mexerica_people_save_error)
    val savedRefreshErrorText = stringResource(R.string.mexerica_saved_refresh_error)

    suspend fun reload(preserveNotice: Boolean = false) {
        phase = PeoplePhase.Loading
        if (!preserveNotice) notice = null
        try {
            val caps = api.capability()
            capabilities = caps
            people = api.snapshot()
            phase = PeoplePhase.Ready
        } catch (_: PeopleError.Unavailable) {
            capabilities = null
            people = emptyList()
            phase = PeoplePhase.Unavailable
        } catch (_: Exception) {
            phase = PeoplePhase.Error
        }
    }

    suspend fun refreshSnapshotQuietly(): List<PersonalPerson>? = runCatching { api.snapshot() }.getOrNull()?.also {
        people = it
    }

    LaunchedEffect(api) { reload() }

    if (creating || editing != null) {
        val caps = capabilities ?: PeopleCapabilities(null, extras = false, history = false)
        PersonEditorPage(
            initialPerson = editing,
            extras = caps.extras,
            busy = busy,
            onBack = { creating = false; editing = null },
            onSave = { current, draftId, draftOpId, name, relation, contact, notes ->
                busy = true
                try {
                    try {
                        if (current != null) {
                            api.edit(current, draftOpId, name, relation, contact, notes, caps)
                        } else {
                            api.create(draftId, draftOpId, name, relation, contact, notes, caps)
                        }
                    } catch (_: PeopleError.Conflict) {
                        val updated = refreshSnapshotQuietly() ?: return@PersonEditorPage PersonWriteOutcome.Failed(saveErrorText)
                        val latest = updated.firstOrNull { it.id == (current?.id ?: draftId) }
                        return@PersonEditorPage PersonWriteOutcome.Conflict(latest)
                    } catch (_: Exception) {
                        return@PersonEditorPage PersonWriteOutcome.Failed(saveErrorText)
                    }

                    // Write succeeded: separate refresh so read failure never leaves create open for duplicate retry.
                    try {
                        people = api.snapshot()
                        notice = null
                    } catch (_: Exception) {
                        notice = savedRefreshErrorText
                    }
                    creating = false
                    editing = null
                    PersonWriteOutcome.Saved
                } finally {
                    busy = false
                }
            },
        )
        return
    }

    val opened = selectedId?.let { id -> people.firstOrNull { it.id == id } }
    if (opened != null) {
        val caps = capabilities ?: PeopleCapabilities(null, extras = false, history = false)
        PersonDetailPage(
            person = opened,
            caps = caps,
            busy = busy,
            onBack = { selectedId = null },
            onEdit = { editing = opened },
            onAddHistory = { draft ->
                busy = true
                try {
                    try {
                        api.addHistory(opened, draft, caps)
                    } catch (_: PeopleError.Conflict) {
                        val updated = refreshSnapshotQuietly() ?: return@PersonDetailPage PersonWriteOutcome.Failed(saveErrorText)
                        return@PersonDetailPage PersonWriteOutcome.Conflict(updated.firstOrNull { it.id == opened.id })
                    } catch (_: Exception) {
                        return@PersonDetailPage PersonWriteOutcome.Failed(saveErrorText)
                    }

                    try {
                        people = api.snapshot()
                        notice = null
                    } catch (_: Exception) {
                        notice = savedRefreshErrorText
                    }
                    PersonWriteOutcome.Saved
                } finally {
                    busy = false
                }
            },
            onOpenConversation = { sessionId ->
                onBack()
                openConversation(sessionId)
            },
            onDelete = { opId ->
                busy = true
                try {
                    try {
                        api.delete(opened, opId)
                        people = people.filterNot { it.id == opened.id }
                        selectedId = null
                        PersonWriteOutcome.Saved
                    } catch (_: PeopleError.Conflict) {
                        val updated = refreshSnapshotQuietly()
                        PersonWriteOutcome.Conflict((updated ?: people).firstOrNull { it.id == opened.id })
                    } catch (_: Exception) {
                        PersonWriteOutcome.Failed(saveErrorText)
                    }
                } finally {
                    busy = false
                }
            },
        )
        return
    }

    PushedPage(
        title = stringResource(R.string.mexerica_drawer_people),
        onBack = onBack,
        titleTag = "mexerica-people-title",
        actions = {
            if (phase == PeoplePhase.Ready) {
                IconButton(onClick = { creating = true }, modifier = Modifier.testTag("people-add")) {
                    Icon(Icons.Outlined.Add, contentDescription = stringResource(R.string.mexerica_people_new))
                }
            }
        },
    ) {
        when (phase) {
            PeoplePhase.Loading -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator()
            }

            PeoplePhase.Unavailable -> Column(
                Modifier.fillMaxSize().padding(32.dp),
                verticalArrangement = Arrangement.Center,
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Icon(painterResource(R.drawable.mexerica_home_people), null, Modifier.size(36.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                Spacer(Modifier.height(12.dp))
                Text(stringResource(R.string.mexerica_people_unavailable_title), style = MaterialTheme.typography.titleMedium)
                Spacer(Modifier.height(6.dp))
                Text(stringResource(R.string.mexerica_people_unavailable_body), style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
            }

            PeoplePhase.Error -> Column(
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

            PeoplePhase.Ready -> {
                val visible = remember(people, query) {
                    val trimmed = query.trim()
                    people.sortedBy { it.name.lowercase() }.filter { p ->
                        trimmed.isEmpty() ||
                            p.name.contains(trimmed, ignoreCase = true) ||
                            p.relation.contains(trimmed, ignoreCase = true) ||
                            p.contact.orEmpty().contains(trimmed, ignoreCase = true)
                    }
                }
                Column(Modifier.fillMaxSize()) {
                    OutlinedTextField(
                        value = query,
                        onValueChange = { query = it },
                        singleLine = true,
                        leadingIcon = { Icon(Icons.Outlined.Search, null) },
                        placeholder = { Text(stringResource(R.string.mexerica_people_search)) },
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
                    )
                    notice?.let {
                        Text(it, color = LocalAttention.current, style = MaterialTheme.typography.bodySmall,
                            modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp))
                    }
                    if (visible.isEmpty()) {
                        Column(
                            Modifier.fillMaxSize().padding(32.dp),
                            verticalArrangement = Arrangement.Center,
                            horizontalAlignment = Alignment.CenterHorizontally,
                        ) {
                            Icon(painterResource(R.drawable.mexerica_home_people), null, Modifier.size(36.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                            Spacer(Modifier.height(12.dp))
                            Text(
                                stringResource(if (query.isBlank()) R.string.mexerica_people_empty_title else R.string.mexerica_people_no_match),
                                style = MaterialTheme.typography.titleMedium,
                            )
                            Spacer(Modifier.height(6.dp))
                            Text(stringResource(R.string.mexerica_people_empty_body), style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
                            if (query.isBlank()) {
                                Spacer(Modifier.height(14.dp))
                                Button(onClick = { creating = true }, modifier = Modifier.heightIn(min = 48.dp)) {
                                    Text(stringResource(R.string.mexerica_people_new))
                                }
                            }
                        }
                    } else {
                        LazyColumn(
                            Modifier.fillMaxSize().navigationBarsPadding(),
                            state = listState,
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                            contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp),
                        ) {
                            items(visible, key = { it.id }) { person ->
                                Surface(
                                    shape = RoundedCornerShape(14.dp),
                                    color = MaterialTheme.colorScheme.surfaceContainer,
                                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                                    modifier = Modifier.fillMaxWidth().clickable { selectedId = person.id },
                                ) {
                                    Row(
                                        Modifier.padding(horizontal = 14.dp, vertical = 12.dp).heightIn(min = 40.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                                    ) {
                                        Box(
                                            Modifier.size(40.dp).clip(RoundedCornerShape(12.dp)).background(MaterialTheme.colorScheme.surfaceVariant),
                                            contentAlignment = Alignment.Center,
                                        ) {
                                            Text(person.initials, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold)
                                        }
                                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                            Text(person.name, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                            val sub = listOfNotNull(
                                                person.relation.takeIf(String::isNotBlank),
                                                person.log.lastOrNull()?.text?.takeIf(String::isNotBlank) ?: person.contact?.takeIf(String::isNotBlank),
                                            ).joinToString(" · ")
                                            if (sub.isNotBlank()) {
                                                Text(sub, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
                                                    maxLines = 1, overflow = TextOverflow.Ellipsis)
                                            }
                                        }
                                        Icon(painterResource(R.drawable.mexerica_home_chev_r), null, Modifier.size(16.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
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
private fun PersonDetailPage(
    person: PersonalPerson,
    caps: PeopleCapabilities,
    busy: Boolean,
    onBack: () -> Unit,
    onEdit: () -> Unit,
    onAddHistory: suspend (draft: HistoryDraft) -> PersonWriteOutcome,
    onOpenConversation: (String) -> Unit,
    onDelete: suspend (opId: String) -> PersonWriteOutcome,
) {
    val scope = rememberCoroutineScope()
    var historyDraft by remember(person.id) { mutableStateOf("") }
    var pendingHistory by remember(person.id) { mutableStateOf<HistoryDraft?>(null) }
    var detailError by remember(person.id) { mutableStateOf<String?>(null) }
    var confirmDelete by remember { mutableStateOf(false) }

    val historyProblem = PeopleLimits.validateHistory(historyDraft)
    val historyOver = historyDraft.trim().length > PeopleLimits.MAX_LOG_TEXT
    val historyConflictText = stringResource(R.string.mexerica_people_history_conflict)
    val deleteConflictText = stringResource(R.string.mexerica_people_conflict)

    PushedPage(
        title = person.name,
        onBack = { if (!busy) onBack() },
        actions = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = onEdit, enabled = !busy) {
                    Icon(Icons.Outlined.Edit, contentDescription = stringResource(R.string.mexerica_edit))
                }
                IconButton(onClick = { confirmDelete = true }, enabled = !busy) {
                    Icon(Icons.Outlined.Delete, contentDescription = stringResource(R.string.mexerica_delete), tint = MaterialTheme.colorScheme.error)
                }
            }
        },
    ) {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).imePadding().navigationBarsPadding().padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            detailError?.let { message ->
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = MaterialTheme.colorScheme.surfaceContainer,
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                ) {
                    Text(message, color = LocalAttention.current, style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier.fillMaxWidth().padding(12.dp))
                }
            }

            Surface(shape = RoundedCornerShape(16.dp), color = MaterialTheme.colorScheme.surfaceContainer, border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)) {
                Row(Modifier.fillMaxWidth().padding(16.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                    Box(Modifier.size(48.dp).clip(RoundedCornerShape(14.dp)).background(MaterialTheme.colorScheme.surfaceVariant), contentAlignment = Alignment.Center) {
                        Text(person.initials, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                    }
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(person.name, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                        if (person.relation.isNotBlank()) Text(person.relation, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        if (!person.contact.isNullOrBlank()) Text(person.contact, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }

            if (caps.history || person.log.isNotEmpty()) {
                Surface(shape = RoundedCornerShape(16.dp), color = MaterialTheme.colorScheme.surfaceContainer, border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)) {
                    Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text(stringResource(R.string.mexerica_people_history), style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                        if (caps.history) {
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                OutlinedTextField(
                                    enabled = !busy,
                                    value = historyDraft,
                                    onValueChange = { historyDraft = it },
                                    placeholder = { Text(stringResource(R.string.mexerica_people_add_history)) },
                                    isError = historyOver,
                                    singleLine = true,
                                    modifier = Modifier.weight(1f),
                                )
                                Button(
                                    onClick = {
                                        val draft = pendingHistory?.takeIf { it.entry.text == historyDraft.trim() }
                                            ?: HistoryDraft(historyDraft)
                                        pendingHistory = draft
                                        detailError = null
                                        scope.launch {
                                            when (val outcome = onAddHistory(draft)) {
                                                PersonWriteOutcome.Saved -> {
                                                    if (historyDraft.trim() == draft.entry.text) historyDraft = ""
                                                    pendingHistory = null
                                                    detailError = null
                                                }
                                                is PersonWriteOutcome.Conflict -> {
                                                    pendingHistory = null
                                                    detailError = historyConflictText
                                                }
                                                is PersonWriteOutcome.Failed -> {
                                                    detailError = outcome.message
                                                }
                                            }
                                        }
                                    },
                                    enabled = !busy && historyProblem == null,
                                    modifier = Modifier.heightIn(min = 48.dp),
                                ) {
                                    Text(stringResource(R.string.mexerica_add))
                                }
                            }
                            if (historyOver) {
                                Text(
                                    stringResource(R.string.mexerica_limit_exceeded, historyDraft.trim().length, PeopleLimits.MAX_LOG_TEXT),
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.error,
                                )
                            }
                        }
                        if (person.log.isEmpty()) {
                            Text(stringResource(R.string.mexerica_people_no_history), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        } else {
                            person.log.asReversed().forEach { entry ->
                                val formattedDate = remember(entry.at) { formatHistoryTimestamp(entry.at) }
                                Surface(shape = RoundedCornerShape(10.dp), color = MaterialTheme.colorScheme.surfaceVariant) {
                                    Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                        Text(entry.text, style = MaterialTheme.typography.bodyMedium)
                                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                            if (formattedDate.isNotEmpty()) {
                                                Text(
                                                    formattedDate,
                                                    style = MaterialTheme.typography.labelSmall,
                                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                                )
                                            }
                                            Spacer(Modifier.weight(1f))
                                            entry.sessionId?.let { sessionId ->
                                                TextButton(onClick = { onOpenConversation(sessionId) }) {
                                                    Text(stringResource(R.string.mexerica_open_conversation))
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

            if (person.notes.isNotBlank()) {
                Surface(shape = RoundedCornerShape(16.dp), color = MaterialTheme.colorScheme.surfaceContainer, border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)) {
                    Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(stringResource(R.string.mexerica_drawer_notes), style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                        Text(person.notes, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }
    }

    if (confirmDelete) {
        AlertDialog(
            onDismissRequest = { confirmDelete = false },
            text = { Text(stringResource(R.string.mexerica_people_delete_confirm)) },
            confirmButton = {
                TextButton(onClick = {
                    confirmDelete = false
                    scope.launch {
                        when (val outcome = onDelete(PeopleApi.newOpId())) {
                            PersonWriteOutcome.Saved -> Unit
                            is PersonWriteOutcome.Conflict -> detailError = deleteConflictText
                            is PersonWriteOutcome.Failed -> detailError = outcome.message
                        }
                    }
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

@Composable
internal fun PersonEditorPage(
    initialPerson: PersonalPerson?,
    extras: Boolean,
    busy: Boolean,
    onBack: () -> Unit,
    onSave: suspend (current: PersonalPerson?, draftId: String, draftOpId: String, name: String, relation: String, contact: String, notes: String) -> PersonWriteOutcome,
) {
    val scope = rememberCoroutineScope()
    var currentPerson by remember(initialPerson?.id) { mutableStateOf(initialPerson) }
    var draftId by remember(initialPerson?.id) { mutableStateOf(initialPerson?.id ?: PeopleApi.newId()) }
    var draftOpId by remember(initialPerson?.id) { mutableStateOf(PeopleApi.newOpId()) }
    var name by remember(initialPerson?.id) { mutableStateOf(initialPerson?.name.orEmpty()) }
    var relation by remember(initialPerson?.id) { mutableStateOf(initialPerson?.relation.orEmpty()) }
    var contact by remember(initialPerson?.id) { mutableStateOf(initialPerson?.contact.orEmpty()) }
    var notes by remember(initialPerson?.id) { mutableStateOf(initialPerson?.notes.orEmpty()) }
    var editorError by remember(initialPerson?.id) { mutableStateOf<String?>(null) }
    var conflictLatest by remember(initialPerson?.id) { mutableStateOf<PersonalPerson?>(null) }
    var removedElsewhere by remember(initialPerson?.id) { mutableStateOf(false) }
    var leaving by remember { mutableStateOf(false) }

    // A contact removed elsewhere now exists only here.
    val changed = removedElsewhere || name.trim() != currentPerson?.name.orEmpty().trim() || relation.trim() != currentPerson?.relation.orEmpty().trim() ||
        contact.trim() != currentPerson?.contact.orEmpty().trim() || notes != currentPerson?.notes.orEmpty()

    val problem = PeopleLimits.validatePerson(name, relation, contact, notes)
    val conflictDraftText = stringResource(R.string.mexerica_people_conflict_draft)
    val goneDraftText = stringResource(R.string.mexerica_people_gone_draft)

    fun triggerSave() {
        if (busy || problem != null) return
        editorError = null
        scope.launch {
            when (val outcome = onSave(currentPerson, draftId, draftOpId, name, relation, contact, notes)) {
                PersonWriteOutcome.Saved -> Unit
                is PersonWriteOutcome.Conflict -> {
                    conflictLatest = outcome.latest
                    removedElsewhere = outcome.latest == null && currentPerson != null
                    editorError = if (outcome.latest != null) conflictDraftText else goneDraftText
                }
                is PersonWriteOutcome.Failed -> editorError = outcome.message
            }
        }
    }

    PushedPage(
        title = stringResource(if (currentPerson == null) R.string.mexerica_people_new else R.string.mexerica_people_edit),
        onBack = { if (!busy) { if (changed) leaving = true else onBack() } },
        actions = {
            TextButton(
                onClick = { triggerSave() },
                enabled = !busy && problem == null,
                modifier = Modifier.heightIn(min = 48.dp),
            ) {
                Text(stringResource(R.string.mexerica_save))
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
                                    currentPerson = latest
                                    name = latest.name
                                    relation = latest.relation
                                    contact = latest.contact.orEmpty()
                                    notes = latest.notes
                                    draftOpId = PeopleApi.newOpId()
                                    conflictLatest = null
                                    editorError = null
                                }) {
                                    Text(stringResource(R.string.mexerica_load_latest))
                                }
                                Button(enabled = !busy && problem == null, onClick = {
                                    currentPerson = latest
                                    draftOpId = PeopleApi.newOpId()
                                    conflictLatest = null
                                    editorError = null
                                    triggerSave()
                                }) {
                                    Text(stringResource(R.string.mexerica_save_mine))
                                }
                            }
                        }
                        if (removedElsewhere) {
                            Button(enabled = !busy && problem == null, onClick = {
                                currentPerson = null
                                draftId = PeopleApi.newId()
                                draftOpId = PeopleApi.newOpId()
                                removedElsewhere = false
                                editorError = null
                                triggerSave()
                            }) {
                                Text(stringResource(R.string.mexerica_people_save_as_new))
                            }
                        }
                    }
                }
            }

            val nameOver = name.trim().length > PeopleLimits.MAX_NAME
            OutlinedTextField(
                enabled = !busy,
                value = name,
                onValueChange = { name = it },
                label = { Text(stringResource(R.string.mexerica_people_name_label)) },
                isError = nameOver,
                supportingText = if (nameOver) {
                    { Text(stringResource(R.string.mexerica_limit_exceeded, name.trim().length, PeopleLimits.MAX_NAME)) }
                } else null,
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )

            val relOver = relation.trim().length > PeopleLimits.MAX_RELATION
            OutlinedTextField(
                enabled = !busy,
                value = relation,
                onValueChange = { relation = it },
                label = { Text(stringResource(R.string.mexerica_people_relation_label)) },
                isError = relOver,
                supportingText = if (relOver) {
                    { Text(stringResource(R.string.mexerica_limit_exceeded, relation.trim().length, PeopleLimits.MAX_RELATION)) }
                } else null,
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )

            if (extras) {
                val contactOver = contact.trim().length > PeopleLimits.MAX_CONTACT
                OutlinedTextField(
                    enabled = !busy,
                    value = contact,
                    onValueChange = { contact = it },
                    label = { Text(stringResource(R.string.mexerica_people_contact_label)) },
                    isError = contactOver,
                    supportingText = if (contactOver) {
                        { Text(stringResource(R.string.mexerica_limit_exceeded, contact.trim().length, PeopleLimits.MAX_CONTACT)) }
                    } else null,
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
            }

            val notesOver = notes.length > PeopleLimits.MAX_NOTES
            OutlinedTextField(
                enabled = !busy,
                value = notes,
                onValueChange = { notes = it },
                label = { Text(stringResource(R.string.mexerica_drawer_notes)) },
                isError = notesOver,
                supportingText = if (notesOver) {
                    { Text(stringResource(R.string.mexerica_limit_exceeded, notes.length, PeopleLimits.MAX_NOTES)) }
                } else null,
                minLines = 6,
                modifier = Modifier.fillMaxWidth(),
            )
        }
    }

    if (leaving) DiscardChangesDialog(onKeep = { leaving = false }, onDiscard = { leaving = false; onBack() })
}
