package ai.nuphos.android.mexerica.mail

import ai.nuphos.android.R
import ai.nuphos.android.ui.profile.PushedPage
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Reply
import androidx.compose.material.icons.outlined.Archive
import androidx.compose.material.icons.outlined.AttachFile
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material.icons.outlined.MarkEmailRead
import androidx.compose.material.icons.outlined.MarkEmailUnread
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Star
import androidx.compose.material.icons.outlined.Tune
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch

/** What the page shows over the list. */
private sealed interface MailScreen {
    data class Read(val key: MailKey) : MailScreen
    data class Write(val number: Int, val session: MailDraftSession) : MailScreen
    data object Accounts : MailScreen
    data object Connect : MailScreen
}

/** The person's E-mail (MEP-1722): the same accounts, folders and drafts as Desktop, on the same routes. */
@Composable
fun MexericaMailPage(store: MailStore, openConnectors: () -> Unit, onBack: () -> Unit) {
    val state = store.state
    val box = remember(store) { MailboxState(store.api) }
    val scope = rememberCoroutineScope()
    LaunchedEffect(store) { store.refresh() }
    if (state?.active == true) Mailbox(store, box, openConnectors, onBack)
    else PushedPage(stringResource(R.string.mexerica_mail_title), onBack, titleTag = "mail-title") {
        // A server without E-mail shows nothing here, and no button leads here.
        if (state != null) TurnOn(store)
        else if (store.failed) MailRetry(stringResource(R.string.mexerica_mail_load_failed)) { scope.launch { store.refresh() } }
    }
}

@Composable
private fun TurnOn(store: MailStore) {
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf<MailFailure?>(null) }
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).navigationBarsPadding().padding(32.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp, Alignment.CenterVertically),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Icon(painterResource(R.drawable.mexerica_home_mail), null, Modifier.size(36.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(stringResource(R.string.mexerica_mail_title), style = MaterialTheme.typography.titleMedium)
        Text(stringResource(R.string.mexerica_mail_intro), color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
        failed?.let { MailNote(stringResource(R.string.mexerica_mail_turn_on_failed) + ". " + stringResource(mailErrorText(it.code)), attention = true) }
        Button(enabled = !busy, modifier = Modifier.heightIn(min = 48.dp).testTag("mail-turn-on"), onClick = {
            busy = true
            failed = null
            scope.launch {
                try { store.state = store.api.activate() } catch (e: MailFailure) { failed = e }
                busy = false
            }
        }) { Text(stringResource(if (busy) R.string.mexerica_mail_turning_on else R.string.mexerica_mail_turn_on)) }
    }
}

@Composable
private fun Mailbox(store: MailStore, box: MailboxState, openConnectors: () -> Unit, onBack: () -> Unit) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val resources = LocalResources.current
    var screen by remember(box) { mutableStateOf<MailScreen?>(null) }
    var written by remember(box) { mutableIntStateOf(0) }
    val list = rememberLazyListState()
    fun say(text: Int, failure: MailFailure? = null) {
        val why = failure?.let { ". " + resources.getString(mailErrorText(it.code)) }.orEmpty()
        Toast.makeText(context, resources.getString(text) + why, Toast.LENGTH_LONG).show()
    }
    fun write(session: MailDraftSession) { screen = MailScreen.Write(++written, session) }
    fun act(keys: Collection<MailKey>, action: MailAction, then: () -> Unit = {}) {
        scope.launch {
            try { box.act(keys, action); then() } catch (e: MailFailure) { say(R.string.mexerica_mail_update_failed, e) }
        }
    }

    LaunchedEffect(box) { box.loadAccounts() }
    LaunchedEffect(box, box.accounts?.map { it.id }, box.place, box.asked) {
        if (!box.accounts.isNullOrEmpty() && (box.messages == null || box.place == MailPlace.Drafts)) box.reload()
    }

    val accounts = box.accounts
    val at = screen
    when {
        accounts == null -> PushedPage(stringResource(R.string.mexerica_mail_title), onBack, titleTag = "mail-title") {
            box.failure?.let { MailRetry(stringResource(mailErrorText(it.code))) { scope.launch { box.loadAccounts() } } } ?: MailLoading()
        }
        accounts.isEmpty() || at == MailScreen.Connect -> MailConnectPage(store, first = accounts.isEmpty(), openConnectors,
            onConnected = { box.put(it); box.show(); screen = null },
            onBack = { if (accounts.isEmpty()) onBack() else screen = MailScreen.Accounts })
        at == MailScreen.Accounts -> MailAccountsPage(store, box, openConnectors,
            onAdd = { screen = MailScreen.Connect }, onBack = { screen = null })
        at is MailScreen.Write -> {
            val close = {
                screen = null
                scope.launch { store.saved(); if (box.place == MailPlace.Drafts) box.loadDrafts() }
                Unit
            }
            androidx.compose.runtime.key(at.number) { MailComposer(store, at.session, accounts, close) }
        }
        at is MailScreen.Read -> {
            val answers = remember(store, accounts, resources) { MailAnswers(store, accounts, resources) }
            val account = box.account(at.key.accountId)
            MailReader(store.api, at.key, account.takeIf { accounts.size > 1 },
                answers = answers,
                onAnswer = { message, answer -> write(answers.start(message, answer)) },
                onAct = { action, done -> act(listOf(at.key), action) { done(); if (action.moves) screen = null } },
                onBack = { screen = null })
        }
        else -> MailListPage(box, list, store.state?.offers("search") == true, onBack,
            onOpen = { screen = MailScreen.Read(it) },
            onWrite = {
                val from = (box.place as? MailPlace.Folder)?.accountId ?: accounts.first().id
                write(MailDraftSession(store.api, from))
            },
            onOpenDraft = { id ->
                scope.launch {
                    try {
                        // The composer just closed may still be saving; read what it, or another device, left.
                        store.saved()
                        box.loadDrafts()
                        box.failure?.let { throw it }
                        box.drafts?.firstOrNull { it.id == id }?.let { write(MailDraftSession(store.api, it.accountId, saved = it)) }
                    } catch (e: MailFailure) { say(R.string.mexerica_mail_open_draft_failed, e) }
                }
            },
            onAccounts = { screen = MailScreen.Accounts },
            onAct = { keys, action -> act(keys, action) },
            onOlder = { scope.launch { try { box.loadOlder() } catch (e: MailFailure) { say(R.string.mexerica_mail_older_failed, e) } } })
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun MailListPage(
    box: MailboxState,
    list: androidx.compose.foundation.lazy.LazyListState,
    filters: Boolean,
    onBack: () -> Unit,
    onOpen: (MailKey) -> Unit,
    onWrite: () -> Unit,
    onOpenDraft: (String) -> Unit,
    onAccounts: () -> Unit,
    onAct: (Collection<MailKey>, MailAction) -> Unit,
    onOlder: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    var choosing by remember { mutableStateOf(false) }
    var selected by remember(box.place, box.query) { mutableStateOf<Set<MailKey>>(emptySet()) }
    val drafts = box.place == MailPlace.Drafts
    val picked = box.messages.orEmpty().filter { it.key in selected }

    PushedPage(
        title = if (picked.isEmpty()) stringResource(R.string.mexerica_mail_title)
            else stringResource(R.string.mexerica_mail_selected, picked.size.toString()),
        onBack = onBack,
        titleTag = "mail-title",
        actions = {
            IconButton(onClick = onWrite, Modifier.testTag("mail-new")) {
                Icon(Icons.Outlined.Edit, stringResource(R.string.mexerica_mail_new))
            }
        },
    ) {
        BackHandler(enabled = picked.isNotEmpty()) { selected = emptySet() }
        if (picked.isEmpty()) PlaceButton(box) { choosing = true }
        else SelectionBar(picked, onClear = { selected = emptySet() }, onAll = { selected = box.messages.orEmpty().mapTo(mutableSetOf()) { it.key } }) {
            onAct(picked.map { it.key }, it)
            selected = emptySet()
        }
        if (!drafts) SearchField(box, filters)
        PullToRefreshBox(isRefreshing = box.loading && box.messages != null, onRefresh = { scope.launch { box.reload() } },
            modifier = Modifier.weight(1f).fillMaxWidth()) {
            val failure = box.failure
            when {
                drafts -> DraftRows(box, onOpenDraft)
                failure?.code == MailboxState.SEARCH_UNSUPPORTED -> Scrolled { MailEmpty(stringResource(R.string.mexerica_mail_error_search)) }
                failure != null -> Scrolled { MailRetry(stringResource(mailErrorText(failure.code))) { scope.launch { box.reload() } } }
                box.messages == null -> MailLoading()
                else -> LazyColumn(Modifier.fillMaxSize().testTag("mail-list"), state = list, contentPadding = PaddingValues(bottom = 24.dp)) {
                    if (box.unread.isNotEmpty()) item {
                        Box(Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
                            MailNote(stringResource(R.string.mexerica_mail_accounts_failed, box.unread.joinToString(", ") { it.address }), attention = true)
                        }
                    }
                    if (box.unsupported.isNotEmpty()) item {
                        Box(Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
                            MailNote(stringResource(R.string.mexerica_mail_search_unsupported, box.unsupported.joinToString(", ") { it.address }), attention = true)
                        }
                    }
                    if (box.messages.isNullOrEmpty()) item {
                        MailEmpty(stringResource(if (box.query.isBlank()) R.string.mexerica_mail_no_messages else R.string.mexerica_mail_no_match))
                    }
                    val outgoing = box.folder?.role in setOf("sent", "drafts")
                    items(box.messages.orEmpty(), key = { "${it.accountId} ${it.id}" }) { message ->
                        MessageRow(message, box.account(message.accountId).takeIf { box.place == MailPlace.All }, outgoing, message.key in selected,
                            onClick = { if (picked.isEmpty()) onOpen(message.key) else selected = selected.toggle(message.key) },
                            onLongClick = { selected = selected.toggle(message.key) })
                    }
                    if (box.hasMore) item {
                        Box(Modifier.fillMaxWidth().navigationBarsPadding(), contentAlignment = Alignment.Center) {
                            TextButton(onClick = onOlder, enabled = !box.loading, modifier = Modifier.heightIn(min = 48.dp).testTag("mail-older")) {
                                Text(stringResource(if (box.loading) R.string.mexerica_mail_loading else R.string.mexerica_mail_load_older))
                            }
                        }
                    }
                }
            }
        }
    }
    if (choosing) PlaceSheet(box, onDismiss = { choosing = false }, onAccounts = { choosing = false; onAccounts() })
}

private fun Set<MailKey>.toggle(key: MailKey) = if (key in this) this - key else this + key

/** Content shorter than the screen still answers to the pull that refreshes. */
@Composable
private fun Scrolled(content: @Composable () -> Unit) = Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) { content() }

@Composable
private fun PlaceButton(box: MailboxState, onClick: () -> Unit) {
    val at = box.place
    val account = (at as? MailPlace.Folder)?.let { box.account(it.accountId) }
    val name = when (at) {
        MailPlace.All -> stringResource(R.string.mexerica_mail_all_accounts)
        MailPlace.Drafts -> stringResource(R.string.mexerica_mail_drafts)
        is MailPlace.Folder -> box.folder?.let { folderName(it) } ?: at.path ?: stringResource(R.string.mexerica_mail_inbox)
    }
    Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable(role = Role.Button, onClickLabel = stringResource(R.string.mexerica_mail_folders), onClick = onClick)
            .padding(horizontal = 16.dp).testTag("mail-place"),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Column(Modifier.weight(1f)) {
            Text(name, style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (account != null) Text(account.address, style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Icon(Icons.Outlined.ExpandMore, null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
private fun SelectionBar(picked: List<MailSummary>, onClear: () -> Unit, onAll: () -> Unit, onAct: (MailAction) -> Unit) =
    Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp).testTag("mail-selection"), verticalAlignment = Alignment.CenterVertically) {
        BarButton(Icons.Outlined.Close, R.string.mexerica_mail_clear_selection, onClick = onClear)
        TextButton(onClick = onAll, Modifier.weight(1f, fill = false).heightIn(min = 48.dp)) {
            Text(stringResource(R.string.mexerica_mail_select_all), maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        val unread = picked.any { !it.read }
        BarButton(if (unread) Icons.Outlined.MarkEmailRead else Icons.Outlined.MarkEmailUnread,
            if (unread) R.string.mexerica_mail_mark_read else R.string.mexerica_mail_mark_unread) { onAct(if (unread) MailAction.Read else MailAction.Unread) }
        BarButton(Icons.Outlined.Archive, R.string.mexerica_mail_archive) { onAct(MailAction.Archive) }
        BarButton(Icons.Outlined.Delete, R.string.mexerica_mail_trash) { onAct(MailAction.Trash) }
    }

@Composable
internal fun BarButton(icon: ImageVector, label: Int, enabled: Boolean = true, onClick: () -> Unit) =
    IconButton(onClick = onClick, enabled = enabled, modifier = Modifier.size(48.dp)) { Icon(icon, stringResource(label)) }

@Composable
private fun SearchField(box: MailboxState, filters: Boolean) {
    var typed by remember(box.place) { mutableStateOf(TextFieldValue(box.query)) }
    val focus = remember { FocusRequester() }
    val text = typed.text
    OutlinedTextField(
        value = typed,
        onValueChange = { typed = it.copy(text = MailRules.oneLine(it.text).take(300)) },
        singleLine = true,
        leadingIcon = { Icon(Icons.Outlined.Search, null) },
        trailingIcon = {
            Row {
                if (text.isNotEmpty() || box.query.isNotEmpty()) IconButton(onClick = { typed = TextFieldValue(); box.show() }) {
                    Icon(Icons.Outlined.Close, stringResource(R.string.mexerica_home_search_clear))
                }
                if (filters) SearchFilters { filter ->
                    val next = "${text.trimEnd()} $filter".trimStart()
                    typed = TextFieldValue(next, TextRange(next.length))
                    focus.requestFocus()
                }
            }
        },
        placeholder = { Text(stringResource(R.string.mexerica_mail_search)) },
        shape = RoundedCornerShape(14.dp),
        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
        keyboardActions = KeyboardActions(onSearch = { defaultKeyboardAction(ImeAction.Done); box.show(query = text.trim()) }),
        modifier = Modifier.fillMaxWidth().focusRequester(focus).padding(horizontal = 16.dp, vertical = 8.dp).testTag("mail-search"),
    )
}

/** Writes a filter in the search field, where the person completes it. */
@Composable
private fun SearchFilters(onPick: (String) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        IconButton(onClick = { open = true }, Modifier.testTag("mail-filters")) { Icon(Icons.Outlined.Tune, stringResource(R.string.mexerica_mail_filters)) }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            listOf(
                R.string.mexerica_mail_filter_sender to "from:",
                R.string.mexerica_mail_filter_cc to "cc:",
                R.string.mexerica_mail_filter_read to "is:read ",
                R.string.mexerica_mail_filter_unread to "is:unread ",
                R.string.mexerica_mail_filter_week to "newer_than:7d ",
                R.string.mexerica_mail_filter_after to "after:${MailRules.searchDay(30)}",
                R.string.mexerica_mail_filter_before to "before:${MailRules.searchDay(0)}",
            ).forEach { (label, filter) -> DropdownMenuItem(text = { Text(stringResource(label)) }, onClick = { open = false; onPick(filter) }) }
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun MessageRow(
    message: MailSummary, account: MailAccount?, outgoing: Boolean, selected: Boolean, onClick: () -> Unit, onLongClick: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val weight = if (message.read) FontWeight.Normal else FontWeight.SemiBold
    val people = (if (outgoing) message.to else message.from).joinToString(", ") { it.shown }
    val unread = stringResource(R.string.mexerica_mail_unread)
    Surface(color = if (selected) scheme.primary.copy(alpha = 0.16f) else scheme.background) {
        Column(
            Modifier.fillMaxWidth().combinedClickable(onClick = onClick, onLongClick = onLongClick)
                .semantics { this.selected = selected; if (!message.read) stateDescription = unread }
                .padding(horizontal = 16.dp, vertical = 10.dp).testTag("mail-row"),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(people.ifBlank { stringResource(if (outgoing) R.string.mexerica_mail_no_recipient else R.string.mexerica_mail_unknown_sender) },
                    Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge, fontWeight = weight, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(mailShortDate(message.date), style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant)
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(subjectText(message.subject), Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium, fontWeight = weight,
                    color = if (message.read) scheme.onSurfaceVariant else scheme.onSurface, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (message.answered) RowIcon(Icons.AutoMirrored.Outlined.Reply, R.string.mexerica_mail_replied)
                if (message.hasAttachments) RowIcon(Icons.Outlined.AttachFile, R.string.mexerica_mail_has_attachments)
                if (message.starred) RowIcon(Icons.Outlined.Star, R.string.mexerica_mail_starred)
            }
            if (account != null) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                AccountDot(account.color)
                Text(account.address, style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}

@Composable
private fun RowIcon(icon: ImageVector, label: Int) =
    Icon(icon, stringResource(label), Modifier.size(16.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)

@Composable
private fun DraftRows(box: MailboxState, onOpen: (String) -> Unit) {
    val scope = rememberCoroutineScope()
    val drafts = box.drafts
    if (box.failure != null) return Scrolled { MailRetry(stringResource(R.string.mexerica_mail_drafts_failed)) { scope.launch { box.loadDrafts() } } }
    if (drafts == null) return MailLoading()
    if (drafts.isEmpty()) return Scrolled { MailEmpty(stringResource(R.string.mexerica_mail_no_drafts)) }
    LazyColumn(Modifier.fillMaxSize().testTag("mail-drafts"), contentPadding = PaddingValues(bottom = 24.dp)) {
        items(drafts.sortedByDescending { it.updatedAt }, key = { it.id }) { draft ->
            Column(
                Modifier.fillMaxWidth().clickable { onOpen(draft.id) }.heightIn(min = 56.dp).padding(horizontal = 16.dp, vertical = 10.dp).testTag("mail-draft"),
                verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(draft.to.joinToString(", ") { it.shown }.ifBlank { stringResource(R.string.mexerica_mail_no_recipient) },
                        Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(mailShortDate(draft.updatedAt), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                Text(subjectText(draft.subject), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (!draft.editable) Text(
                    stringResource(if (draft.state == "sending") R.string.mexerica_mail_sending else R.string.mexerica_mail_state_uncertain),
                    style = MaterialTheme.typography.bodySmall, color = ai.nuphos.android.ui.theme.LocalAttention.current)
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun PlaceSheet(box: MailboxState, onDismiss: () -> Unit, onAccounts: () -> Unit) {
    val accounts = box.accounts.orEmpty()
    val at = box.place
    var open by remember { mutableStateOf((at as? MailPlace.Folder)?.accountId ?: accounts.singleOrNull()?.id) }
    LaunchedEffect(open) {
        open?.takeIf { it !in box.folders }?.let { try { box.loadFolders(it) } catch (_: MailFailure) { } }
    }
    fun go(place: MailPlace) { box.show(place); onDismiss() }
    ModalBottomSheet(onDismissRequest = onDismiss) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).navigationBarsPadding().testTag("mail-places")) {
            if (accounts.size > 1) PlaceRow(stringResource(R.string.mexerica_mail_all_accounts), at == MailPlace.All) { go(MailPlace.All) }
            PlaceRow(stringResource(R.string.mexerica_mail_drafts), at == MailPlace.Drafts) { go(MailPlace.Drafts) }
            HorizontalDivider(Modifier.padding(vertical = 8.dp), color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.08f))
            accounts.forEach { account ->
                PlaceRow(account.address, false, dot = account.color) { open = account.id }
                if (account.needsReconnect) TextButton(onClick = onAccounts, Modifier.padding(start = 36.dp).heightIn(min = 48.dp)) {
                    Text(stringResource(R.string.mexerica_mail_reconnect))
                }
                if (open == account.id) {
                    val folders = box.folders[account.id]
                    if (folders == null) PlaceRow(stringResource(R.string.mexerica_mail_inbox), false, indent = true) { go(MailPlace.Folder(account.id, null)) }
                    folders?.let(MailRules::ordered)?.forEach { folder ->
                        PlaceRow(folderName(folder), at is MailPlace.Folder && at.accountId == account.id && box.folder?.path == folder.path,
                            count = folder.unread, indent = true) { go(MailPlace.Folder(account.id, folder.path)) }
                    }
                }
            }
            HorizontalDivider(Modifier.padding(vertical = 8.dp), color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.08f))
            PlaceRow(stringResource(R.string.mexerica_mail_accounts), false, onClick = onAccounts)
        }
    }
}

@Composable
private fun PlaceRow(label: String, current: Boolean, dot: String? = null, count: Int = 0, indent: Boolean = false, onClick: () -> Unit) = Row(
    Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable(onClick = onClick).semantics { selected = current }
        .padding(start = if (indent) 48.dp else 24.dp, end = 24.dp),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(12.dp),
) {
    if (dot != null) AccountDot(dot)
    Text(label, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis,
        color = if (current) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface,
        fontWeight = if (current) FontWeight.SemiBold else FontWeight.Normal)
    if (count > 0) Text(count.toString(), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
}
