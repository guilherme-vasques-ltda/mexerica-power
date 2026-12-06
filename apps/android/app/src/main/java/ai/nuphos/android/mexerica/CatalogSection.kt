package ai.nuphos.android.mexerica

import ai.nuphos.android.R
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.NuphosApi
import ai.nuphos.android.model.ConnectorCatalog
import ai.nuphos.android.ui.LocalAgentStore
import ai.nuphos.android.ui.LocalAuthSession
import android.content.Intent
import androidx.activity.ComponentActivity
import androidx.activity.compose.LocalActivity
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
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
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import androidx.core.util.Consumer
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import coil3.ImageLoader
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

/**
 * The member's Mexerica Plugins services on the Connectors screen (MEP-79, MEP-279), the Android side of Desktop's
 * `use-catalog-grid.tsx`, `CatalogServiceRow.tsx` and `CatalogConnections.tsx`: each service is a card in its category
 * of the list, and a service's accounts are managed in its own sheet. Kept above the list, so scrolling never drops a
 * sign-in in progress; the sheets and dialogs it opens are drawn here. It shows nothing until the server announces
 * `composioCatalog` and `composioConnections`, and an older server is never asked anything beyond the capabilities.
 * The sign-in opens in a Custom Tab and returns by `<scheme>://composio-connection`, routed as the chat card's is.
 */
@OptIn(ExperimentalLayoutApi::class, ExperimentalMaterial3Api::class)
@Composable
internal fun rememberCatalogGrid(teamId: String?, loader: ImageLoader): CatalogGridState {
    teamId ?: return CatalogGridState.Off
    val auth = LocalAuthSession.current
    ChatConnectSession.watch(auth)
    val token = auth.token ?: return CatalogGridState.Off
    ChatConnectSession.account(auth.signedInId() ?: return CatalogGridState.Off)
    val api = remember(token) { ChatConnectApi(token) }
    val model = remember(api, teamId) { CatalogModel(api, teamId) }
    val progress = remember(api, teamId) { ChatConnectReturns.progress("catalog|$teamId") }
    val teamProgress = remember(api, teamId) { ChatConnectReturns.progress("catalog-team|$teamId") }
    val isAdmin = LocalAgentStore.current.teams.firstOrNull { it.id == teamId }?.isAdministrator == true
    val team = remember(token, teamId, isAdmin) { TeamModel(TeamApi(token), api, teamId, isAdmin) { NuphosApi.teamMembers(token, teamId, includeRemoved = false) } }
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val activity = LocalActivity.current as? ComponentActivity
    val pages = remember(api) { CatalogPickerModel(api) }
    var query by remember(model) { mutableStateOf("") }
    var detail by remember(model) { mutableStateOf<String?>(null) }
    var pickingTeam by remember(model) { mutableStateOf(false) }
    var sharing by remember(model) { mutableStateOf<CatalogConnection?>(null) }
    var shareProblem by remember(model) { mutableStateOf<ChatConnectProblem?>(null) }
    var shareSent by remember(model) { mutableStateOf(false) }
    var removing by remember(model) { mutableStateOf<CatalogConnection?>(null) }
    var renaming by remember(model) { mutableStateOf<CatalogConnection?>(null) }
    var connected by remember(model) { mutableStateOf<String?>(null) }
    var renameError by remember(model) { mutableStateOf<Int?>(null) }

    LaunchedEffect(model) { model.load() }
    LaunchedEffect(team, model.capabilities) { team.load(model.capabilities) }
    DisposableEffect(activity) {
        val listener = Consumer<Intent> { intent -> intent.data?.toString()?.let(ChatConnectReturns::route) }
        activity?.intent?.data?.toString()?.let(ChatConnectReturns::route)
        activity?.addOnNewIntentListener(listener)
        onDispose { activity?.removeOnNewIntentListener(listener) }
    }

    fun failed(code: String?, progress: ChatConnectProgress) {
        val reason = ChatConnectContract.connectError(code)
        progress.problem = when (reason) {
            CatalogConnectError.Cancelled -> ChatConnectProblem(R.string.mexerica_chat_connect_connect_failed, R.string.mexerica_catalog_cancelled)
            else -> ChatConnectProblem(R.string.mexerica_chat_connect_connect_failed, connectMessage(reason))
        }
    }
    suspend fun complete(returned: ChatConnectReturn, asNew: Boolean, toTeam: Boolean = false) {
        val progress = if (toTeam) teamProgress else progress
        val code = returned.code
        if (returned.error != null || code == null) return failed(returned.error ?: "missing_code", progress)
        try {
            val connection = api.complete(teamId, returned.state, code, asNew, toTeam)
            connected = PluginsCopy.errorMessage(connection.displayName)
            if (toTeam) team.load() else model.load()
        } catch (e: CancellationException) { throw e } catch (e: Exception) {
            val reason = (e as? AgentChatApi.Conflict.Other)?.code
            if (reason == "composio_identity_mismatch" && !asNew) progress.otherAccount = returned
            else failed(if (reason == "composio_identity_mismatch") null else reason, progress)
        }
    }
    LaunchedEffect(progress) { ChatConnectReturns.deliver(progress) { complete(it, asNew = false) } }
    LaunchedEffect(teamProgress) { ChatConnectReturns.deliver(teamProgress) { complete(it, asNew = false, toTeam = true) } }

    fun connect(toolkit: String, reconnect: String? = null, toTeam: Boolean = false): Boolean {
        if (model.busy || team.busy || progress.busy != null || teamProgress.busy != null) return false
        val progress = if (toTeam) teamProgress else progress
        progress.problem = null
        connected = null
        progress.busy = ChatConnectProgress.Busy.Connect
        scope.launch {
            var started = false
            try {
                val (state, url) = model.start(toolkit, reconnect, toTeam) ?: return@launch
                ChatConnectReturns.begin(progress, state)
                started = true
                CustomTabsIntent.Builder().setShareState(CustomTabsIntent.SHARE_STATE_OFF).build().launchUrl(context, url.toUri())
                lifecycle.currentStateFlow.first { !it.isAtLeast(Lifecycle.State.RESUMED) }
                lifecycle.currentStateFlow.first { it.isAtLeast(Lifecycle.State.RESUMED) }
            } catch (e: CancellationException) { throw e } catch (e: Exception) {
                val reason = (e as? AgentChatApi.Conflict.Other)?.code
                progress.problem = ChatConnectProblem(R.string.mexerica_chat_connect_connect_failed,
                    if (reason == null) R.string.mexerica_chat_connect_error_failed else connectMessage(ChatConnectContract.connectError(reason)))
            } finally {
                if (!started || progress.flow != null) progress.busy = null
            }
        }
        return true
    }

    LaunchedEffect(model.visible) {
        if (!model.visible) { detail = null; pickingTeam = false; removing = null; renaming = null; sharing = null }
    }
    val enabled = model.visible && !model.loadFailed
    LaunchedEffect(pages.edits, enabled) {
        if (!enabled) return@LaunchedEffect
        if (query.isNotEmpty()) delay(300)
        pages.search(query.trim())
    }
    val notices: @Composable () -> Unit = {
        if (!model.visible) {
            if (progress.problem != null || connected != null) Column(Modifier.fillMaxWidth().padding(top = 8.dp).testTag("mexerica-catalog-notice-only")) {
                connected?.let { Text(stringResource(R.string.mexerica_catalog_connected, it), Modifier.padding(horizontal = 12.dp).testTag("mexerica-catalog-notice")) }
                ChatConnectProblemText(progress.problem)
            }
        } else Column(Modifier.fillMaxWidth().testTag("mexerica-catalog"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            connected?.let { Text(stringResource(R.string.mexerica_catalog_connected, it), Modifier.padding(horizontal = 12.dp).testTag("mexerica-catalog-notice")) }
            ChatConnectProblemText(progress.problem)
            ChatConnectProblemText(shareProblem)
            if (shareSent) Text(stringResource(R.string.mexerica_team_share_sent), Modifier.padding(horizontal = 12.dp).testTag("mexerica-team-share-sent"))
            if (progress.busy == ChatConnectProgress.Busy.Connect || teamProgress.busy == ChatConnectProgress.Busy.Connect) {
                Text(stringResource(R.string.mexerica_catalog_waiting), Modifier.padding(horizontal = 12.dp), style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (model.loadFailed) {
                Text(stringResource(R.string.mexerica_catalog_load_failed), Modifier.padding(horizontal = 12.dp), color = MaterialTheme.colorScheme.error)
                TextButton({ scope.launch { model.load() } }) { Text(stringResource(R.string.connectors_retry)) }
            }
        }
    }
    val categories = CatalogGridContract.order(ConnectorCatalog.categoryOrder, enabled = true)
    val all = if (enabled) CatalogGridContract.cards(pages.items, model.connections.orEmpty(), "", categories) else emptyList()
    detail?.let { slug -> all.firstOrNull { it.slug == slug } }?.let { card ->
        ModalBottomSheet(onDismissRequest = { detail = null }, containerColor = MaterialTheme.colorScheme.background,
            sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
            LazyColumn(Modifier.fillMaxWidth().testTag("mexerica-catalog-detail"), contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)) {
                item { CatalogServiceHeader(card, loader) { detail = null } }
                item { notices() }
                items(card.accounts, key = { it.id }) { connection ->
                    Surface(color = MaterialTheme.colorScheme.surface, shape = MaterialTheme.shapes.large,
                        modifier = Modifier.fillMaxWidth().testTag("mexerica-catalog-row-${connection.id}")) {
                        Column(Modifier.padding(horizontal = 16.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Column {
                                Text(model.label(connection), maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text(
                                    when {
                                        connection.status == "needs_reconnect" -> stringResource(R.string.mexerica_catalog_reconnect_required)
                                        connection.project == "bound" -> stringResource(R.string.mexerica_catalog_project_confirmed)
                                        else -> stringResource(R.string.mexerica_catalog_only_me)
                                    },
                                    style = MaterialTheme.typography.bodySmall,
                                    color = if (connection.status == "needs_reconnect") MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
                                    maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                            FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                if (CatalogScreenContract.canReconnect(connection, model.capabilities)) {
                                    TextButton({ connect(connection.toolkit, connection.id) }, enabled = progress.busy == null && !model.busy,
                                        modifier = Modifier.testTag("mexerica-catalog-reconnect-${connection.id}")) { Text(stringResource(R.string.mexerica_catalog_reconnect)) }
                                }
                                if (model.renamable(connection) != null) {
                                    TextButton({ renameError = null; renaming = connection }, enabled = progress.busy == null && !model.busy,
                                        modifier = Modifier.testTag("mexerica-catalog-rename-${connection.id}")) { Text(stringResource(R.string.mexerica_catalog_rename)) }
                                }
                                if (team.screens.shares && connection.status == "active") {
                                    TextButton({ sharing = connection }, enabled = progress.busy == null && !model.busy && !team.busy,
                                        modifier = Modifier.testTag("mexerica-team-share-${connection.id}")) { Text(stringResource(R.string.mexerica_team_share)) }
                                }
                                TextButton({ removing = connection }, enabled = progress.busy == null && !model.busy,
                                    modifier = Modifier.testTag("mexerica-catalog-remove-${connection.id}")) { Text(stringResource(R.string.mexerica_catalog_remove)) }
                            }
                        }
                    }
                }
                item {
                    Text(stringResource(R.string.mexerica_catalog_each_starts_empty), Modifier.padding(horizontal = 12.dp), style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                if (ChatConnectContract.startRoute(card.slug, model.capabilities) == "start") item {
                    OutlinedButton({ connect(card.slug) }, enabled = progress.busy == null && !model.busy, modifier = Modifier.testTag("mexerica-catalog-add-account")) {
                        Icon(Icons.Default.Add, null, Modifier.size(18.dp))
                        Spacer(Modifier.size(8.dp))
                        Text(stringResource(if (card.accounts.isEmpty()) R.string.mexerica_catalog_connect else R.string.mexerica_catalog_grid_add_another))
                    }
                }
                item { Spacer(Modifier.size(24.dp)) }
            }
        }
    }
    if (pickingTeam && team.isAdmin) CatalogPicker(api, busy = model.busy || team.busy || teamProgress.busy != null, onDismiss = { pickingTeam = false },
        onConnect = { entry -> if (connect(entry.slug, toTeam = true)) pickingTeam = false })

    sharing?.let { target ->
        AlertDialog(onDismissRequest = { sharing = null },
            title = { Text(stringResource(R.string.mexerica_team_share_title)) },
            text = { Text(stringResource(R.string.mexerica_team_share_body, model.label(target))) },
            confirmButton = {
                TextButton({
                    sharing = null
                    shareProblem = null
                    shareSent = false
                    scope.launch {
                        val error = team.requestShare(target.id)
                        if (error == null) shareSent = true else shareProblem = ChatConnectProblem(R.string.mexerica_team_error_share, teamReason(error))
                    }
                }, enabled = !team.busy, modifier = Modifier.testTag("mexerica-team-share-confirm")) { Text(stringResource(R.string.mexerica_team_share_confirm)) }
            },
            dismissButton = { TextButton({ sharing = null }) { Text(stringResource(R.string.mexerica_chat_connect_cancel)) } })
    }

    removing?.let { target ->
        AlertDialog(onDismissRequest = { removing = null },
            title = { Text(stringResource(R.string.mexerica_catalog_remove_title)) },
            text = { Text(stringResource(R.string.mexerica_catalog_remove_body, model.label(target))) },
            confirmButton = {
                TextButton({
                    removing = null
                    connected = null
                    scope.launch {
                        try { model.remove(target) } catch (e: CancellationException) { throw e } catch (_: Exception) {
                            progress.problem = ChatConnectProblem(R.string.mexerica_catalog_remove_failed)
                        }
                    }
                }, enabled = !model.busy, modifier = Modifier.testTag("mexerica-catalog-remove-confirm")) { Text(stringResource(R.string.mexerica_catalog_remove)) }
            },
            dismissButton = { TextButton({ removing = null }) { Text(stringResource(R.string.mexerica_chat_connect_cancel)) } })
    }

    renaming?.let { target ->
        var name by remember(target.id) { mutableStateOf(model.renamable(target)?.name.orEmpty()) }
        AlertDialog(onDismissRequest = { if (!model.busy) renaming = null },
            title = { Text(stringResource(R.string.mexerica_catalog_rename_title)) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(name, { name = it.take(ChatConnectContract.NAME_LIMIT); renameError = null }, singleLine = true,
                        label = { Text(stringResource(R.string.mexerica_chat_connect_name)) },
                        placeholder = { Text(model.label(target)) },
                        modifier = Modifier.fillMaxWidth().testTag("mexerica-catalog-rename-field"))
                    Text(stringResource(R.string.mexerica_catalog_rename_hint), style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant)
                    renameError?.let {
                        Text(stringResource(it), Modifier.testTag("mexerica-catalog-rename-error"), style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.error)
                    }
                }
            },
            confirmButton = {
                TextButton({
                    renameError = null
                    connected = null
                    scope.launch {
                        model.rename(target, name) { result ->
                            when (result) {
                                CatalogRename.Done -> renaming = null
                                CatalogRename.Unavailable -> renameError = R.string.mexerica_catalog_rename_taken
                                CatalogRename.Invalid -> renameError = R.string.mexerica_catalog_rename_invalid
                                CatalogRename.Failed -> renameError = R.string.mexerica_catalog_rename_failed
                                CatalogRename.Busy -> Unit
                                CatalogRename.Stale -> {
                                    renaming = null
                                    progress.problem = ChatConnectProblem(R.string.mexerica_catalog_rename_failed, R.string.mexerica_catalog_rename_stale)
                                }
                            }
                        }
                    }
                }, enabled = !model.busy, modifier = Modifier.testTag("mexerica-catalog-rename-save")) { Text(stringResource(R.string.mexerica_catalog_save)) }
            },
            dismissButton = { TextButton({ renaming = null }, enabled = !model.busy) { Text(stringResource(R.string.mexerica_chat_connect_cancel)) } })
    }

    for ((flow, toTeam) in listOf(progress to false, teamProgress to true)) flow.otherAccount?.let { other ->
        val progress = flow
        AlertDialog(onDismissRequest = { progress.otherAccount = null },
            title = { Text(stringResource(R.string.mexerica_chat_connect_other_account)) },
            text = { Text(stringResource(R.string.mexerica_catalog_other_account_body)) },
            confirmButton = {
                TextButton({
                    if (progress.otherAccount !== other) return@TextButton
                    progress.otherAccount = null
                    progress.busy = ChatConnectProgress.Busy.Connect
                    scope.launch { try { complete(other, asNew = true, toTeam = toTeam) } finally { progress.busy = null } }
                }, modifier = Modifier.testTag("mexerica-catalog-add-as-new")) { Text(stringResource(R.string.mexerica_chat_connect_add_as_new)) }
            },
            dismissButton = { TextButton({ progress.otherAccount = null }) { Text(stringResource(R.string.mexerica_chat_connect_cancel)) } })
    }
    return CatalogGridState(
        enabled = enabled,
        query = query,
        onQuery = { text -> CatalogScreenContract.acceptedQuery(query, text)?.let { query = it; pages.typing() } },
        cards = all.filter { CatalogGridContract.matches(query, it.name, it.slug) },
        pages = pages,
        loader = loader,
        label = model::label,
        open = { card -> if (card.accounts.isEmpty()) connect(card.slug) else detail = card.slug },
        notices = notices,
        team = {
            if (model.visible) MexericaTeamSection(team, signInBusy = progress.busy != null || teamProgress.busy != null || model.busy, problem = teamProgress.problem,
                onConnect = { teamProgress.problem = null; pickingTeam = true },
                onReconnect = { row -> connect(row.connection.toolkit, TeamContract.reconnectTarget(row, team.capabilities), toTeam = true) })
        },
    )
}

private val STALE_NAMES = setOf("connection_name_changed", "connection_identity_changed", "connection_names_changed")

private fun connectMessage(reason: CatalogConnectError) = when (reason) {
    CatalogConnectError.Limit -> R.string.mexerica_chat_connect_error_limit
    CatalogConnectError.PendingLimit -> R.string.mexerica_chat_connect_error_pending_limit
    CatalogConnectError.NeedsSetup -> R.string.mexerica_chat_connect_error_needs_setup
    CatalogConnectError.NotConfigured -> R.string.mexerica_chat_connect_error_not_configured
    else -> R.string.mexerica_chat_connect_error_failed
}

@Composable
private fun CatalogInitial(name: String) {
    Box(Modifier.size(36.dp), contentAlignment = Alignment.Center) {
        Surface(shape = CircleShape, color = MaterialTheme.colorScheme.surfaceContainerHigh, modifier = Modifier.size(36.dp)) {
            Box(contentAlignment = Alignment.Center) { Text(name.take(1).uppercase(), style = MaterialTheme.typography.labelLarge) }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CatalogPicker(api: ChatConnectApi, busy: Boolean, onDismiss: () -> Unit, onConnect: (CatalogEntry) -> Unit) {
    val picker = remember(api) { CatalogPickerModel(api) }
    val scope = rememberCoroutineScope()
    var query by remember { mutableStateOf("") }
    LaunchedEffect(picker.edits) {
        if (query.isNotEmpty()) delay(300)
        picker.search(query.trim())
    }
    val listed = CatalogScreenContract.listed(picker.items)
    ModalBottomSheet(onDismissRequest = onDismiss, containerColor = MaterialTheme.colorScheme.background,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(Modifier.fillMaxWidth().heightIn(max = 720.dp).fillMaxHeight().testTag("mexerica-catalog-picker")) {
            Box(Modifier.fillMaxWidth().heightIn(min = 56.dp)) {
                Text(stringResource(R.string.mexerica_catalog_add), Modifier.align(Alignment.Center).padding(horizontal = 72.dp).semantics { heading() },
                    style = MaterialTheme.typography.titleMedium)
                TextButton(onDismiss, Modifier.align(Alignment.CenterEnd)) { Text(stringResource(R.string.done)) }
            }
            OutlinedTextField(query, { text -> CatalogScreenContract.acceptedQuery(query, text)?.let { query = it; picker.typing() } }, singleLine = true,
                placeholder = { Text(stringResource(R.string.mexerica_catalog_search)) },
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp).testTag("mexerica-catalog-search"))
            Text(stringResource(R.string.mexerica_catalog_sign_in_note), Modifier.padding(horizontal = 16.dp), style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant)
            LazyColumn(Modifier.weight(1f).fillMaxWidth().testTag("mexerica-catalog-list"), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                if (picker.loading) item {
                    Box(Modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
                }
                if (!picker.loading && picker.failed && listed.isEmpty()) item {
                    Text(stringResource(R.string.mexerica_catalog_load_failed), Modifier.padding(16.dp), color = MaterialTheme.colorScheme.error)
                }
                if (!picker.loading && !picker.failed && listed.isEmpty()) item {
                    Text(stringResource(R.string.mexerica_catalog_none_found), Modifier.padding(16.dp), color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                items(listed, key = { it.slug }) { entry ->
                    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp).testTag("mexerica-catalog-entry-${entry.slug}"),
                        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        CatalogInitial(entry.name)
                        Column(Modifier.weight(1f)) {
                            Text(entry.name, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(listOf(stringResource(authLabel(entry.authState)), entry.description).filter { it.isNotEmpty() }.joinToString(" · "),
                                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 2, overflow = TextOverflow.Ellipsis)
                        }
                        OutlinedButton({ picker.connectable(entry.slug)?.let(onConnect) }, enabled = CatalogScreenContract.canConnect(entry) && !busy && !picker.loading,
                            modifier = Modifier.testTag("mexerica-catalog-connect-${entry.slug}")) {
                            Text(stringResource(R.string.mexerica_catalog_connect))
                        }
                    }
                }
                if (CatalogScreenContract.needsPreparation(listed)) item {
                    Text(stringResource(R.string.mexerica_catalog_needs_preparation), Modifier.padding(horizontal = 16.dp, vertical = 8.dp).testTag("mexerica-catalog-preparation"),
                        style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                if (!picker.loading && picker.failed && listed.isNotEmpty()) item {
                    Text(stringResource(R.string.mexerica_catalog_load_failed), Modifier.padding(horizontal = 16.dp), color = MaterialTheme.colorScheme.error)
                }
                if (picker.nextCursor != null) item {
                    Box(Modifier.fillMaxWidth().padding(8.dp), contentAlignment = Alignment.Center) {
                        OutlinedButton({ scope.launch { picker.more() } }, enabled = !picker.loadingMore && !picker.loading,
                            modifier = Modifier.testTag("mexerica-catalog-more")) { Text(stringResource(R.string.mexerica_catalog_show_more)) }
                    }
                }
                item { Spacer(Modifier.size(24.dp)) }
            }
        }
    }
}

private fun authLabel(state: String) = when (state) {
    CatalogScreenContract.MANAGED -> R.string.mexerica_catalog_auth_sign_in
    "personal_key" -> R.string.mexerica_catalog_auth_key
    else -> R.string.mexerica_catalog_auth_setup
}
