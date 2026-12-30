package ai.nuphos.android.mexerica.home

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.messagesearch.MessageHit
import ai.nuphos.android.mexerica.messagesearch.MessageSearchState
import ai.nuphos.android.mexerica.projects.ServerProject
import ai.nuphos.android.model.AgentConversation
import ai.nuphos.android.model.HistoryTime
import ai.nuphos.android.session.BotQuestion
import ai.nuphos.android.session.OpenQuestions
import ai.nuphos.android.ui.chats.ChatIcon
import ai.nuphos.android.ui.components.AgentAvatar
import ai.nuphos.android.ui.theme.IosColor
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** Where a search result leads; Home opens each as it does today. */
class SearchActions(
    val openBot: (AgentConversation) -> Unit,
    val openTask: (AgentConversation) -> Unit,
    val openInbox: (BotQuestion) -> Unit,
    val openMessage: (MessageHit) -> Unit,
    val openProject: (ServerProject) -> Unit = {},
    /** Opens the private conversation and prepares a draft for the person to review. */
    val askBerga: suspend (String, () -> Boolean) -> BergaSearchDraft? = { _, _ -> null },
)

private sealed interface TaskResults {
    data object Idle : TaskResults
    data object Searching : TaskResults
    data object Failed : TaskResults
    data class Found(val rows: List<AgentConversation>) : TaskResults
}

/**
 * The Search tab (MEP-413): one field for Bots, jobs, projects, messages, Inbox questions and the app's own areas, with
 * filters; with nothing typed, the recent searches and conversations. A general search can go to Berga.
 * Bots, projects, areas and questions are matched here, without accents or case; Tasks through the conversation listing's `search`, and
 * messages through the server's own search, which only looks where the person can read (MEP-1743).
 */
@Composable
fun MexericaSearchPage(home: MexericaHome, bots: List<AgentConversation>, inbox: OpenQuestions?, areas: AccountActions?, actions: SearchActions, modifier: Modifier = Modifier) {
    BackHandler { home.searchOpen = false }
    val context = LocalContext.current
    val recents = remember(context) { RecentSearches(context) }
    var recent by remember { mutableStateOf(recents.list()) }
    var query by rememberSaveable { mutableStateOf("") }
    var filter by rememberSaveable { mutableStateOf(SearchFilter.All) }
    var tasks by remember { mutableStateOf<TaskResults>(TaskResults.Idle) }
    val focus = remember { FocusRequester() }
    val keyboard = LocalSoftwareKeyboardController.current
    val q = query.trim()
    LaunchedEffect(q, home.teamId, filter) {
        if (q.isEmpty() || home.teamId == null || (filter != SearchFilter.All && filter != SearchFilter.Tasks)) { tasks = TaskResults.Idle; return@LaunchedEffect }
        tasks = TaskResults.Searching
        delay(300)
        tasks = try {
            TaskResults.Found(MexericaHomeApi.searchTasks(home.token, home.teamId, q).filter { SearchText.matches(q, it.displayTitle) })
        } catch (e: CancellationException) { throw e } catch (e: Exception) { TaskResults.Failed }
    }
    val messages = home.messages
    val scope = rememberCoroutineScope()
    var retry by remember { mutableStateOf(0) }
    LaunchedEffect(q, messages, filter, retry) {
        if (q.isEmpty()) messages.clear()
        else if (filter == SearchFilter.All || filter == SearchFilter.Messages) messages.search(q) { delay(300) }
    }
    LaunchedEffect(messages.available) { if (!messages.available && filter == SearchFilter.Messages) filter = SearchFilter.All }
    fun remember(text: String) { recents.add(text); recent = recents.list() }
    val sections = home.sections?.takeIf { home.sectionsReady }?.sections.orEmpty()
    val botHits = if (q.isEmpty()) emptyList() else bots.filter { SearchText.matches(q, MexericaHome.rowTitle(it), it.previewLine) }
    val questionHits = if (q.isEmpty()) emptyList() else inbox?.waiting.orEmpty().filter { SearchText.matches(q, it.request.question, it.sourceTitle) }
    val projectsOffered = home.projects?.supported == true
    val projectHits = if (q.isEmpty() || !projectsOffered) emptyList()
        else home.projects?.projects.orEmpty().filter { p -> SearchText.matches(q, p.name, *p.repos.map { it.fullName }.toTypedArray()) }
    val areaHits = if (q.isEmpty() || areas == null) emptyList() else areaGroups(areas).flatten().filter { SearchText.matches(q, it.label) }
    Column(modifier.fillMaxSize().background(MaterialTheme.colorScheme.surface).statusBarsPadding().testTag("mexerica-search")) {
        SearchField(query, { query = it }, focus, messages.available) { if (q.isNotEmpty()) { remember(q); keyboard?.hide() } }
        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 6.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            SearchFilter.entries.filter { (it != SearchFilter.Messages || messages.available) && (it != SearchFilter.Projects || projectsOffered) }.forEach { f -> Chip(filterLabel(f), filter == f) { filter = f } }
        }
        key(home, q, filter) {
            BergaSearchAction(home, q.takeIf { filter == SearchFilter.All }.orEmpty(), actions.askBerga, isCurrent = { text ->
                filter == SearchFilter.All && query.trim() == text
            }) {
                remember(q)
                keyboard?.hide()
            }
        }
        LazyColumn(Modifier.fillMaxSize()) {
            if (q.isEmpty()) {
                if (recent.isNotEmpty()) item { GroupTitle(stringResource(R.string.mexerica_home_recent), null) }
                items(recent, key = { "recent:$it" }) { text ->
                    Row(Modifier.fillMaxWidth().heightIn(min = 52.dp).clickable { query = text; remember(text) }.padding(start = 16.dp, end = 4.dp),
                        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                        Glyph(R.drawable.mexerica_home_clock, 34)
                        Text(text, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        IconButton(onClick = { recent = recents.remove(text) }) {
                            Icon(painterResource(R.drawable.mexerica_home_x), stringResource(R.string.mexerica_look_remove, text), Modifier.size(18.dp),
                                tint = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
                if (bots.isNotEmpty()) item(key = "latest") { GroupTitle(stringResource(R.string.mexerica_look_recent), null) }
                items(bots.take(4), key = { "latest:${it.sessionId}" }) { row ->
                    ResultRow(leading = { RowFace(row) }, title = AnnotatedString(MexericaHome.rowTitle(row)),
                        subtitle = AnnotatedString(row.previewLine.orEmpty()), tag = "search-latest:${row.sessionId}") { actions.openBot(row) }
                }
                return@LazyColumn
            }
            var shown = 0
            if (filter == SearchFilter.All || filter == SearchFilter.Bots) {
                shown += botHits.size
                group(this, R.string.chats_bots, botHits, { "bot:${it.sessionId}" }) { row ->
                    val section = sections.firstOrNull { s -> BotSections.ids(row).any { it in s.sessionIds } }
                    ResultRow(
                        leading = { RowFace(row) },
                        title = highlight(MexericaHome.rowTitle(row), q),
                        subtitle = buildAnnotatedString {
                            section?.let { append(it.name); append(" · ") }
                            append(highlight(row.previewLine.orEmpty(), q))
                        },
                        tag = "search-bot:${row.sessionId}",
                    ) { remember(q); actions.openBot(row) }
                }
            }
            if (filter == SearchFilter.All || filter == SearchFilter.Tasks) when (val t = tasks) {
                TaskResults.Searching -> { shown++; item { GroupTitle(stringResource(R.string.page_agent), stringResource(R.string.mexerica_home_searching)) }
                    item { Column(Modifier.padding(horizontal = 16.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Skeleton(0.7f); Skeleton(0.45f) } } }
                TaskResults.Failed -> { shown++; item { GroupTitle(stringResource(R.string.page_agent), null) }
                    item { Text(stringResource(R.string.mexerica_home_search_failed), Modifier.padding(16.dp),
                        color = MaterialTheme.colorScheme.onSurfaceVariant) } }
                is TaskResults.Found -> { shown += t.rows.size
                    group(this, R.string.page_agent, t.rows, { "task:${it.sessionId}" }) { row ->
                        ResultRow(leading = { Glyph(R.drawable.mexerica_home_tasks, 40) }, title = highlight(row.displayTitle, q),
                            subtitle = null, tag = "search-task:${row.sessionId}") { remember(q); actions.openTask(row) }
                    } }
                TaskResults.Idle -> Unit
            }
            if (filter == SearchFilter.All || filter == SearchFilter.Projects) {
                shown += projectHits.size
                group(this, R.string.mexerica_projects_title, projectHits, { "project:${it.id}" }) { project ->
                    ResultRow(leading = { Glyph(R.drawable.dock_lucide_folder, 40) }, title = highlight(project.name, q),
                        subtitle = AnnotatedString(project.repos.joinToString(" · ") { it.fullName }), tag = "search-project:${project.id}") {
                        remember(q); actions.openProject(project)
                    }
                }
            }
            if (filter == SearchFilter.All) {
                shown += areaHits.size
                group(this, R.string.mexerica_look_areas, areaHits, { "area:${it.tag}" }) { area ->
                    ResultRow(leading = { Glyph(area.icon, 40) }, title = highlight(area.label, q), subtitle = null, tag = "search-area:${area.tag}") {
                        remember(q); keyboard?.hide(); area.open()
                    }
                }
            }
            if (filter == SearchFilter.All || filter == SearchFilter.Inbox) {
                shown += questionHits.size
                group(this, R.string.shell_page_inbox, questionHits, { "question:${it.id}" }) { question ->
                    ResultRow(leading = { Glyph(R.drawable.mexerica_home_inbox, 40) }, title = highlight(question.sourceTitle, q),
                        subtitle = highlight(question.request.question, q), tag = "search-question:${question.id}") { remember(q); actions.openInbox(question) }
                }
            }
            if (messages.available && (filter == SearchFilter.All || filter == SearchFilter.Messages)) {
                if (messages.phase != MessageSearchState.Phase.Found || messages.hits.isNotEmpty()) shown++
                messageItems(this, messages, retry = { retry++ }, more = { scope.launch { messages.more() } }) { hit ->
                    remember(q); keyboard?.hide(); actions.openMessage(hit)
                }
            }
            if (shown == 0) item { Empty(q, messages.available) }
            if (messages.available && messages.indexing && (filter == SearchFilter.All || filter == SearchFilter.Messages)) item {
                Text(stringResource(R.string.mexerica_search_indexing), Modifier.padding(16.dp),
                    style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            item { Spacer(Modifier.height(24.dp)) }
        }
    }
    LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }
}

/** The messages the server found, best match first, with the words marked. */
private fun messageItems(scope: LazyListScope, state: MessageSearchState, retry: () -> Unit, more: () -> Unit, open: (MessageHit) -> Unit) {
    val title = R.string.mexerica_home_filter_messages
    when (state.phase) {
        MessageSearchState.Phase.Idle -> Unit
        MessageSearchState.Phase.Searching -> scope.item(key = "messages:searching") {
            GroupTitle(stringResource(title), stringResource(R.string.mexerica_home_searching))
            Column(Modifier.padding(horizontal = 16.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) { Skeleton(0.7f); Skeleton(0.45f) }
        }
        MessageSearchState.Phase.Failed -> scope.item(key = "messages:failed") {
            GroupTitle(stringResource(title), null)
            Retry(retry)
        }
        MessageSearchState.Phase.Found -> if (state.hits.isNotEmpty()) {
            scope.item(key = "group:$title") { GroupTitle(stringResource(title), "${state.hits.size}${if (state.hasMore) "+" else ""}") }
            scope.items(state.hits, key = { "message:${it.key}" }) { hit -> MessageRow(hit) { open(hit) } }
            if (state.moreFailed) scope.item(key = "messages:more-failed") { Retry(more) }
            else if (state.hasMore) scope.item(key = "messages:more") {
                TextButton(onClick = more, enabled = !state.loadingMore, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("search-messages-more")) {
                    Text(stringResource(if (state.loadingMore) R.string.mexerica_search_loading_more else R.string.agent_load_more))
                }
            }
        }
    }
}

@Composable
private fun Retry(retry: () -> Unit) {
    Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(stringResource(R.string.mexerica_search_failed), Modifier.weight(1f).padding(vertical = 14.dp), color = MaterialTheme.colorScheme.onSurfaceVariant)
        TextButton(onClick = retry, modifier = Modifier.testTag("search-messages-retry")) { Text(stringResource(R.string.try_again)) }
    }
}

@Composable
private fun MessageRow(hit: MessageHit, onClick: () -> Unit) {
    val mark = SpanStyle(fontWeight = FontWeight.SemiBold, color = IosColor.link)
    val text = buildAnnotatedString {
        hit.senderName?.let { append(it); append(": ") }
        hit.fileName?.takeIf { it !in hit.snippet }?.let { append(it); append(" · ") }
        val start = length
        append(hit.snippet)
        hit.matches.forEach { addStyle(mark, start + it.first, start + it.last + 1) }
    }
    ResultRow(leading = { if (hit.isBot) AgentAvatar(hit.sessionId, null, 40.dp) else Glyph(R.drawable.mexerica_home_chat, 40) },
        title = AnnotatedString(hit.conversationTitle.ifBlank { stringResource(R.string.chats_untitled_chat) }), subtitle = text,
        tag = "search-message:${hit.key}", side = hit.createdAt?.let { HistoryTime.stamp(it) }, onClick = onClick)
}

private fun <T> group(scope: LazyListScope, title: Int, rows: List<T>, key: (T) -> Any, row: @Composable (T) -> Unit) {
    if (rows.isEmpty()) return
    scope.item(key = "group:$title") { GroupTitle(stringResource(title), "${rows.size}") }
    scope.items(rows, key = key) { row(it) }
}

@Composable
private fun filterLabel(filter: SearchFilter): String = stringResource(when (filter) {
    SearchFilter.All -> R.string.mexerica_home_filter_all
    SearchFilter.Bots -> R.string.chats_bots
    SearchFilter.Tasks -> R.string.page_agent
    SearchFilter.Projects -> R.string.mexerica_projects_title
    SearchFilter.Inbox -> R.string.shell_page_inbox
    SearchFilter.Messages -> R.string.mexerica_home_filter_messages
})

/** [text] with the part that matches [query] in the link colour and bold. */
@Composable
internal fun highlight(text: String, query: String): AnnotatedString {
    val range = SearchText.match(text, query) ?: return AnnotatedString(text)
    return buildAnnotatedString {
        append(text)
        addStyle(SpanStyle(fontWeight = FontWeight.SemiBold, color = IosColor.link), range.first, range.last + 1)
    }
}

@Composable
private fun SearchField(value: String, onChange: (String) -> Unit, focus: FocusRequester, messages: Boolean, onSearch: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    val label = stringResource(R.string.mexerica_home_search_label)
    Row(
        Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 6.dp)
            .clip(RoundedCornerShape(16.dp)).background(colors.onSurface.copy(alpha = 0.06f))
            .heightIn(min = 52.dp).padding(start = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(painterResource(R.drawable.mexerica_home_search), null, Modifier.size(22.dp), tint = colors.onSurfaceVariant)
        Spacer(Modifier.width(10.dp))
        Box(Modifier.weight(1f).padding(vertical = 14.dp)) {
            if (value.isEmpty()) Text(stringResource(if (messages) R.string.mexerica_home_search_placeholder_messages else R.string.mexerica_home_search_placeholder), color = colors.onSurfaceVariant,
                style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
            BasicTextField(value, onChange, singleLine = true, textStyle = MaterialTheme.typography.bodyLarge.copy(color = colors.onSurface),
                cursorBrush = SolidColor(colors.onSurface),
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search), keyboardActions = KeyboardActions(onSearch = { onSearch() }),
                modifier = Modifier.fillMaxWidth().focusRequester(focus).semantics { contentDescription = label }.testTag("mexerica-search-field"))
        }
        if (value.isNotEmpty()) IconButton(onClick = { onChange("") }) {
            Icon(painterResource(R.drawable.mexerica_home_x), stringResource(R.string.mexerica_home_search_clear), Modifier.size(20.dp), tint = colors.onSurfaceVariant)
        } else Spacer(Modifier.width(14.dp))
    }
}

/** The face a row of the Bots list wears: a conversation's members, or the Bot itself. */
@Composable
private fun RowFace(row: AgentConversation) {
    if (row.isChannel) ChatIcon(row.faces.orEmpty(), MexericaHome.rowTitle(row), 40.dp, row.groupPhoto)
    else AgentAvatar(row.sessionId, row.agentRuntime, 40.dp)
}

@Composable
internal fun Chip(label: String, selected: Boolean, onClick: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    Box(
        Modifier.heightIn(min = 44.dp).clip(CircleShape)
            .background(if (selected) colors.primary else colors.surface)
            .border(1.dp, if (selected) colors.primary else colors.onSurface.copy(alpha = 0.12f), CircleShape)
            .clickable(role = Role.Tab, onClick = onClick).semantics { this.selected = selected }
            .padding(horizontal = 16.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(label, color = if (selected) colors.onPrimary else colors.onSurface, style = MaterialTheme.typography.bodyLarge, maxLines = 1)
    }
}

@Composable
private fun GroupTitle(title: String, side: String?) {
    Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 16.dp, bottom = 6.dp).semantics(mergeDescendants = true) { heading() }) {
        Text(title, Modifier.weight(1f), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
        if (side != null) Text(side, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
private fun ResultRow(leading: @Composable () -> Unit, title: AnnotatedString, subtitle: AnnotatedString?, tag: String, side: String? = null, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().heightIn(min = 60.dp).clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 8.dp).testTag(tag),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        leading()
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(title, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (side != null) Text(side, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (subtitle != null && subtitle.isNotEmpty()) Text(subtitle, style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
    }
}

@Composable
internal fun Glyph(icon: Int, size: Int) {
    Box(Modifier.size(size.dp).clip(RoundedCornerShape((size / 3.2f).dp)).background(MaterialTheme.colorScheme.onSurface.copy(alpha = 0.06f)),
        contentAlignment = Alignment.Center) {
        Icon(painterResource(icon), null, Modifier.size((size * 0.55f).dp), tint = MaterialTheme.colorScheme.onSurface)
    }
}

@Composable
private fun Skeleton(fraction: Float) {
    Box(Modifier.fillMaxWidth(fraction).height(14.dp).clip(CircleShape).background(MaterialTheme.colorScheme.onSurface.copy(alpha = 0.07f)))
}

@Composable
private fun Empty(query: String, messages: Boolean) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 32.dp, vertical = 48.dp).testTag("mexerica-search-empty"),
        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Icon(painterResource(R.drawable.mexerica_home_search), null, Modifier.size(32.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(stringResource(R.string.mexerica_home_nothing), style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center)
        Text(stringResource(if (messages) R.string.mexerica_home_nothing_body_messages else R.string.mexerica_home_nothing_body, query), style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
    }
}
