// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.ui.inbox

import ai.nuphos.android.R
import ai.nuphos.android.data.VaultDevice
import ai.nuphos.android.mexerica.berga.BergaOverlays
import ai.nuphos.android.mexerica.berga.BergaState
import ai.nuphos.android.mexerica.home.MexericaHome
import ai.nuphos.android.model.HistoryTime
import ai.nuphos.android.session.BotQuestion
import ai.nuphos.android.session.BotQuestions
import ai.nuphos.android.session.OpenQuestions
import ai.nuphos.android.session.returnTime
import ai.nuphos.android.ui.chat.rememberLinkHandler
import ai.nuphos.android.ui.chats.AnswerPlace
import ai.nuphos.android.ui.LocalAuthSession
import ai.nuphos.android.ui.chats.cardReplies
import ai.nuphos.android.ui.chats.rememberQuestionConnect
import ai.nuphos.android.ui.components.AgentAvatar
import ai.nuphos.android.ui.components.PageEmptyState
import ai.nuphos.android.ui.components.SetupEmptyState
import ai.nuphos.android.ui.theme.IosColor
import ai.nuphos.android.ui.theme.IosText
import ai.nuphos.android.ui.theme.LocalMuted
import ai.nuphos.android.ui.theme.NuphosRadius
import android.os.SystemClock
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.navigation.NavHostController
import java.time.Instant
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

/**
 * The one place for what needs the person: questions grouped by the Bot or job that asked, what Berga proposes and
 * a device asking into the Vault. The first question answers here when it is a single choice of a few options;
 * any other opens its own page.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun InboxPage(inbox: OpenQuestions?, nav: NavHostController, allowed: () -> Boolean, onDetail: (Boolean) -> Unit = {},
    home: MexericaHome? = null) {
    val scope = rememberCoroutineScope()
    val openLink = rememberLinkHandler(nav)
    val connect = key(inbox?.workspaceId) { rememberQuestionConnect(inbox, allowed) }
    val detailsState = key(inbox?.workspaceId) { rememberSaveableStateHolder() }
    var selectedId by rememberSaveable(inbox?.workspaceId) { mutableStateOf<String?>(null) }
    val listState = key(inbox?.workspaceId) { rememberLazyListState() }
    val questions = inbox?.waiting.orEmpty()
    val groups = BotQuestions.grouped(questions)
    val selected = questions.firstOrNull { it.id == selectedId }

    LaunchedEffect(inbox, selectedId, selected) {
        if (inbox?.loaded == true && selected == null) selectedId = null
    }
    BackHandler(enabled = selected != null) { selectedId = null }
    // The page pushed over the Home bar, as on iOS: Home leaves its own bar to the detail's.
    val detail = selected != null
    LaunchedEffect(detail) { onDetail(detail) }
    DisposableEffect(Unit) { onDispose { onDetail(false) } }

    var refreshing by remember(inbox) { mutableStateOf(false) }
    val quickTaps = remember(inbox) { QuickTaps() }
    val context = LocalContext.current
    val user = LocalAuthSession.current.user?.id
    LaunchedEffect(home, user) { if (home != null && user != null) home.refreshVault(context, user) }
    val extras = home?.inboxExtras ?: 0
    if (home != null) BergaOverlays(home.berga, { nav.navigate("conversation/${android.net.Uri.encode(it)}") { launchSingleTop = true } }) {
        Toast.makeText(context, it, Toast.LENGTH_SHORT).show()
    }

    Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).testTag("inbox")) {
        when {
            inbox == null -> InboxLoading(Modifier.align(Alignment.Center))
            !inbox.loaded -> {
                val failure = inbox.loadFailure
                if (failure == null) {
                    InboxLoading(Modifier.align(Alignment.Center))
                } else {
                    Column(
                        Modifier.align(Alignment.Center).padding(32.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Text(failure, color = MaterialTheme.colorScheme.error, textAlign = TextAlign.Center)
                        Button(onClick = { scope.launch { inbox.refresh() } }) {
                            Text(stringResource(R.string.shell_retry))
                        }
                    }
                }
            }
            selected != null -> detailsState.SaveableStateProvider(selected.id) {
                fun advance() {
                    val ordered = groups.flatten()
                    val index = ordered.indexOfFirst { it.id == selected.id }
                    selectedId = (ordered.getOrNull(index + 1) ?: ordered.firstOrNull())
                        ?.takeUnless { it.id == selected.id }?.id
                }

                ai.nuphos.android.mexerica.MexericaChatSettingsHost(inbox?.workspaceId, allowed) { AnswerPlace(selected) { sent -> InboxQuestionDetail(
                    selected,
                    failure = inbox.failures[selected.id],
                    onBack = { selectedId = null },
                    onOpen = { nav.navigate("conversation/${selected.sessionId}") },
                    onLink = openLink,
                    onAnswer = { answer -> if (allowed()) {
                        sent()
                        advance()
                        inbox.answer(selected, answer, scope, inInbox = true)
                    } },
                    onForm = { body -> if (allowed()) {
                        sent()
                        advance()
                        inbox.answer(selected, body, scope, inInbox = true)
                    } },
                    onConnect = { connect(selected) },
                    onDismiss = { reason -> if (allowed()) {
                        advance()
                        inbox.dismiss(selected, reason, scope)
                    } },
                    onSnooze = { until -> if (allowed()) {
                        advance()
                        inbox.snooze(selected, until, scope)
                    } },
                    questions = inbox, allowed = allowed,
                ) } }
            }
            // As iOS: pull to refresh over the list and the empty page alike, 16 under the bar.
            else -> PullToRefreshBox(isRefreshing = refreshing, onRefresh = {
                scope.launch {
                    refreshing = true
                    try {
                        inbox.refresh()
                        home?.berga?.refresh()
                        if (user != null) home?.refreshVault(context, user)
                    } finally { refreshing = false }
                }
            }, modifier = Modifier.fillMaxSize().padding(top = InboxMetrics.top)) {
                // The empty page is a list too, so it can still be pulled.
                if (groups.isEmpty() && inbox.snoozed.isEmpty() && extras == 0) LazyColumn(Modifier.fillMaxSize()) {
                    item(key = "caught-up") { CaughtUp(Modifier.fillParentMaxSize()) }
                } else LazyColumn(
                    Modifier.fillMaxSize().testTag("inbox-list"),
                    state = listState,
                    contentPadding = PaddingValues(bottom = InboxMetrics.groupGap),
                ) {
                    item(key = "summary") { Summary(questions.size + extras) }
                    groups.forEachIndexed { index, group ->
                        val source = group.first()
                        item(key = "source:${source.sourceId}") {
                            InboxSource(source, Modifier.padding(top = if (index == 0) 0.dp else InboxMetrics.groupGap))
                        }
                        itemsIndexed(group, key = { _, it -> it.id }) { row, question ->
                            val quick = if (index == 0 && row == 0) question.quickOptions else emptyList()
                            InboxRow(question, first = row == 0, last = row == group.lastIndex, quick = quick,
                                failure = inbox.failures[question.id],
                                onQuick = { if (allowed() && quickTaps.take(SystemClock.uptimeMillis())) inbox.answer(question, it, scope, inInbox = true) }) { selectedId = question.id }
                        }
                    }
                    if (home != null) bergaProposals(home.berga, scope) { quickTaps.take(SystemClock.uptimeMillis()) }
                    if (home != null) vaultDevices(home.vaultPending) { home.vaultOpen = true }
                    if (inbox.snoozed.isNotEmpty()) item(key = "snoozed") {
                        Snoozed(inbox.snoozed.asReversed(), inbox.failures,
                            onUnsnooze = { if (allowed()) inbox.snooze(it, null, scope) })
                    }
                }
            }
        }
    }
}

/** iOS `InboxPage`'s numbers, on iPhone. */
private object InboxMetrics {
    /** Above the list (`.padding(.top, 16)`). */
    val top = 16.dp
    /** Between a group and the screen's edge (`InboxPage.margin`). */
    val margin = 16.dp
    /** A row's content from its card's edge, and the separator's leading inset. */
    val inset = 14.dp
    /** `defaultMinListRowHeight` on iPhone. */
    val rowHeight = 46.dp
    /** `listSectionSpacing` on iPhone. */
    val groupGap = 18.dp
    /** Under a group's header. */
    val headerGap = 6.dp
}

/** iOS `InboxSource`: the Bot's face or the Task's runtime mark at 18, and its name in 13 semibold. */
@Composable
private fun InboxSource(question: BotQuestion, modifier: Modifier = Modifier) {
    Row(
        modifier.fillMaxWidth()
            .padding(start = InboxMetrics.margin + 4.dp, end = InboxMetrics.margin, bottom = InboxMetrics.headerGap)
            .testTag("inbox-source"),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        AgentAvatar(question.sourceId, question.sourceBot?.agentRuntime ?: question.runtime, size = 18.dp, showBadge = false)
        Text(question.sourceTitle, style = IosText.footnote.copy(fontWeight = FontWeight.SemiBold),
            color = MaterialTheme.colorScheme.secondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/** How many things wait for the person, over the list. */
@Composable
private fun Summary(waiting: Int) {
    Text(if (waiting == 0) stringResource(R.string.mexerica_look_needs_nothing) else stringResource(R.string.mexerica_look_needs_you, waiting),
        Modifier.padding(start = InboxMetrics.margin + 4.dp, end = InboxMetrics.margin, bottom = 12.dp).testTag("inbox-summary"),
        style = IosText.subheadline, color = LocalMuted.current)
}

/**
 * One answer per tap: once a question is answered in the list, the next one or a proposal takes the same place, so the
 * second tap of a double tap would answer it unread. Taps this soon after an answer do nothing.
 */
internal class QuickTaps(private val pauseMs: Long = 700) {
    private var last: Long? = null

    fun take(now: Long): Boolean {
        if (last?.let { now - it < pauseMs } == true) return false
        last = now
        return true
    }
}

/** One tap answers it in the list: a single choice of a few options, with nothing more to read first. */
internal val BotQuestion.quickOptions: List<String>
    get() {
        if (form != null || ownBody != null || request.planId != null || request.desktop != null || !request.files.isNullOrEmpty() ||
            request.mexericaSettings != null || request.mexericaConnect != null) return emptyList()
        return cardReplies(this)?.map { it.second }?.takeIf { it.size in 1..3 }.orEmpty()
    }

private fun cardShape(first: Boolean, last: Boolean): RoundedCornerShape {
    val radius = NuphosRadius.cardCorner
    return RoundedCornerShape(
        topStart = if (first) radius else 0.dp, topEnd = if (first) radius else 0.dp,
        bottomStart = if (last) radius else 0.dp, bottomEnd = if (last) radius else 0.dp,
    )
}

/** One piece of a group's card, on its surface; a hairline under every one but the last. */
@Composable
private fun CardRow(first: Boolean, last: Boolean, modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Box(Modifier.fillMaxWidth().padding(horizontal = InboxMetrics.margin).clip(cardShape(first, last)).background(MaterialTheme.colorScheme.surface).then(modifier)) {
        Column(Modifier.fillMaxWidth().heightIn(min = InboxMetrics.rowHeight), verticalArrangement = Arrangement.Center, content = content)
        if (!last) HorizontalDivider(Modifier.align(Alignment.BottomStart).padding(start = InboxMetrics.inset).testTag("inbox-separator"),
            thickness = 0.5.dp, color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.08f))
    }
}

/**
 * One question of a group's card: the question in up to three lines, under it the job that asked, when a Bot's, and
 * when. [quick] are its answers, in the list.
 */
@Composable
private fun InboxRow(question: BotQuestion, first: Boolean, last: Boolean, quick: List<String>, failure: String?, onQuick: (String) -> Unit, onClick: () -> Unit) {
    CardRow(first, last) {
        Row(Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = onClick).heightIn(min = InboxMetrics.rowHeight)
            .padding(horizontal = InboxMetrics.inset, vertical = 10.dp).testTag("inbox-question"),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(question.request.question, Modifier.testTag("inbox-question-text"), style = IosText.body, fontWeight = FontWeight.Medium,
                    color = MaterialTheme.colorScheme.onSurface, maxLines = 3, overflow = TextOverflow.Ellipsis)
                val about = listOfNotNull(question.title.takeIf { question.sourceBot != null && it.isNotBlank() },
                    question.request.askedAt?.let { runCatching { Instant.parse(it) }.getOrNull() }?.let { HistoryTime.stamp(it) })
                if (about.isNotEmpty()) Text(about.joinToString(" · "), Modifier.testTag("inbox-question-about"), style = IosText.footnote,
                    color = LocalMuted.current, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Icon(painterResource(R.drawable.mexerica_lucide_circle_help), null, Modifier.size(19.dp).testTag("inbox-mark"), tint = IosColor.attention)
        }
        if (quick.isNotEmpty()) Column(Modifier.fillMaxWidth().padding(start = InboxMetrics.inset, end = InboxMetrics.inset, bottom = 14.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)) {
            quick.forEach { option -> QuietButton(option, Modifier.fillMaxWidth().testTag("inbox-quick")) { onQuick(option) } }
        }
        if (failure != null) Text(stringResource(R.string.chats_question_send_failed, failure),
            Modifier.padding(start = InboxMetrics.inset, end = InboxMetrics.inset, bottom = 10.dp), style = IosText.footnote, color = MaterialTheme.colorScheme.error)
    }
}

@Composable
private fun QuietButton(text: String, modifier: Modifier = Modifier, enabled: Boolean = true, onClick: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    Button(onClick, modifier.heightIn(min = 48.dp), enabled = enabled, shape = RoundedCornerShape(12.dp), contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp),
        colors = ButtonDefaults.buttonColors(containerColor = colors.surfaceVariant, contentColor = colors.onSurface)) {
        Text(text, style = IosText.subheadline, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center)
    }
}

@Composable
private fun SectionTitle(text: String) {
    Text(text, Modifier.padding(start = InboxMetrics.margin + 4.dp, end = InboxMetrics.margin, top = InboxMetrics.groupGap, bottom = InboxMetrics.headerGap)
        .semantics { heading() }, style = IosText.footnote, fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onSurfaceVariant)
}

/** What Berga proposes, a handoff or a new Bot, answered here. A new Bot asks a confirmation first. */
private fun LazyListScope.bergaProposals(berga: BergaState, scope: CoroutineScope, tapped: () -> Boolean) {
    val list = berga.waiting.proposals
    if (list.isEmpty()) return
    item(key = "berga") { SectionTitle(stringResource(R.string.mexerica_look_from_berga)) }
    itemsIndexed(list, key = { _, it -> "berga:${it.id}" }) { index, proposal ->
        CardRow(index == 0, index == list.lastIndex) {
            Column(Modifier.fillMaxWidth().padding(horizontal = InboxMetrics.inset, vertical = 12.dp).testTag("inbox-proposal"), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(stringResource(if (proposal.handoff) R.string.mexerica_berga_handoff_kind else R.string.mexerica_berga_specialist_kind),
                    style = IosText.footnote, color = LocalMuted.current)
                Text(if (proposal.handoff) stringResource(R.string.mexerica_berga_pass_to, proposal.name) else proposal.name,
                    style = IosText.body, fontWeight = FontWeight.Medium, color = MaterialTheme.colorScheme.onSurface)
                if (proposal.role.isNotBlank()) Text(proposal.role, style = IosText.subheadline, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Row(Modifier.padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    val free = berga.answering == null
                    QuietButton(stringResource(R.string.mexerica_not_now), Modifier.weight(1f).testTag("inbox-decline"), free) { if (tapped()) scope.launch { berga.answer(proposal, false) } }
                    QuietButton(stringResource(if (proposal.handoff) R.string.mexerica_berga_approve_handoff else R.string.mexerica_berga_create_bot),
                        Modifier.weight(1f).testTag("inbox-approve"), free) {
                        if (!tapped()) Unit else if (proposal.handoff) scope.launch { berga.answer(proposal, true) } else berga.confirming = proposal
                    }
                }
            }
        }
    }
}

/** A device asking into the Vault: its code is compared and it is approved in the Vault itself. */
private fun LazyListScope.vaultDevices(devices: List<VaultDevice>, open: () -> Unit) {
    if (devices.isEmpty()) return
    item(key = "vault") { SectionTitle(stringResource(R.string.mexerica_look_security)) }
    itemsIndexed(devices, key = { _, it -> "vault:${it.id}" }) { index, device ->
        CardRow(index == 0, index == devices.lastIndex) {
            Row(Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = open).padding(horizontal = InboxMetrics.inset, vertical = 12.dp).testTag("inbox-vault"),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Icon(painterResource(R.drawable.mexerica_home_vault), null, Modifier.size(20.dp), tint = MaterialTheme.colorScheme.onSurface)
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(stringResource(R.string.mexerica_look_vault_device), style = IosText.body, fontWeight = FontWeight.Medium, color = MaterialTheme.colorScheme.onSurface)
                    Text(device.name, style = IosText.footnote, color = LocalMuted.current, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                Icon(painterResource(R.drawable.chats_lucide_chevron_right), null, Modifier.size(16.dp), tint = LocalMuted.current)
            }
        }
    }
}

/** iOS's `ProgressView().tint(Theme.muted)`. */
@Composable
private fun InboxLoading(modifier: Modifier) {
    CircularProgressIndicator(modifier.testTag("inbox-loading"), color = LocalMuted.current)
}

/** iOS's empty Inbox: `PageEmptyState` with the Lucide inbox, the tab's own icon. */
@Composable
private fun CaughtUp(modifier: Modifier = Modifier) {
    PageEmptyState(R.drawable.home_tab_inbox, stringResource(R.string.shell_inbox_empty_title),
        stringResource(R.string.shell_inbox_empty_body), modifier, tag = "inbox.empty")
}

/** iOS's Inbox without a team: `SetupEmptyState` with Set up a team. */
@Composable
fun InboxNoTeam(onSetup: () -> Unit) {
    Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).padding(top = InboxMetrics.top)) {
        SetupEmptyState(stringResource(R.string.shell_inbox_no_team_title), stringResource(R.string.shell_inbox_no_team_body),
            stringResource(R.string.shell_set_up_workspace), onSetup, tag = "inbox.no-team")
    }
}

/**
 * The questions snoozed out of the Inbox, a section of the same list as iOS's: "Snoozed" in 13 semibold over a
 * card of rows, each the question in 15 (muted, one line), when it comes back in 13, and Unsnooze in 13 semibold;
 * a row opens nothing. Why one failed sits under it.
 */
@Composable
private fun Snoozed(
    questions: List<BotQuestion>,
    failures: Map<String, String>,
    modifier: Modifier = Modifier,
    onUnsnooze: (BotQuestion) -> Unit,
) {
    val heading = MaterialTheme.colorScheme.primary
    val faint = LocalMuted.current
    val radius = NuphosRadius.cardCorner
    Column(modifier.fillMaxWidth().padding(top = InboxMetrics.groupGap).testTag("inbox-snoozed")) {
        Text(stringResource(R.string.shell_inbox_snoozed), Modifier.padding(start = InboxMetrics.margin + 4.dp, end = InboxMetrics.margin, bottom = InboxMetrics.headerGap),
            style = IosText.footnote.copy(fontWeight = FontWeight.SemiBold), color = MaterialTheme.colorScheme.onSurfaceVariant)
        questions.forEachIndexed { index, question ->
            val shape = RoundedCornerShape(
                topStart = if (index == 0) radius else 0.dp, topEnd = if (index == 0) radius else 0.dp,
                bottomStart = if (index == questions.lastIndex) radius else 0.dp, bottomEnd = if (index == questions.lastIndex) radius else 0.dp,
            )
            Box(Modifier.fillMaxWidth().padding(horizontal = InboxMetrics.margin).clip(shape).background(MaterialTheme.colorScheme.surface)) {
                Column(Modifier.fillMaxWidth().heightIn(min = InboxMetrics.rowHeight).padding(horizontal = InboxMetrics.inset),
                    verticalArrangement = Arrangement.Center) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(question.request.question, Modifier.weight(1f).testTag("inbox-snoozed-question"), style = IosText.subheadline,
                            color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        question.request.snoozedUntil?.let { runCatching { Instant.parse(it) }.getOrNull() }?.let {
                            Text(returnTime(it), style = IosText.footnote, color = faint, maxLines = 1)
                        }
                        Text(stringResource(R.string.shell_inbox_unsnooze),
                            Modifier.heightIn(min = 44.dp).clickable(role = Role.Button) { onUnsnooze(question) }.wrapContentHeight(Alignment.CenterVertically)
                                .testTag("inbox-unsnooze"),
                            style = IosText.footnote.copy(fontWeight = FontWeight.SemiBold), color = heading, maxLines = 1)
                    }
                    failures[question.id]?.let {
                        Text(stringResource(R.string.chats_question_send_failed, it), Modifier.padding(bottom = 8.dp).testTag("inbox-snoozed-failure"),
                            style = IosText.footnote, color = MaterialTheme.colorScheme.error)
                    }
                }
                if (index != questions.lastIndex) HorizontalDivider(Modifier.align(Alignment.BottomStart).padding(start = InboxMetrics.inset),
                    thickness = 0.5.dp, color = heading.copy(alpha = 0.08f))
            }
        }
    }
}
