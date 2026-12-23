package ai.nuphos.android.mexerica.home

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.projects.ProjectOrder
import ai.nuphos.android.mexerica.projects.ProjectsContract
import ai.nuphos.android.mexerica.projects.ServerProject
import ai.nuphos.android.model.AgentConversation
import ai.nuphos.android.session.AgentStore
import ai.nuphos.android.session.ConversationNesting
import ai.nuphos.android.session.HistoryStatus
import ai.nuphos.android.session.RuntimeObservation
import ai.nuphos.android.ui.agent.TreeGeometry
import ai.nuphos.android.ui.agent.treeLines
import ai.nuphos.android.ui.theme.IosText
import ai.nuphos.android.ui.theme.LocalAttention
import ai.nuphos.android.ui.theme.LocalMuted
import androidx.annotation.StringRes
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp

/** How the jobs list is grouped, kept on this device. */
enum class WorkGrouping(@param:StringRes val title: Int) { Status(R.string.mexerica_look_by_status), Project(R.string.mexerica_look_by_project) }

/** Where a job stands, for its group and for the counts beside a project, the most urgent last. */
enum class WorkStatus(@param:StringRes val title: Int) {
    Finished(R.string.mexerica_look_finished), Running(R.string.mexerica_look_working), Waiting(R.string.entity_waiting);

    companion object {
        /** The order the groups show in. */
        val shown = listOf(Running, Waiting, Finished)
    }
}

fun AgentStore.workStatus(row: AgentConversation, now: Double = RuntimeObservation.now()): WorkStatus = when (taskState(row, now)) {
    AgentStore.TaskState.Waiting -> WorkStatus.Waiting
    AgentStore.TaskState.Running -> WorkStatus.Running
    AgentStore.TaskState.Idle ->
        if (historyObservation(row)?.kind(now) == HistoryStatus.Observation.Kind.BACKGROUND_TOOLS) WorkStatus.Running else WorkStatus.Finished
}

object WorkList {
    /** What a project's group keeps of its finished jobs; the project's own page has them all. */
    const val RECENT = 3

    /**
     * The person's jobs and, while they run or wait, the ones a Bot started: those last leave with their work and
     * stay on their Bot's page. Newest first.
     */
    fun work(conversations: List<AgentConversation>, owners: Map<String, String>, status: (AgentConversation) -> WorkStatus): List<AgentConversation> =
        conversations.filter { !it.isBot && !it.isChannel && (owners[it.sessionId] == null || status(it) != WorkStatus.Finished) }
            .sortedByDescending { it.lastActiveAt }

    /** Each job with the threads it opened, under the state of the most urgent among them. */
    fun byStatus(rows: List<ConversationNesting.Row>, status: (AgentConversation) -> WorkStatus): Map<WorkStatus, List<ConversationNesting.Row>> =
        families(rows).groupBy { family -> family.flatMap { listOf(it.conversation) + it.hidden }.maxOf(status) }
            .mapValues { (_, families) -> families.flatten() }

    /** Every active row, and of the others only the first [RECENT] of each project; a row in no project stays. */
    fun recent(rows: List<AgentConversation>, active: (AgentConversation) -> Boolean): List<AgentConversation> {
        val seen = mutableMapOf<String, Int>()
        return rows.filter { row ->
            val project = row.mexericaProjectId
            project == null || active(row) || seen.merge(project, 1, Int::plus)!! <= RECENT
        }
    }

    /** A row for each project, in the person's order, with its jobs under it; the rest by folder, then in no project. */
    fun byProject(rows: List<AgentConversation>, projects: List<ServerProject>, noProject: String, folded: Set<String>, accountId: String?,
        active: (AgentConversation) -> Boolean): List<ConversationNesting.Row> =
        ConversationNesting.nest(
            ProjectsContract.withServerProjects(ConversationNesting.withProjects(recent(rows, active), noProject), projects, noProject),
            folded, accountId, groupSections = false).rows

    /** The rows cut at each top-level one, which keeps what is under it. */
    fun families(rows: List<ConversationNesting.Row>): List<List<ConversationNesting.Row>> {
        val families = mutableListOf<MutableList<ConversationNesting.Row>>()
        rows.forEach { row -> if (row.depth == 0 || families.isEmpty()) families += mutableListOf(row) else families.last() += row }
        return families
    }
}

/** A project over its jobs: tap to fold them. Beside its name, how many run and how many wait. */
@Composable
internal fun WorkProjectRow(home: MexericaHome?, row: ConversationNesting.Row, states: List<WorkStatus>, onToggle: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    val muted = LocalMuted.current
    val context = LocalContext.current
    val order = remember(context) { ProjectOrder.shared(context) }
    val id = row.conversation.sessionId
    val projects = home?.projects
    val project = id.takeIf { it.startsWith(ProjectsContract.ROW_PREFIX) }?.let { projects?.named(it.removePrefix(ProjectsContract.ROW_PREFIX)) }
    val team = home?.teamId.orEmpty()
    val pinned = project != null && order.isPinned(project.id, team)
    val running = states.count { it == WorkStatus.Running }
    val waiting = states.count { it == WorkStatus.Waiting }
    val foldState = stringResource(if (row.folded) R.string.agent_collapsed else R.string.agent_expanded)
    var menu by remember { mutableStateOf(false) }
    Row(
        Modifier.fillMaxWidth().background(colors.surface).treeLines(row, muted.copy(alpha = 0.4f)).padding(end = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Row(
            Modifier.weight(1f).clickable(enabled = row.threads > 0, onClick = onToggle)
                .semantics { if (row.threads > 0) stateDescription = foldState }.testTag("task-project:$id")
                .heightIn(min = 60.dp).padding(vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Spacer(Modifier.width(TreeGeometry.GUTTER.dp))
            Box(Modifier.size(TreeGeometry.MARK.dp).background(colors.secondaryContainer, RoundedCornerShape(11.dp)), contentAlignment = Alignment.Center) {
                Icon(painterResource(if (id == ConversationNesting.NO_PROJECT) R.drawable.task_no_project else R.drawable.task_project), null,
                    Modifier.size(18.dp), tint = colors.onSurface)
            }
            Spacer(Modifier.width(TreeGeometry.AVATAR_TEXT_SPACING.dp))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(row.conversation.title, Modifier.weight(1f, fill = false), style = IosText.headline, color = colors.onSurface, maxLines = 1,
                        overflow = TextOverflow.Ellipsis)
                    if (pinned) Icon(painterResource(R.drawable.bot_pin), stringResource(R.string.mexerica_look_pinned), Modifier.size(13.dp), tint = muted)
                }
                Row(Modifier.testTag("task-project-counts:$id"), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    if (running > 0) Text(stringResource(R.string.mexerica_look_count_working, running), style = IosText.footnote, color = muted, maxLines = 1)
                    if (waiting > 0) Text(stringResource(R.string.mexerica_look_count_waiting, waiting), style = IosText.footnote, color = LocalAttention.current, maxLines = 1)
                    if (running == 0 && waiting == 0) Text(stringResource(R.string.mexerica_look_nothing_running), style = IosText.footnote, color = muted, maxLines = 1)
                }
            }
            if (row.threads > 0) Icon(painterResource(if (row.folded) R.drawable.home_toolbar_chevron_down else R.drawable.task_chevron_up), null,
                Modifier.padding(horizontal = 8.dp).size(16.dp), tint = muted)
        }
        if (project != null && projects != null) Box {
            IconButton(onClick = { menu = true }, modifier = Modifier.testTag("work-options:${project.id}")) {
                Icon(painterResource(R.drawable.mexerica_home_more), stringResource(R.string.mexerica_look_project_options), Modifier.size(20.dp), tint = muted)
            }
            DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                DropdownMenuItem(text = { Text(stringResource(R.string.mexerica_look_open_project)) },
                    leadingIcon = { Icon(painterResource(R.drawable.task_project), null, Modifier.size(20.dp)) },
                    onClick = { menu = false; projects.opened = project })
                DropdownMenuItem(text = { Text(stringResource(if (pinned) R.string.pins_unpin else R.string.pins_pin)) },
                    leadingIcon = { Icon(painterResource(if (pinned) R.drawable.bot_pin_off else R.drawable.bot_pin), null, Modifier.size(20.dp)) },
                    onClick = { menu = false; order.togglePin(project.id, team) }, modifier = Modifier.testTag("work-pin:${project.id}"))
                DropdownMenuItem(text = { Text(stringResource(R.string.mexerica_look_sort_projects)) },
                    leadingIcon = { Icon(painterResource(R.drawable.mexerica_home_move), null, Modifier.size(20.dp)) },
                    onClick = { menu = false; projects.arrange() })
            }
        }
    }
}

/** The way into the projects' order, after the last one. */
@Composable
internal fun ArrangeProjectsRow(onClick: () -> Unit) {
    val ink = MaterialTheme.colorScheme.onSurfaceVariant
    Row(Modifier.fillMaxWidth().clickable(onClick = onClick).heightIn(min = 48.dp).padding(start = TreeGeometry.GUTTER.dp, end = 16.dp).testTag("work-arrange"),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Icon(painterResource(R.drawable.mexerica_home_move), null, Modifier.size(18.dp), tint = ink)
        Text(stringResource(R.string.mexerica_look_sort_projects), style = IosText.subheadline, color = ink)
    }
}

/** The project a job belongs to, beside its state. */
@Composable
internal fun ProjectTag(name: String, modifier: Modifier = Modifier) {
    val ink = MaterialTheme.colorScheme.onSurfaceVariant
    Row(modifier.background(MaterialTheme.colorScheme.secondaryContainer, RoundedCornerShape(6.dp)).padding(horizontal = 6.dp, vertical = 2.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(3.dp)) {
        Icon(painterResource(R.drawable.task_project), null, Modifier.size(11.dp), tint = ink)
        Text(name, Modifier.weight(1f, fill = false), style = IosText.caption2, color = ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}
