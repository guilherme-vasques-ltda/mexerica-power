package ai.nuphos.android.mexerica.projects

import ai.nuphos.android.R
import ai.nuphos.android.data.NuphosApi
import ai.nuphos.android.mexerica.files.DiscardChangesDialog
import ai.nuphos.android.mexerica.home.MexericaHome
import ai.nuphos.android.model.AgentConversation
import ai.nuphos.android.model.TeamMember
import ai.nuphos.android.session.AgentStore
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.Folder
import androidx.compose.material.icons.outlined.KeyboardArrowDown
import androidx.compose.material.icons.outlined.KeyboardArrowUp
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.SheetValue
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch

/** The project the next new task opens in, for one workspace. */
data class NextProject(val teamId: String, val id: String, val name: String)

/** Above the Tasks list: the team's projects, when the server keeps them. */
@Composable
fun ProjectsEntry(home: MexericaHome) {
    val state = home.projects ?: return
    if (!state.supported) return
    Row(
        Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp).clip(RoundedCornerShape(15.dp))
            .background(MaterialTheme.colorScheme.secondaryContainer).clickable { state.listOpen = true }.heightIn(min = 48.dp)
            .padding(horizontal = 16.dp).testTag("projects-entry"),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Icon(painterResource(R.drawable.task_project), null, Modifier.size(20.dp))
        Text(stringResource(R.string.mexerica_projects_title), Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge)
        Text(state.projects.size.toString(), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Icon(painterResource(R.drawable.mexerica_home_chev_r), null, Modifier.size(15.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/** In the new task sheet: the project it opens in, which a tap on ✕ takes away. */
@Composable
fun NextProjectChip(store: AgentStore) {
    DisposableEffect(store) { onDispose { store.nextProject = null } }
    val next = store.nextProject?.takeIf { it.teamId == store.selectedTeam?.id } ?: return
    AssistChip(
        onClick = { store.nextProject = null },
        label = { Text(next.name, maxLines = 1, overflow = TextOverflow.Ellipsis) },
        leadingIcon = { Icon(painterResource(R.drawable.ic_resource_github), null, Modifier.size(16.dp)) },
        trailingIcon = { Icon(Icons.Outlined.Close, stringResource(R.string.mexerica_projects_leave), Modifier.size(16.dp)) },
        modifier = Modifier.padding(end = 4.dp).testTag("new-task-project"),
    )
}

/** The projects' sheets: the list, one project, the form, and the server's word on a refused change. */
@Composable
fun ProjectsOverlays(home: MexericaHome, store: AgentStore, newTask: (() -> Unit)?) {
    val state = home.projects ?: return
    if (!state.supported) return
    val teamId = home.teamId ?: return
    if (state.listOpen) ProjectListSheet(state, teamId)
    state.opened?.let { project ->
        ProjectSheet(state, project, store.conversations + store.bots,
            onNewTask = newTask?.let { open -> {
                store.nextProject = NextProject(teamId, project.id, project.name)
                state.opened = null
                state.listOpen = false
                open()
            } })
    }
    if (state.creating || state.editing != null) ProjectFormSheet(state, home.token, teamId)
    RefusedChange(state)
}

@Composable
private fun RefusedChange(state: ProjectsState) {
    val code = state.error ?: return
    val reason = when (code) {
        ProjectsContract.BOT_SHARED -> R.string.mexerica_projects_shared_bots
        ProjectsContract.CHANGED -> R.string.mexerica_projects_changed
        else -> R.string.mexerica_projects_failed
    }
    AlertDialog(
        onDismissRequest = { state.error = null },
        text = { Text(stringResource(reason)) },
        confirmButton = { TextButton(onClick = { state.error = null }) { Text(stringResource(R.string.chats_ok)) } },
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ProjectListSheet(state: ProjectsState, teamId: String) {
    val context = LocalContext.current
    val order = remember(context) { ProjectOrder.shared(context) }
    val shown = order.arrange(state.projects, teamId)
    fun move(from: Int, to: Int) = order.place(shown.map { it.id }.toMutableList().apply { add(to, removeAt(from)) }, teamId)
    ModalBottomSheet(onDismissRequest = { state.listOpen = false; state.arranging = false }) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).navigationBarsPadding().testTag("projects-sheet")) {
            Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).padding(start = 24.dp, end = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(stringResource(R.string.mexerica_projects_title), Modifier.weight(1f), style = MaterialTheme.typography.titleLarge)
                if (shown.size > 1) TextButton(onClick = { state.arranging = !state.arranging }, modifier = Modifier.testTag("projects-sort")) {
                    Text(stringResource(if (state.arranging) R.string.done else R.string.mexerica_look_sort))
                }
            }
            if (state.projects.isEmpty()) Text(stringResource(R.string.mexerica_projects_empty), style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(horizontal = 24.dp, vertical = 8.dp))
            shown.forEachIndexed { index, project ->
                val pinned = order.isPinned(project.id, teamId)
                Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).clickable(enabled = !state.arranging) { state.opened = project }.padding(start = 24.dp, end = 12.dp)
                    .testTag("project-row:${project.id}"), verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                    Icon(Icons.Outlined.Folder, null, Modifier.size(24.dp))
                    Column(Modifier.weight(1f)) {
                        Text(project.name, style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(pluralStringResource(R.plurals.mexerica_projects_repos_count, project.repos.size, project.repos.size), style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    // Pinned ones stay first, so each moves only among its own kind.
                    if (state.arranging) {
                        fun near(step: Int) = shown.getOrNull(index + step)?.let { order.isPinned(it.id, teamId) == pinned } == true
                        IconButton(onClick = { move(index, index - 1) }, enabled = near(-1), modifier = Modifier.testTag("project-up:${project.id}")) {
                            Icon(Icons.Outlined.KeyboardArrowUp, stringResource(R.string.mexerica_look_move_up))
                        }
                        IconButton(onClick = { move(index, index + 1) }, enabled = near(1), modifier = Modifier.testTag("project-down:${project.id}")) {
                            Icon(Icons.Outlined.KeyboardArrowDown, stringResource(R.string.mexerica_look_move_down))
                        }
                        IconButton(onClick = { order.togglePin(project.id, teamId) }, modifier = Modifier.testTag("project-pin:${project.id}")) {
                            Icon(painterResource(if (pinned) R.drawable.bot_pin_off else R.drawable.bot_pin),
                                stringResource(if (pinned) R.string.pins_unpin else R.string.pins_pin), Modifier.size(20.dp))
                        }
                    } else if (pinned) Icon(painterResource(R.drawable.bot_pin), stringResource(R.string.mexerica_look_pinned),
                        Modifier.padding(end = 12.dp).size(16.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            if (!state.arranging) OutlinedButton(onClick = { state.creating = true }, modifier = Modifier.padding(24.dp).testTag("projects-new")) {
                Icon(Icons.Outlined.Add, null, Modifier.size(18.dp))
                Spacer(Modifier.width(8.dp))
                Text(stringResource(R.string.mexerica_projects_new))
            }
        }
    }
}

@Composable
private fun visibilityLabel(visibility: ProjectVisibility) = stringResource(when (visibility) {
    ProjectVisibility.Team -> R.string.mexerica_projects_who_team
    ProjectVisibility.Private -> R.string.mexerica_projects_who_me
    ProjectVisibility.Members -> R.string.mexerica_projects_who_members
})

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ProjectSheet(state: ProjectsState, project: ServerProject, rows: List<AgentConversation>, onNewTask: (() -> Unit)?) {
    val inside = rows.filter { it.mexericaProjectId == project.id }.distinctBy { it.sessionId }
    ModalBottomSheet(onDismissRequest = { state.opened = null }, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).navigationBarsPadding().padding(horizontal = 24.dp)
            .testTag("project-sheet"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(project.name, style = MaterialTheme.typography.titleLarge, modifier = Modifier.weight(1f))
                if (project.canEdit) IconButton(onClick = { state.editing = project }, modifier = Modifier.testTag("project-edit")) {
                    Icon(Icons.Outlined.Edit, stringResource(R.string.mexerica_projects_edit))
                }
            }
            Text(stringResource(R.string.mexerica_projects_folder, "~/${project.folder}"), style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(visibilityLabel(project.visibility), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Heading(R.string.mexerica_projects_repos)
            if (project.repos.isEmpty()) Muted(stringResource(R.string.mexerica_projects_no_repos))
            project.repos.forEach { repo ->
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Icon(painterResource(R.drawable.ic_resource_github), null, Modifier.size(18.dp))
                    Text(repo.fullName, Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(repo.branch, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            if (project.instructions.isNotBlank()) {
                Heading(R.string.mexerica_projects_instructions)
                Text(project.instructions, style = MaterialTheme.typography.bodyMedium)
            }
            Heading(R.string.mexerica_projects_inside)
            if (inside.isEmpty()) Muted(stringResource(R.string.mexerica_projects_inside_empty))
            inside.forEach { Text(it.displayTitle, maxLines = 1, overflow = TextOverflow.Ellipsis) }
            if (onNewTask != null) Button(onClick = onNewTask, modifier = Modifier.fillMaxWidth().padding(vertical = 16.dp).testTag("project-new-task")) {
                Text(stringResource(R.string.mexerica_projects_new_task))
            }
        }
    }
}

@Composable
private fun Heading(text: Int) = Text(stringResource(text), style = MaterialTheme.typography.titleSmall, modifier = Modifier.padding(top = 12.dp))

@Composable
private fun Muted(text: String) = Text(text, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun ProjectFormSheet(state: ProjectsState, token: String, teamId: String) {
    val project = state.editing
    val scope = rememberCoroutineScope()
    val start = remember(project) { project?.let(ProjectDraft::of) ?: ProjectDraft("") }
    var draft by remember(project) { mutableStateOf(start) }
    var choices by remember { mutableStateOf<List<RepoChoice>?>(null) }
    var members by remember { mutableStateOf<List<TeamMember>>(emptyList()) }
    var removing by remember { mutableStateOf(false) }
    var picking by remember { mutableStateOf(false) }
    LaunchedEffect(teamId) {
        choices = state.repositories()
        members = runCatching { NuphosApi.teamMembers(token, teamId, includeRemoved = false) }.getOrDefault(emptyList())
    }
    var leaving by remember { mutableStateOf(false) }
    val changed = !draft.same(start)
    val held by rememberUpdatedState(state.busy || changed)
    val close = { state.creating = false; state.editing = null }
    DisposableEffect(state) { onDispose { state.clash = null } }
    fun save(over: ServerProject?, draft: ProjectDraft) {
        scope.launch {
            val saved = state.save(over, draft) ?: return@launch
            if (state.opened != null) state.opened = saved
            close()
        }
    }
    val leave = { if (!state.busy) { if (changed) leaving = true else close() } }
    val sheet = rememberModalBottomSheetState(skipPartiallyExpanded = true, confirmValueChange = { it != SheetValue.Hidden || !held })
    ModalBottomSheet(onDismissRequest = leave, sheetState = sheet) {
        // The held sheet ignores Back on its own.
        BackHandler(enabled = changed, onBack = leave)
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).imePadding().navigationBarsPadding()
            .padding(horizontal = 24.dp).testTag("project-form"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(stringResource(if (project == null) R.string.mexerica_projects_new else R.string.mexerica_projects_edit),
                style = MaterialTheme.typography.titleLarge)
            OutlinedTextField(draft.name, { draft = draft.copy(name = it.take(ProjectsContract.MAX_NAME)) },
                label = { Text(stringResource(R.string.mexerica_projects_name)) }, singleLine = true,
                modifier = Modifier.fillMaxWidth().testTag("project-name"))
            Heading(R.string.mexerica_projects_repos)
            draft.repos.forEachIndexed { index, repo ->
                Text(repo.fullName, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(top = 4.dp))
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(repo.branch, { value ->
                        draft = draft.copy(repos = draft.repos.mapIndexed { i, r -> if (i == index) r.copy(branch = value.trim()) else r })
                    }, singleLine = true, isError = !ProjectsContract.isBranchName(repo.branch),
                        label = { Text(stringResource(R.string.mexerica_projects_branch)) },
                        modifier = Modifier.weight(1f).testTag("project-branch:${repo.fullName}"))
                    IconButton(onClick = { draft = draft.copy(repos = draft.repos.filterIndexed { i, _ -> i != index }) }) {
                        Icon(Icons.Outlined.Delete, stringResource(R.string.mexerica_projects_remove_repo, repo.fullName))
                    }
                }
            }
            val listed = draft.repos.mapTo(mutableSetOf()) { it.fullName.lowercase() }
            val open = choices.orEmpty().filter { it.fullName.lowercase() !in listed }
            if (draft.repos.size < ProjectsContract.MAX_REPOS) androidx.compose.foundation.layout.Box {
                OutlinedButton(onClick = { picking = true }, enabled = open.isNotEmpty(), modifier = Modifier.testTag("project-add-repo")) {
                    Text(stringResource(when {
                        choices == null -> R.string.mexerica_projects_loading_repos
                        open.isEmpty() -> R.string.mexerica_projects_no_more_repos
                        else -> R.string.mexerica_projects_add_repo
                    }))
                }
                DropdownMenu(picking, { picking = false }) {
                    open.forEach { choice ->
                        DropdownMenuItem(text = { Text(choice.fullName) }, onClick = {
                            picking = false
                            draft = draft.copy(repos = draft.repos + ProjectRepo(choice.fullName, choice.defaultBranch))
                        })
                    }
                }
            }
            OutlinedTextField(draft.instructions, { draft = draft.copy(instructions = it.take(ProjectsContract.MAX_INSTRUCTIONS)) },
                label = { Text(stringResource(R.string.mexerica_projects_instructions)) }, minLines = 3,
                modifier = Modifier.fillMaxWidth().testTag("project-instructions"))
            Heading(R.string.mexerica_projects_who)
            ProjectVisibility.entries.forEach { option ->
                Row(Modifier.fillMaxWidth().selectable(draft.visibility == option, role = Role.RadioButton) { draft = draft.copy(visibility = option) }
                    .heightIn(min = 44.dp), verticalAlignment = Alignment.CenterVertically) {
                    RadioButton(draft.visibility == option, null)
                    Spacer(Modifier.width(8.dp))
                    Text(visibilityLabel(option))
                }
            }
            if (draft.visibility == ProjectVisibility.Members) members.filter { !it.isRemoved }.forEach { member ->
                val checked = member.id in draft.memberIds
                Row(Modifier.fillMaxWidth().clickable {
                    draft = draft.copy(memberIds = if (checked) draft.memberIds - member.id else draft.memberIds + member.id)
                }, verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(checked, null)
                    Text(member.displayName)
                }
            }
            if (draft.visibility != ProjectVisibility.Team) Muted(stringResource(R.string.mexerica_projects_shared_bots))
            Row(Modifier.fillMaxWidth().padding(vertical = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (project != null) TextButton(onClick = { removing = true }, enabled = !state.busy) { Text(stringResource(R.string.mexerica_projects_delete)) }
                Spacer(Modifier.weight(1f))
                TextButton(onClick = leave, enabled = !state.busy) { Text(stringResource(R.string.cancel)) }
                Button(onClick = { save(project, draft) }, enabled = !state.busy && ProjectsContract.valid(draft), modifier = Modifier.testTag("project-save")) {
                    Text(stringResource(if (project == null) R.string.mexerica_projects_create else R.string.mexerica_projects_save))
                }
            }
        }
    }
    state.clash?.let { latest ->
        val keep = { state.clash = null }
        AlertDialog(
            onDismissRequest = keep,
            text = { Text(stringResource(R.string.mexerica_drive_conflict)) },
            confirmButton = {
                TextButton(onClick = {
                    keep()
                    draft.over(ProjectDraft.of(latest), start, mine = true)?.let { save(latest, it) }
                }) { Text(stringResource(R.string.mexerica_drive_save_mine)) }
                TextButton(onClick = {
                    keep()
                    state.editing = latest
                }) { Text(stringResource(R.string.mexerica_load_latest), color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = { TextButton(onClick = keep) { Text(stringResource(R.string.mexerica_drive_keep_editing)) } },
        )
    }
    if (leaving) DiscardChangesDialog(onKeep = { leaving = false }, onDiscard = { leaving = false; close() })
    if (removing && project != null) AlertDialog(
        onDismissRequest = { removing = false },
        title = { Text(stringResource(R.string.mexerica_projects_delete_title, project.name)) },
        text = { Text(stringResource(R.string.mexerica_projects_delete_body)) },
        confirmButton = { TextButton(onClick = {
            removing = false
            scope.launch { if (state.remove(project)) { state.opened = null; close() } }
        }) { Text(stringResource(R.string.mexerica_projects_delete)) } },
        dismissButton = { TextButton(onClick = { removing = false }) { Text(stringResource(R.string.cancel)) } },
    )
}

/** "Project" in the menu of the person's own [bot], which opens the choice of project: the server moves a Bot only for its owner. */
@Composable
fun BotProjectMenuItem(home: MexericaHome?, bot: AgentConversation?, close: () -> Unit) {
    val state = home?.projects ?: return
    if (!state.supported || bot?.isBot != true || bot.isOwner != true || state.projects.isEmpty()) return
    DropdownMenuItem(
        text = { Text(stringResource(R.string.mexerica_projects_bot_menu)) },
        leadingIcon = { Icon(painterResource(R.drawable.ic_resource_github), null, Modifier.size(22.dp)) },
        onClick = { state.movingBot = bot; close() },
        modifier = Modifier.testTag("bot-menu-project:${bot.sessionId}"),
    )
}

/** The choice of project for a Bot: each project the person sees and No project, and why a move was refused. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun BotProjectSheet(home: MexericaHome?, onMoved: () -> Unit) {
    val state = home?.projects ?: return
    RefusedChange(state)
    val bot = state.movingBot ?: return
    val scope = rememberCoroutineScope()
    val move = { id: String? ->
        state.movingBot = null
        scope.launch { if (state.moveBot(bot.sessionId, id)) onMoved() }
        Unit
    }
    ModalBottomSheet(onDismissRequest = { state.movingBot = null }) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).navigationBarsPadding().testTag("bot-project-sheet")) {
            Text(stringResource(R.string.mexerica_projects_bot_title, MexericaHome.rowTitle(bot)), style = MaterialTheme.typography.titleLarge,
                modifier = Modifier.padding(horizontal = 24.dp, vertical = 8.dp))
            state.projects.forEach { project -> Choice(project.name, bot.mexericaProjectId == project.id) { move(project.id) } }
            HorizontalDivider()
            Choice(stringResource(R.string.mexerica_projects_none), bot.mexericaProjectId == null) { move(null) }
            Spacer(Modifier.height(16.dp))
        }
    }
}

@Composable
private fun Choice(label: String, selected: Boolean, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).clickable(onClick = onClick).padding(horizontal = 24.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
        Text(label, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge)
        if (selected) Icon(Icons.Outlined.Check, stringResource(R.string.mexerica_home_current), Modifier.size(22.dp))
    }
}
