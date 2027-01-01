// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.ui.chats

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.ConversationSwipeCommand
import ai.nuphos.android.mexerica.ConversationSwipePreference
import ai.nuphos.android.mexerica.ConversationSwipeRow
import ai.nuphos.android.mexerica.home.BotActivity
import ai.nuphos.android.mexerica.home.BotRole
import ai.nuphos.android.mexerica.home.BotRoleTag
import ai.nuphos.android.mexerica.home.ConversationsScreen
import ai.nuphos.android.mexerica.home.activity
import ai.nuphos.android.mexerica.resolveConversationSwipe
import ai.nuphos.android.model.AgentConversation
import ai.nuphos.android.model.ChatFace
import ai.nuphos.android.model.HistoryTime
import ai.nuphos.android.model.NuphosUser
import ai.nuphos.android.model.groupPhotoBytes
import ai.nuphos.android.ui.LocalAgentStore
import ai.nuphos.android.ui.agent.dismissRowActionsOnOutsidePress
import ai.nuphos.android.ui.components.AgentAvatar
import ai.nuphos.android.ui.components.NuphosAvatar
import ai.nuphos.android.ui.components.PageEmptyState
import ai.nuphos.android.ui.theme.IosColor
import ai.nuphos.android.ui.theme.IosText
import ai.nuphos.android.ui.theme.LocalDarkTheme
import ai.nuphos.android.ui.theme.LocalMuted
import ai.nuphos.android.ui.theme.RaisedDark
import ai.nuphos.android.ui.theme.RaisedLight
import android.graphics.BitmapFactory
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.Archive
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.lifecycle.repeatOnLifecycle
import androidx.navigation.NavHostController
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** Whether a chat row has posts the viewer has not read, from the same read state as agents. */
internal object Unread {
    fun AgentConversation.unread(): Boolean {
        this.unread?.boolValue?.let { return it }
        val activity = activitySeq?.numberValue ?: return false
        val read = readSeq?.numberValue ?: return activity > 0
        return activity > read
    }
}

internal fun AgentConversation.hasUnreadPosts(): Boolean = with(Unread) { unread() }

/** Chats where people and agents talk, and each Bot without a chat yet, as on iOS and Desktop. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun ChatsPage(nav: NavHostController, selectedSessionId: String? = null,
    active: Boolean = true) {
    val store = LocalAgentStore.current
    val team = store.selectedTeam?.id
    val context = LocalContext.current
    val swipePreference = remember { ConversationSwipePreference.shared(context) }
    val swipeSettings = swipePreference.settings
    val scope = rememberCoroutineScope()
    ai.nuphos.android.mexerica.projects.BotProjectSheet(ai.nuphos.android.mexerica.home.LocalMexericaHome.current) { scope.launch { store.reload() } }
    // Refreshed with the list while it is on screen, like the iOS list poll. Only while the
    // screen is resumed: a backgrounded app or a page left behind must not keep reading.
    val lifecycle = androidx.lifecycle.compose.LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(store, team, store.workspaceRevision, lifecycle, active) {
        if (!active) return@LaunchedEffect
        lifecycle.repeatOnLifecycle(androidx.lifecycle.Lifecycle.State.RESUMED) {
            // The poll does not read the runtimes, so read them once on opening and on each return,
            // as the Tasks page does: a runtime added elsewhere then replaces the first-runtime prompt.
            store.refreshRuntimes()
            val changes = store.listChanges()
            changes?.let { launch { it.follow() } }
            while (true) {
                store.loadChannels()
                // The agent list too, as iOS polls it: its runtime states are what a Bot's row reads for its dots.
                store.reload()
                if (changes != null) changes.pause { store.listsBusy() } else delay(3_000)
            }
        }
    }
    val home = ai.nuphos.android.mexerica.home.LocalMexericaHome.current
    val unreadOnly = home?.unreadBots == true
    val rows = if (unreadOnly) ai.nuphos.android.mexerica.home.UnreadFilter.bots(store.botsList) else store.botsList
    val sections = ai.nuphos.android.mexerica.home.rememberBotSections()
    val berga = home?.berga ?: remember { ai.nuphos.android.mexerica.berga.BergaState(null) }
    val openSession: (String) -> Unit = { nav.navigate("conversation/${android.net.Uri.encode(it)}") { launchSingleTop = true } }
    var pinRetry by remember(team, store.workspaceRevision) { mutableStateOf<Pair<AgentConversation, Boolean>?>(null) }
    fun pin(row: AgentConversation, pinned: Boolean) {
        pinRetry = row to pinned
        scope.launch { store.setPinned(row, pinned) }
    }
    if (store.pinActionFailed) AlertDialog(
        onDismissRequest = store::clearPinActionError,
        text = { Text(stringResource(R.string.shell_action_failed)) },
        dismissButton = { TextButton(onClick = store::clearPinActionError) { Text(stringResource(R.string.chats_ok)) } },
        confirmButton = { TextButton(onClick = {
            store.clearPinActionError()
            pinRetry?.let { (row, pinned) -> pin(row, pinned) }
        }) { Text(stringResource(R.string.try_again)) } },
    )
    var botArchiveTarget by remember(team, store.workspaceRevision) { mutableStateOf<String?>(null) }
    botArchiveTarget?.let { ai.nuphos.android.ui.agent.ArchiveBotDialog(store, it) { botArchiveTarget = null } }
    ai.nuphos.android.ui.agent.BotArchiveIssueDialog(store)
    // The row actions iOS's Bots page offers (AgentPage.swift rowActions), with the Tasks page's dialogs.
    var renameTarget by remember(team, store.workspaceRevision) { mutableStateOf<AgentConversation?>(null) }
    var unlinkFailed by remember(team, store.workspaceRevision) { mutableStateOf<AgentConversation?>(null) }
    renameTarget?.takeIf { store.canRename(it) }?.let { target ->
        ai.nuphos.android.ui.agent.RenameConversationDialog(store, target) { renameTarget = null }
    }
    if (renameTarget == null) ai.nuphos.android.ui.agent.RowActionErrorDialog(store)
    ai.nuphos.android.ui.agent.WatchErrorDialog(store)
    // iOS unlinks at once, and offers Try again when it fails (AgentStore.swift unlinkParent).
    fun unlink(bot: AgentConversation) {
        store.clearUnlinkError()
        scope.launch { store.unlinkParent(bot); if (store.unlinkError != null) unlinkFailed = bot }
    }
    unlinkFailed?.let { target ->
        AlertDialog(onDismissRequest = { unlinkFailed = null; store.clearUnlinkError() },
            title = { Text(stringResource(R.string.agent_action_failed)) }, text = { Text(store.unlinkError.orEmpty()) },
            dismissButton = { TextButton(onClick = { unlinkFailed = null; store.clearUnlinkError() }) { Text(stringResource(R.string.chats_ok)) } },
            confirmButton = { TextButton(onClick = { unlinkFailed = null; unlink(target) }) { Text(stringResource(R.string.try_again)) } })
    }
    val labels = BotActionLabels(
        archive = stringResource(R.string.agent_archive), turnIntoTask = stringResource(R.string.agent_turn_into_task),
        watch = stringResource(R.string.agent_watch), unwatch = stringResource(R.string.agent_unwatch),
        rename = stringResource(R.string.agent_rename), unlink = stringResource(R.string.agent_unlink))
    fun actions(bot: AgentConversation?): List<ai.nuphos.android.ui.agent.ConversationRowAction> =
        if (bot == null) emptyList() else botRowActions(store, bot, labels,
            archive = { botArchiveTarget = bot.sessionId },
            turnIntoTask = { scope.launch { store.setBot(bot, false) } },
            watch = { scope.launch { store.setWatching(bot) } },
            rename = { store.clearRowActionError(); renameTarget = bot },
            unlink = { unlink(bot) })
    val swipes = remember(team, store.workspaceRevision) { ai.nuphos.android.ui.agent.ConversationRowInteractions() }
    val listState = androidx.compose.foundation.lazy.rememberLazyListState()
    // As a List does on iOS, scrolling closes an open swipe.
    LaunchedEffect(listState.isScrollInProgress) { if (listState.isScrollInProgress) swipes.dismiss() }
    val pinOff = painterResource(R.drawable.bot_pin_off)
    val pinOn = painterResource(R.drawable.bot_pin)
    val archiveIcon = androidx.compose.ui.graphics.vector.rememberVectorPainter(Icons.Outlined.Archive)
    // A Bot's chat is made on the first tap. The list stays up meanwhile, so a failure has a place to show.
    fun openBot(botId: String) {
        scope.launch(kotlinx.coroutines.Dispatchers.Main.immediate) {
            val chat = store.openBotChat(botId) ?: return@launch
            nav.navigate("channel/${android.net.Uri.encode(chat)}") { launchSingleTop = true }
        }
    }
    store.botChatError?.let { message ->
        AlertDialog(
            onDismissRequest = { store.clearBotChatError() },
            text = { Text(message) },
            dismissButton = { TextButton(onClick = { store.clearBotChatError() }) { Text(stringResource(R.string.chats_ok)) } },
            confirmButton = { TextButton(onClick = {
                val botId = store.botChatFailedId
                store.clearBotChatError()
                botId?.let(::openBot)
            }) { Text(stringResource(R.string.try_again)) } },
        )
    }
    val notices = remember { SnackbarHostState() }
    LaunchedEffect(store.notice) { store.notice?.let { notices.showSnackbar(it); store.notice = null } }
    val noComputer = store.hasRuntimes == false
    val screen = ConversationsScreen.of(noComputer, store.channelsLoaded,
        hasRows = store.botsList.isNotEmpty() || store.pins.isNotEmpty(), narrowed = unreadOnly)
    val showInitialLoading = screen == ConversationsScreen.Loading
    // The dialog lives here, so scrolling the card away leaves it open.
    var connecting by remember { mutableStateOf(false) }
    if (connecting) ai.nuphos.android.ui.agent.ConnectComputerFlow { connecting = false }
    val withCard = screen == ConversationsScreen.ChatsWithCard
    // The computers are read after the list may be up: a card that arrives then is still in view.
    LaunchedEffect(withCard) {
        if (withCard && listState.firstVisibleItemIndex <= 1 && listState.firstVisibleItemScrollOffset == 0) listState.scrollToItem(0)
    }
    Column(Modifier.fillMaxSize()) {
    if (home != null && screen != ConversationsScreen.Loading && screen != ConversationsScreen.Prompt && (unreadOnly || store.botsList.isNotEmpty()))
        ai.nuphos.android.mexerica.home.UnreadFilterBar(unreadOnly) { swipes.dismiss(); home.unreadBots = it }
    Box(Modifier.weight(1f).fillMaxWidth()) {
        PullToRefreshBox(
            isRefreshing = store.isRefreshing && !showInitialLoading,
            onRefresh = store::refresh,
            modifier = Modifier.fillMaxSize().testTag("chats-refresh"),
        ) {
            when {
                screen == ConversationsScreen.Prompt -> RefreshableChatsState { ai.nuphos.android.ui.agent.FirstRuntimePrompt() }
                showInitialLoading -> RefreshableChatsState {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        CircularProgressIndicator(Modifier.size(24.dp), strokeWidth = 2.dp, color = LocalMuted.current)
                        Text(
                            stringResource(R.string.chats_loading),
                            style = IosText.subheadline,
                            modifier = Modifier.padding(top = 12.dp),
                            color = LocalMuted.current,
                        )
                    }
                }
                unreadOnly && rows.isEmpty() -> RefreshableChatsState { ai.nuphos.android.mexerica.home.NothingUnread(R.drawable.home_tab_bots) }
                // As iOS's: an empty workspace says what a Bot is, and the top bar's "+" makes the first one.
                rows.isEmpty() && store.pins.isEmpty() && !berga.enabled -> RefreshableChatsState {
                    PageEmptyState(
                        icon = R.drawable.home_tab_bots,
                        title = stringResource(R.string.chats_empty_title),
                        message = stringResource(R.string.chats_empty_body),
                        tag = "bots.empty",
                    )
                }
                else -> LazyColumn(
                    Modifier
                        .fillMaxSize()
                        .background(MaterialTheme.colorScheme.surface)
                        .testTag("chats-list")
                        .dismissRowActionsOnOutsidePress(swipes),
                    state = listState,
                ) {
                    if (withCard) item(key = "connect-computer") { ai.nuphos.android.ui.agent.FirstRuntimeCard { connecting = true } }
                    // Berga runs on a computer, so it waits for one.
                    if (!unreadOnly && !noComputer) ai.nuphos.android.mexerica.berga.bergaItem(this, berga, home, openSession)
                    if (!unreadOnly && store.pins.isNotEmpty()) item(key = "pinned-bots-shelf") {
                        PinShelf(
                            store.pins,
                            activity = store::activity,
                            enabled = !store.savingPins,
                            onOpen = { row ->
                                if (row.isChannel) nav.navigate("channel/${android.net.Uri.encode(row.sessionId)}") { launchSingleTop = true }
                                else openBot(row.sessionId)
                            },
                            onUnpin = { pin(it, false) },
                        )
                    }
                    ai.nuphos.android.mexerica.home.botItems(this, sections.takeUnless { unreadOnly }, rows, store::activity) { row ->
                        // As iOS's `acted`: a Bot's chat acts on its Bot; a group chat has no Bot, so only Pin.
                        val bot = (if (row.isChannel) row.botId else row.sessionId)?.let(store::botRow)?.takeIf { it.isBot }
                        val rowActions = actions(bot)
                        val pinned = store.isPinned(row)
                        val pinLabel = pinActionLabel(row, pinned)
                        // Mexerica (MEP-1435): the swipe button is narrow and says what the swipe settings say.
                        val swipePinLabel = stringResource(if (pinned) R.string.pins_unpin else R.string.pins_pin)
                        val archive = rowActions.firstOrNull { it.id == "archive" }
                        val swipeRow = ConversationSwipeRow(canPin = true, canArchive = archive != null, isBot = bot != null)
                        fun swipeAction(command: ConversationSwipeCommand?): BotSwipeAction? = when (command) {
                            ConversationSwipeCommand.Pin -> BotSwipeAction("pin", swipePinLabel, if (pinned) pinOff else pinOn, !store.savingPins) { pin(row, !pinned) }
                            is ConversationSwipeCommand.Archive -> archive?.let { BotSwipeAction("archive", it.label, archiveIcon, it.enabled, invoke = it.invoke) }
                            null -> null
                        }
                        BotRowSwipe(row.sessionId,
                            leading = swipeAction(resolveConversationSwipe(swipeSettings.leading, swipeRow)),
                            trailing = swipeAction(resolveConversationSwipe(swipeSettings.trailing, swipeRow)),
                            interactions = swipes,
                            accessibilityActions = listOf<Pair<String, () -> Unit>>(pinLabel to { pin(row, !pinned) }) +
                                rowActions.filter { it.enabled }.map { it.label to it.invoke },
                            fullSwipe = swipeSettings.fullSwipe) {
                            ChatRow(row, typing = row.botTyping(store::typingIn), activity = store.activity(row), role = BotRole.label(bot) { stringResource(it) }, selected = row.sessionId == selectedSessionId, opening = store.openingBotId == row.sessionId,
                                pinned = pinned, pinEnabled = !store.savingPins, onPin = { pin(row, !pinned) }, actions = rowActions, bot = bot) {
                                // A tap on any row first closes an open swipe, as on iOS.
                                if (swipes.revealedId != null) swipes.dismiss()
                                else if (row.isChannel) nav.navigate("channel/${android.net.Uri.encode(row.sessionId)}") { launchSingleTop = true }
                                else openBot(row.sessionId)
                            }
                        }
                    }
                }
            }
        }
        ai.nuphos.android.mexerica.berga.BergaOverlays(berga, openSession) { scope.launch { notices.showSnackbar(it) } }
        SnackbarHost(notices, Modifier.align(Alignment.BottomCenter))
    }
    }
}

/** An empty, loading, or setup state still dispatches pull-to-refresh on `Theme.canvas` and scrolls when taller than the viewport. */
@Composable
private fun RefreshableChatsState(content: @Composable () -> Unit) {
    BoxWithConstraints(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) {
        val minHeight = maxHeight
        LazyColumn(Modifier.fillMaxSize()) {
            item {
                Box(Modifier.fillParentMaxWidth().heightIn(min = minHeight), contentAlignment = Alignment.Center) {
                    content()
                }
            }
        }
    }
}

@Composable
@OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)
internal fun ChatRow(chat: AgentConversation, typing: Boolean, activity: BotActivity, role: String?, selected: Boolean, opening: Boolean,
    pinned: Boolean, pinEnabled: Boolean, onPin: () -> Unit,
    actions: List<ai.nuphos.android.ui.agent.ConversationRowAction> = emptyList(), bot: AgentConversation? = null, onOpen: () -> Unit) {
    val title = if (chat.isChannel) chat.displayTitleForChat else chat.displayTitle
    val preview = chat.previewLine
    var menu by remember { mutableStateOf(false) }
    val drag = ai.nuphos.android.mexerica.home.LocalBotRowDrag.current
    val typingLabel = stringResource(R.string.chats_is_typing, title)
    val stateLabel = if (activity == BotActivity.Quiet) null else stringResource(activity.title)
    val openingLabel = stringResource(R.string.chats_opening)
    val heading = MaterialTheme.colorScheme.onSurface
    val muted = LocalMuted.current
    val stamp = heading.copy(alpha = 0.28f)
    val surfaceColor = MaterialTheme.colorScheme.surface
    val rowBackground = if (selected) muted.copy(alpha = 0.12f).compositeOver(surfaceColor) else surfaceColor
    val disc = if (LocalDarkTheme.current) RaisedDark else RaisedLight
    Box { BotPreviewMenu(expanded = menu, onDismissRequest = { menu = false }) {
        BotConversationPreview(chat)
        PinAction(chat, pinned, pinEnabled) { menu = false; onPin() }
        drag?.MenuItem { menu = false }
        ai.nuphos.android.mexerica.projects.BotProjectMenuItem(ai.nuphos.android.mexerica.home.LocalMexericaHome.current, bot) { menu = false }
        actions.forEach { action ->
            DropdownMenuItem(text = { Text(action.label) }, leadingIcon = { Icon(action.icon, null) }, enabled = action.enabled,
                modifier = Modifier.testTag("bot-menu-${action.id}:${chat.sessionId}"),
                onClick = { menu = false; action.invoke() })
        }
    }
    // Laid out as iOS's ListRow (ConversationRow.swift): a 26dp state gutter, a 45dp avatar, 13dp to
    // the text, the name with the Bot's function and the time over one line of preview that ends in its state.
    Row(
        Modifier.fillMaxWidth()
            .background(rowBackground)
            .then(drag?.modifier { menu = true } ?: Modifier)
            .combinedClickable(enabled = !opening, onClick = onOpen,
                onLongClick = { menu = true }.takeIf { drag == null }, onLongClickLabel = stringResource(R.string.chats_more_actions))
            .testTag("chat-row:${chat.sessionId}").semantics {
                contentDescription = listOfNotNull(title, role, if (typing) typingLabel else preview, stateLabel.takeUnless { typing }, openingLabel.takeIf { opening }).joinToString(", ")
            }
            // The chevron's glyph ends 16dp from the edge, as on iOS: its icon box carries 7dp of its own.
            .padding(top = 10.dp, bottom = 10.dp, end = 9.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Spacer(Modifier.width(RowGutter))
        // Every Bot sits on a raised disc with a hairline ring, beneath the art and its runtime badge;
        // a group's faces keep their cluster.
        val group = (chat.faces?.size ?: 0) >= 2
        val ring = heading.copy(alpha = 0.12f)
        Box(Modifier.size(RowAvatar).then(if (group) Modifier else Modifier.drawBehind {
            drawCircle(disc)
            drawCircle(ring, radius = size.minDimension / 2 - 0.5f, style = androidx.compose.ui.graphics.drawscope.Stroke(1f))
        }).testTag("chat-avatar"), contentAlignment = Alignment.Center) {
            if (chat.isChannel) ChatIcon(chat.faces.orEmpty(), title, RowAvatar, chat.groupPhoto)
            else AgentAvatar(chat.sessionId, chat.agentRuntime, RowAvatar)
        }
        Spacer(Modifier.width(13.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.5.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                    Text(title, Modifier.weight(1f, fill = false).testTag("chat-title"), style = IosText.headline, color = heading,
                        maxLines = 1, overflow = TextOverflow.Ellipsis)
                    role?.let { BotRoleTag(it, Modifier.widthIn(max = 112.dp).testTag("chat-role:${chat.sessionId}")) }
                }
                Spacer(Modifier.width(8.dp))
                Text(HistoryTime.stamp(chat.lastActiveAt), Modifier.testTag("chat-stamp:${chat.sessionId}"),
                    style = IosText.footnote.copy(fontFeatureSettings = "tnum"), color = stamp, maxLines = 1)
                // The time and the chevron share the name's line, 11.2dp apart as on iOS: the icon box adds 7dp.
                Box(Modifier.padding(start = 4.dp).size(20.dp), contentAlignment = Alignment.Center) {
                    if (opening) CircularProgressIndicator(Modifier.size(12.dp), strokeWidth = 1.5.dp, color = stamp)
                    else Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight, null, Modifier.size(20.dp).testTag("chat-chevron"), tint = stamp)
                }
            }
            // One line always held, so every row keeps one pitch. Typing dots stand in for the post (#4508).
            Row(Modifier.fillMaxWidth().padding(end = 7.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Box(Modifier.weight(1f).testTag("chat-preview:${chat.sessionId}"), contentAlignment = Alignment.CenterStart) {
                    Text(if (typing) "" else preview.orEmpty(), style = IosText.subheadline, color = LocalMuted.current,
                        minLines = 1, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    if (typing) TypingDots(size = 5.dp, color = IosColor.link)
                }
                when (activity) {
                    BotActivity.Working -> if (!typing) TypingDots(Modifier.testTag("chat-working:${chat.sessionId}"), 5.dp, IosColor.link)
                    BotActivity.Ready -> Icon(painterResource(R.drawable.mexerica_home_check), null,
                        Modifier.size(18.dp).testTag("chat-ready:${chat.sessionId}"), tint = IosColor.success)
                    BotActivity.Quiet -> Unit
                }
            }
        }
    }
    }
}

/** iOS `ListRowMetrics`: the state gutter before the avatar, and the avatar. */
internal val RowGutter = 26.dp
internal val RowAvatar = 45.dp

/** An unnamed chat is called by its one other member, which is how a Bot's 1:1 chat gets its name. */
internal val AgentConversation.displayTitleForChat: String
    @Composable get() = title.ifBlank { faces?.singleOrNull()?.name?.takeIf { it.isNotBlank() } ?: stringResource(R.string.chats_untitled_chat) }

/** Where a group's faces sit in a 36dp box, whoever spoke last largest: left, top and size. */
internal val ChatCluster = listOf(Triple(0f, 0f, 24f), Triple(18f, 12f, 18f), Triple(5f, 22f, 14f))

/**
 * A chat's icon: a group's own photo, the one other member's face, or up to three members clustered
 * as in the design system. A chat with nobody else shows its title's initials.
 */
@Composable
internal fun ChatIcon(faces: List<ChatFace>, title: String, size: Dp, groupPhoto: String? = null) {
    val photo = remember(groupPhoto) {
        groupPhotoBytes(groupPhoto)?.let { BitmapFactory.decodeByteArray(it, 0, it.size)?.asImageBitmap() }
    }
    when {
        photo != null -> Image(photo, null, Modifier.size(size).clip(CircleShape).testTag("chat-group-photo"),
            contentScale = ContentScale.Crop)
        faces.isEmpty() -> NuphosAvatar(NuphosUser(id = "", name = title), size)
        faces.size == 1 -> Face(faces[0], size)
        // Each face's ring cuts the faces beneath it out, so it is whatever lies behind the icon.
        else -> Box(Modifier.size(size).graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }) {
            val scale = size / 36.dp
            faces.take(ChatCluster.size).forEachIndexed { index, face ->
                val (x, y, disc) = ChatCluster[index]
                Box(
                    Modifier.offset((x - 2).dp * scale, (y - 2).dp * scale).size((disc + 4).dp * scale)
                        .drawBehind { drawCircle(Color.Black, blendMode = BlendMode.Clear) },
                )
                Box(
                    Modifier.offset(x.dp * scale, y.dp * scale).size(disc.dp * scale).clip(CircleShape)
                        .background(MaterialTheme.colorScheme.surfaceVariant),
                ) { Face(face, disc.dp * scale, showBadge = false) }
            }
        }
    }
}

@Composable
private fun Face(face: ChatFace, size: Dp, showBadge: Boolean = true) {
    if (face.agent != null) AgentAvatar(face.id, face.agent.provider, size, showBadge)
    else NuphosAvatar(NuphosUser(id = face.id, name = face.name, avatarURL = face.avatarURL.orEmpty()), size)
}
