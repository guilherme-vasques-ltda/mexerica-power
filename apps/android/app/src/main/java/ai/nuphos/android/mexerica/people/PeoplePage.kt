package ai.nuphos.android.mexerica.people

import ai.nuphos.android.R
import ai.nuphos.android.ui.profile.PushedPage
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

private enum class PeoplePhase { Loading, Unavailable, Ready, Error }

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
    var busy by remember(api) { mutableStateOf(false) }

    val loadErrorText = stringResource(R.string.mexerica_people_load_error)
    val saveErrorText = stringResource(R.string.mexerica_people_save_error)
    val conflictText = stringResource(R.string.mexerica_people_conflict)

    suspend fun reload() {
        phase = PeoplePhase.Loading
        notice = null
        val caps = api.capability()
        if (caps == null) {
            capabilities = null
            people = emptyList()
            phase = PeoplePhase.Unavailable
            return
        }
        capabilities = caps
        try {
            people = api.snapshot()
            phase = PeoplePhase.Ready
        } catch (_: PeopleError.Unavailable) {
            phase = PeoplePhase.Unavailable
        } catch (_: Exception) {
            phase = PeoplePhase.Error
        }
    }

    LaunchedEffect(api) { reload() }

    if (creating || editing != null) {
        val caps = capabilities ?: PeopleCapabilities(null, extras = false, history = false)
        PersonEditorPage(
            existing = editing,
            extras = caps.extras,
            busy = busy,
            onBack = { creating = false; editing = null },
            onSave = { name, relation, contact, notes ->
                scope.launch {
                    busy = true
                    try {
                        val current = editing
                        if (current != null) api.edit(current, name, relation, contact, notes, caps)
                        else api.create(name, relation, contact, notes, caps)
                        people = api.snapshot()
                        creating = false
                        editing = null
                        notice = null
                    } catch (_: PeopleError.Conflict) {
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
            onAddHistory = { text ->
                scope.launch {
                    busy = true
                    try {
                        api.addHistory(opened, text, caps)
                        people = api.snapshot()
                    } catch (_: PeopleError.Conflict) {
                        notice = conflictText
                        reload()
                    } catch (_: Exception) {
                        notice = saveErrorText
                    } finally {
                        busy = false
                    }
                }
            },
            onOpenConversation = { sessionId ->
                onBack()
                openConversation(sessionId)
            },
            onDelete = {
                scope.launch {
                    busy = true
                    try {
                        api.delete(opened)
                        people = people.filterNot { it.id == opened.id }
                        selectedId = null
                    } catch (_: PeopleError.Conflict) {
                        notice = conflictText
                        reload()
                        selectedId = null
                    } catch (_: Exception) {
                        notice = saveErrorText
                    } finally {
                        busy = false
                    }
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
                        Text(it, color = MaterialTheme.colorScheme.tertiary, style = MaterialTheme.typography.bodySmall,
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
                                                person.log.firstOrNull()?.text?.takeIf(String::isNotBlank) ?: person.contact?.takeIf(String::isNotBlank),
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
    onAddHistory: (String) -> Unit,
    onOpenConversation: (String) -> Unit,
    onDelete: () -> Unit,
) {
    var historyDraft by remember(person.id) { mutableStateOf("") }
    var confirmDelete by remember { mutableStateOf(false) }

    PushedPage(
        title = person.name,
        onBack = onBack,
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
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).navigationBarsPadding().padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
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
                                    value = historyDraft,
                                    onValueChange = { historyDraft = it },
                                    placeholder = { Text(stringResource(R.string.mexerica_people_add_history)) },
                                    singleLine = true,
                                    modifier = Modifier.weight(1f),
                                )
                                Button(
                                    onClick = {
                                        val text = historyDraft.trim()
                                        if (text.isNotEmpty()) {
                                            onAddHistory(text)
                                            historyDraft = ""
                                        }
                                    },
                                    enabled = !busy && historyDraft.isNotBlank(),
                                    modifier = Modifier.heightIn(min = 48.dp),
                                ) {
                                    Text(stringResource(R.string.mexerica_add))
                                }
                            }
                        }
                        if (person.log.isEmpty()) {
                            Text(stringResource(R.string.mexerica_people_no_history), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        } else {
                            person.log.forEach { entry ->
                                Surface(shape = RoundedCornerShape(10.dp), color = MaterialTheme.colorScheme.surfaceVariant) {
                                    Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                        Text(entry.text, style = MaterialTheme.typography.bodyMedium)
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

@Composable
private fun PersonEditorPage(
    existing: PersonalPerson?,
    extras: Boolean,
    busy: Boolean,
    onBack: () -> Unit,
    onSave: (name: String, relation: String, contact: String, notes: String) -> Unit,
) {
    var name by remember(existing) { mutableStateOf(existing?.name.orEmpty()) }
    var relation by remember(existing) { mutableStateOf(existing?.relation.orEmpty()) }
    var contact by remember(existing) { mutableStateOf(existing?.contact.orEmpty()) }
    var notes by remember(existing) { mutableStateOf(existing?.notes.orEmpty()) }

    PushedPage(
        title = stringResource(if (existing == null) R.string.mexerica_people_new else R.string.mexerica_people_edit),
        onBack = onBack,
        actions = {
            TextButton(
                onClick = { onSave(name, relation, contact, notes) },
                enabled = !busy && name.isNotBlank(),
                modifier = Modifier.heightIn(min = 48.dp),
            ) {
                Text(stringResource(R.string.mexerica_save))
            }
        },
    ) {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).navigationBarsPadding().padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            OutlinedTextField(value = name, onValueChange = { name = it }, label = { Text(stringResource(R.string.mexerica_people_name_label)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(value = relation, onValueChange = { relation = it }, label = { Text(stringResource(R.string.mexerica_people_relation_label)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
            if (extras) {
                OutlinedTextField(value = contact, onValueChange = { contact = it }, label = { Text(stringResource(R.string.mexerica_people_contact_label)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
            }
            OutlinedTextField(value = notes, onValueChange = { notes = it }, label = { Text(stringResource(R.string.mexerica_drawer_notes)) }, minLines = 6, modifier = Modifier.fillMaxWidth())
        }
    }
}
