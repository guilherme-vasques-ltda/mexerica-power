package ai.nuphos.android.mexerica.officialmcp

import ai.nuphos.android.R
import ai.nuphos.android.ui.theme.LocalDarkTheme
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import androidx.activity.ComponentActivity
import androidx.activity.compose.LocalActivity
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.shape.CornerBasedShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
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
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.net.toUri
import androidx.core.util.Consumer
import coil3.ImageLoader
import coil3.compose.AsyncImage
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.launch

/** The official MCP cards' part of the Connectors list: the providers, what a tap opens, and the line a change leaves. */
class OfficialMcpGrid internal constructor(
    val providers: List<OfficialMcpProvider>,
    val open: (OfficialMcpProvider) -> Unit,
    val notices: @Composable () -> Unit,
)

/**
 * The person's sign-ins to the official MCP servers (MEP-1032) for [teamId]. Nothing is drawn until the server lists
 * them; an older server (404) keeps the six cards hidden. The sign-in opens in a Custom Tab, returns by
 * `<scheme>://official-mcp-callback` and is completed only with the proof this instance keeps in memory.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun rememberOfficialMcp(teamId: String, token: String, account: String, loader: ImageLoader): OfficialMcpGrid {
    OfficialMcpReturns.account(account)
    val model = remember(token, teamId) { OfficialMcpModel(OfficialMcpApi(token), teamId) }
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val activity = LocalActivity.current as? ComponentActivity
    var detail by remember(model) { mutableStateOf<String?>(null) }
    var disconnecting by remember(model) { mutableStateOf<OfficialMcpProvider?>(null) }

    LaunchedEffect(model) { model.load() }
    DisposableEffect(activity) {
        val listener = Consumer<Intent> { intent -> intent.data?.toString()?.let(OfficialMcpReturns::route) }
        activity?.intent?.data?.toString()?.let(OfficialMcpReturns::route)
        activity?.addOnNewIntentListener(listener)
        onDispose { activity?.removeOnNewIntentListener(listener) }
    }
    LaunchedEffect(model) { snapshotFlow { OfficialMcpReturns.arrived }.filterNotNull().collect { model.complete(it) } }

    fun connect(provider: OfficialMcpProvider, acceptBroad: Boolean) {
        scope.launch {
            val url = model.start(provider, acceptBroad) ?: return@launch
            detail = null
            try {
                CustomTabsIntent.Builder().setShareState(CustomTabsIntent.SHARE_STATE_OFF).build().launchUrl(context, url.toUri())
            } catch (_: Exception) {
                model.notice = OfficialMcpNotice.Failed(R.string.mexerica_official_mcp_error_failed)
            }
        }
    }

    val providers = model.providers.orEmpty()
    detail?.let { id -> providers.firstOrNull { it.id == id } }?.let { provider ->
        OfficialMcpSheet(provider, loader, busy = model.busy, onDismiss = { detail = null },
            onConnect = { accepted -> connect(provider, accepted) }, onDisconnect = { disconnecting = provider })
    }
    disconnecting?.let { provider ->
        val name = provider.known.name
        AlertDialog(onDismissRequest = { disconnecting = null },
            title = { Text(stringResource(R.string.mexerica_official_mcp_disconnect_title, name)) },
            text = {
                Text(when (provider.id) {
                    "dinzo" -> stringResource(R.string.mexerica_official_mcp_disconnect_dinzo)
                    "tally", "beehiiv" -> stringResource(R.string.mexerica_official_mcp_disconnect_local, name)
                    else -> stringResource(R.string.mexerica_official_mcp_disconnect_body, name)
                })
            },
            confirmButton = {
                TextButton({
                    disconnecting = null
                    detail = null
                    scope.launch { model.disconnect(provider.id) }
                }, enabled = !model.busy, modifier = Modifier.testTag("mexerica-official-mcp-disconnect-confirm")) {
                    Text(stringResource(R.string.mexerica_official_mcp_disconnect))
                }
            },
            dismissButton = { TextButton({ disconnecting = null }) { Text(stringResource(R.string.mexerica_chat_connect_cancel)) } })
    }
    return OfficialMcpGrid(providers.sortedBy(OfficialMcpContract::waiting), open = { detail = it.id }, notices = { OfficialMcpNoticeLine(model.notice, waiting = OfficialMcpReturns.arrived == null && OfficialMcpReturns.waiting()?.teamId == teamId) })
}

@Composable
private fun OfficialMcpNoticeLine(notice: OfficialMcpNotice?, waiting: Boolean) {
    val text = when (notice) {
        is OfficialMcpNotice.Connected -> stringResource(R.string.mexerica_official_mcp_connected, OfficialMcpContract.known(notice.provider)?.name.orEmpty())
        is OfficialMcpNotice.Disconnected -> {
            val name = OfficialMcpContract.known(notice.provider)?.name.orEmpty()
            stringResource(if (notice.revoked) R.string.mexerica_official_mcp_disconnected else R.string.mexerica_official_mcp_not_revoked, name)
        }
        is OfficialMcpNotice.Failed -> stringResource(notice.text)
        null -> if (waiting) stringResource(R.string.mexerica_catalog_waiting) else return
    }
    val warn = notice is OfficialMcpNotice.Failed || (notice as? OfficialMcpNotice.Disconnected)?.revoked == false
    Text(text, Modifier.padding(horizontal = 12.dp, vertical = 4.dp).testTag("mexerica-official-mcp-notice"),
        style = MaterialTheme.typography.bodySmall, color = if (warn) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant)
}

/** The provider's own logo, bundled with the app (see ORIGEM.md next to the files). */
@Composable
fun OfficialMcpLogo(provider: OfficialMcpProvider, loader: ImageLoader?, size: Dp = 20.dp) {
    val logo = if (LocalDarkTheme.current) provider.known.logoDark else provider.known.logo
    AsyncImage(model = "file:///android_asset/official-mcp-logos/$logo", imageLoader = loader ?: return,
        contentDescription = null, modifier = Modifier.size(size))
}

/** The "Mexerica Native" tag the Desktop puts on a built-in connector. */
@Composable
fun OfficialMcpNativeTag() {
    Surface(shape = RoundedCornerShape(4.dp), color = MaterialTheme.colorScheme.primary.copy(alpha = 0.18f)) {
        Text(stringResource(R.string.mexerica_official_mcp_native), Modifier.padding(horizontal = 4.dp, vertical = 1.dp), fontSize = 10.sp, lineHeight = 12.sp)
    }
}

@Composable
private fun statusLine(provider: OfficialMcpProvider): String = when (OfficialMcpContract.action(provider)) {
    OfficialMcpAction.Unavailable -> "${stringResource(R.string.mexerica_official_mcp_off)} · ${stringResource(provider.known.text)}"
    OfficialMcpAction.Manage -> stringResource(R.string.mexerica_official_mcp_connected_line)
    OfficialMcpAction.Reconnect -> stringResource(R.string.mexerica_official_mcp_reconnect_line)
    OfficialMcpAction.Computer -> stringResource(R.string.mexerica_official_mcp_on_computer)
    OfficialMcpAction.Closing -> stringResource(R.string.mexerica_official_mcp_closing)
    OfficialMcpAction.Connect -> stringResource(provider.known.text)
}

/** One provider as a row of its category in the Connectors list; [older] is the line of the accounts it took over. */
@Composable
fun OfficialMcpCardRow(provider: OfficialMcpProvider, loader: ImageLoader?, shape: CornerBasedShape, last: Boolean, older: (@Composable () -> Unit)? = null, onOpen: () -> Unit) {
    val action = OfficialMcpContract.action(provider)
    Surface(onClick = onOpen, color = MaterialTheme.colorScheme.surface, shape = shape,
        modifier = Modifier.fillMaxWidth().testTag("mexerica-official-mcp-card-${provider.id}")) {
        Column {
            Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp).heightIn(min = 36.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                OfficialMcpLogo(provider, loader)
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(provider.known.name, fontSize = 15.sp, lineHeight = 20.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        OfficialMcpNativeTag()
                    }
                    if (older != null && action == OfficialMcpAction.Connect) older()
                    else Text(statusLine(provider), fontSize = 12.sp, lineHeight = 16.sp, maxLines = 2, overflow = TextOverflow.Ellipsis,
                        color = if (action == OfficialMcpAction.Reconnect) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant)
                }
                val label = when (action) {
                    OfficialMcpAction.Connect -> if (older == null) R.string.mexerica_catalog_connect else R.string.mexerica_catalog_grid_manage
                    OfficialMcpAction.Reconnect -> R.string.mexerica_official_mcp_reconnect
                    OfficialMcpAction.Manage -> R.string.mexerica_catalog_grid_manage
                    OfficialMcpAction.Unavailable, OfficialMcpAction.Computer, OfficialMcpAction.Closing -> null
                }
                if (label != null) Text(stringResource(label), fontSize = 13.sp, color = MaterialTheme.colorScheme.primary)
            }
            if (!last) HorizontalDivider(Modifier.padding(start = 48.dp), color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.08f))
        }
    }
}

/** Copies the request to send to whoever runs the server. */
@Composable
private fun CopyTurnOnRequest(name: String) {
    val context = LocalContext.current
    val request = stringResource(R.string.mexerica_official_mcp_request, name)
    var copied by remember(name) { mutableStateOf(false) }
    OutlinedButton({
        context.getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText(name, request))
        copied = true
    }, modifier = Modifier.testTag("mexerica-official-mcp-copy-request")) {
        Text(stringResource(if (copied) R.string.chat_share_copied else R.string.mexerica_official_mcp_copy_request))
    }
}

/** A provider's sheet: its line, the broad permission's explicit acceptance, and Connect, Sign in again or Disconnect. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun OfficialMcpSheet(provider: OfficialMcpProvider, loader: ImageLoader?, busy: Boolean, onDismiss: () -> Unit,
                             onConnect: (acceptBroad: Boolean) -> Unit, onDisconnect: () -> Unit) {
    val action = OfficialMcpContract.action(provider)
    var accepted by remember(provider.id) { mutableStateOf(false) }
    ModalBottomSheet(onDismissRequest = onDismiss, containerColor = MaterialTheme.colorScheme.background,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        LazyColumn(Modifier.fillMaxWidth().testTag("mexerica-official-mcp-detail"), contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)) {
            item {
                Row(Modifier.fillMaxWidth().heightIn(min = 56.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    OfficialMcpLogo(provider, loader, 28.dp)
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(provider.known.name, Modifier.semantics { heading() }, style = MaterialTheme.typography.titleMedium, maxLines = 1)
                        OfficialMcpNativeTag()
                    }
                    TextButton(onDismiss) { Text(stringResource(R.string.done)) }
                }
            }
            item { Text(stringResource(provider.known.text), style = MaterialTheme.typography.bodyMedium) }
            item {
                Text(when (action) {
                    OfficialMcpAction.Connect -> stringResource(R.string.mexerica_official_mcp_own_sign_in)
                    OfficialMcpAction.Unavailable -> stringResource(R.string.mexerica_official_mcp_ask, provider.known.name)
                    else -> statusLine(provider)
                },
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.testTag("mexerica-official-mcp-status"))
            }
            val signIn = action == OfficialMcpAction.Connect || action == OfficialMcpAction.Reconnect
            val step = provider.known.step
            if (signIn && step != null) item {
                Text(stringResource(step), style = MaterialTheme.typography.bodyMedium, modifier = Modifier.testTag("mexerica-official-mcp-step"))
            }
            if (signIn && provider.broadOnly) item {
                Surface(color = MaterialTheme.colorScheme.surface, shape = MaterialTheme.shapes.large, modifier = Modifier.fillMaxWidth().testTag("mexerica-official-mcp-broad")) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(stringResource(R.string.mexerica_official_mcp_broad_title), style = MaterialTheme.typography.titleSmall)
                        Text(stringResource(R.string.mexerica_official_mcp_broad_body, provider.known.name), style = MaterialTheme.typography.bodySmall)
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Checkbox(accepted, { accepted = it }, modifier = Modifier.testTag("mexerica-official-mcp-broad-accept"))
                            Text(stringResource(R.string.mexerica_official_mcp_broad_accept), style = MaterialTheme.typography.bodyMedium)
                        }
                    }
                }
            }
            item {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (action == OfficialMcpAction.Unavailable) CopyTurnOnRequest(provider.known.name)
                    if (signIn) Button({ onConnect(accepted) }, enabled = !busy && OfficialMcpContract.canStart(provider, accepted),
                        modifier = Modifier.testTag("mexerica-official-mcp-connect")) {
                        Text(stringResource(if (action == OfficialMcpAction.Reconnect) R.string.mexerica_official_mcp_reconnect else R.string.mexerica_catalog_connect))
                    }
                    if (provider.connection != null && action != OfficialMcpAction.Closing) OutlinedButton(onDisconnect, enabled = !busy,
                        modifier = Modifier.testTag("mexerica-official-mcp-disconnect")) { Text(stringResource(R.string.mexerica_official_mcp_disconnect)) }
                }
            }
            item { Spacer(Modifier.size(24.dp)) }
        }
    }
}
