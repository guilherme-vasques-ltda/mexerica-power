package ai.nuphos.android.mexerica

import ai.nuphos.android.R
import ai.nuphos.android.model.ConnectorBinding
import ai.nuphos.android.model.ConnectorCatalog
import ai.nuphos.android.ui.connectors.ConnectorLogo
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.annotation.StringRes
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.ImageLoader
import coil3.compose.AsyncImage
import kotlinx.coroutines.launch

/** What the Connectors list draws of Mexerica Plugins; [Off] leaves the list as it is on a server without the catalog. */
class CatalogGridState internal constructor(
    internal val enabled: Boolean,
    internal val query: String,
    internal val onQuery: (String) -> Unit,
    internal val cards: List<CatalogCard>,
    internal val pages: CatalogPickerModel?,
    internal val loader: ImageLoader?,
    internal val label: (CatalogConnection) -> String,
    internal val open: (CatalogCard) -> Unit,
    internal val notices: @Composable () -> Unit,
    internal val team: @Composable () -> Unit,
    private val replaced: Set<String> = emptySet(),
) {
    /** False for a native connector an official one replaces; its accounts stay on the connected page. */
    fun lists(provider: String): Boolean = provider !in replaced

    /** A native connector stays listed when every word of the search names it. */
    fun matches(row: ConnectorBinding): Boolean =
        !enabled || CatalogGridContract.matches(query, row.label, row.detail, ConnectorCatalog.named(row.provider)?.title, row.provider)

    fun order(native: List<String>): List<String> = CatalogGridContract.order(native, enabled)

    fun has(category: String): Boolean = cards.any { it.category == category }

    /** A category's native connectors and catalog cards as one block; each entry is a [ConnectorBinding] or a [CatalogCard]. */
    fun merge(category: String, rows: List<ConnectorBinding>): List<Any> =
        if (!enabled) rows else CatalogGridContract.merge(rows, { ConnectorCatalog.named(it.provider)?.title ?: it.provider }, cards.filter { it.category == category })

    fun keyOf(entry: Any): Any = (entry as? CatalogCard)?.let { "mexerica-catalog:${it.slug}" } ?: (entry as ConnectorBinding).key

    @Composable
    fun Card(entry: Any, index: Int, size: Int) = CatalogServiceCard(this, entry as CatalogCard, index, size)

    /** The category's title: ours, else the Desktop's name while the catalog is on, else the native one. */
    @Composable
    fun Title(category: String, native: @Composable () -> Unit) {
        val title = CatalogGridContract.titleOf(category) ?: CatalogGridContract.desktopTitleOf(category)?.takeIf { enabled } ?: return native()
        MexericaCategoryText(title)
    }

    /** The list's parts, called from its builder as `plugins.run { catalogHeader() }`. */
    fun LazyListScope.catalogHeader() = mexericaCatalogHeader(this@CatalogGridState)
    fun LazyListScope.catalogMore() = mexericaCatalogMore(this@CatalogGridState)

    internal companion object {
        val Off = CatalogGridState(false, "", {}, emptyList(), null, null, { it.displayName }, {}, {}, {})
    }
}

/** The search over native connectors and catalog services, with the catalog's notices. */
internal fun LazyListScope.mexericaCatalogHeader(grid: CatalogGridState) {
    item(key = "mexerica-catalog-header") {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (grid.enabled) OutlinedTextField(grid.query, grid.onQuery, singleLine = true,
                placeholder = { Text(stringResource(R.string.mexerica_catalog_grid_search)) },
                leadingIcon = { Icon(Icons.Outlined.Search, null) },
                trailingIcon = {
                    if (grid.query.isNotEmpty()) IconButton({ grid.onQuery("") }) { Icon(Icons.Outlined.Close, stringResource(R.string.connectors_clear_search)) }
                },
                modifier = Modifier.fillMaxWidth().padding(top = 8.dp).testTag("mexerica-catalog-grid-search"))
            grid.notices()
        }
    }
}

@Composable
private fun MexericaCategoryText(@StringRes title: Int) {
    Text(stringResource(title), Modifier.padding(start = 12.dp, top = 20.dp, bottom = 8.dp).semantics { heading() },
        fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
}

/** A native connector's logo: the bundled one the native list has no entry for (Slack, Discord), else the native list's. */
@Composable
fun MexericaConnectorLogo(provider: String, loader: ImageLoader, size: Dp = 20.dp) {
    val bundled = when (provider) {
        "slack" -> "logo-slack-light.svg"
        "discord" -> "logo-discord-light.svg"
        else -> return ConnectorLogo(provider, loader, size)
    }
    AsyncImage(model = "file:///android_asset/connector-logos/$bundled", imageLoader = loader,
        contentDescription = ConnectorCatalog.named(provider)?.title ?: provider, modifier = Modifier.size(size))
}

/** A team connection's detail line, with GitHub's account kind in the app's language. */
@Composable
fun mexericaBindingDetail(row: ConnectorBinding): String? = when (row.detail.takeIf { row.provider == "github" }) {
    "Organization" -> stringResource(R.string.mexerica_github_account_organization)
    "User" -> stringResource(R.string.mexerica_github_account_user)
    else -> row.detail
}

/** "More services": the rest of the catalog and its next page. */
internal fun LazyListScope.mexericaCatalogMore(grid: CatalogGridState) {
    if (grid.enabled) {
        val more = grid.cards.filter { it.category == CatalogGridContract.MORE }
        if (more.isNotEmpty()) item(key = "mexerica-catalog-category-more") { MexericaCategoryText(R.string.mexerica_catalog_grid_more) }
        itemsIndexed(more, key = { _, card -> "mexerica-catalog:${card.slug}" }) { index, card -> CatalogServiceCard(grid, card, index, more.size) }
        val pages = grid.pages
        if (pages != null) item(key = "mexerica-catalog-pages") {
            val scope = rememberCoroutineScope()
            when {
                pages.loading -> Box(Modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
                pages.failed -> Column(Modifier.padding(top = 8.dp)) {
                    Text(stringResource(R.string.mexerica_catalog_load_failed), Modifier.padding(horizontal = 12.dp), color = MaterialTheme.colorScheme.error)
                    TextButton({ scope.launch { pages.search(grid.query.trim()) } }) { Text(stringResource(R.string.connectors_retry)) }
                }
                pages.nextCursor != null -> Box(Modifier.fillMaxWidth().padding(8.dp), contentAlignment = Alignment.Center) {
                    OutlinedButton({ scope.launch { pages.more() } }, enabled = !pages.loadingMore, modifier = Modifier.testTag("mexerica-catalog-more")) {
                        Text(stringResource(R.string.mexerica_catalog_show_more))
                    }
                }
            }
        }
    }
}

@Composable
private fun CatalogServiceCard(grid: CatalogGridState, card: CatalogCard, index: Int, size: Int) {
    val shape = RoundedCornerShape(
        topStart = if (index == 0) 20.dp else 0.dp, topEnd = if (index == 0) 20.dp else 0.dp,
        bottomStart = if (index == size - 1) 20.dp else 0.dp, bottomEnd = if (index == size - 1) 20.dp else 0.dp)
    val state = CatalogGridContract.state(card.accounts.map { grid.label(it) to (it.status == "needs_reconnect") })
    card.official?.let { provider ->
        val older: (@Composable () -> Unit)? = if (card.accounts.isEmpty()) null else { { CatalogCardLine(card, state) } }
        return ai.nuphos.android.mexerica.officialmcp.OfficialMcpCardRow(provider, grid.loader, shape, last = index == size - 1, older = older) { grid.open(card) }
    }
    Surface(onClick = { grid.open(card) }, color = MaterialTheme.colorScheme.surface, shape = shape,
        modifier = Modifier.fillMaxWidth().testTag("mexerica-catalog-card-${card.slug}")) {
        Column {
            Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp).heightIn(min = 36.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                CatalogLogo(card, grid.loader)
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(card.name, fontSize = 15.sp, lineHeight = 20.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    CatalogCardLine(card, state)
                }
                Text(stringResource(when (state.action) {
                    CatalogCardState.Action.Connect -> R.string.mexerica_catalog_connect
                    CatalogCardState.Action.Manage -> R.string.mexerica_catalog_grid_manage
                    CatalogCardState.Action.Reconnect -> R.string.mexerica_catalog_reconnect
                }), fontSize = 13.sp, color = MaterialTheme.colorScheme.primary)
            }
            if (index < size - 1) HorizontalDivider(Modifier.padding(start = 48.dp), color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.08f))
        }
    }
}

/** "● Only me · account" or "● 2 connections" once connected, else our short line. */
@Composable
private fun CatalogCardLine(card: CatalogCard, state: CatalogCardState) {
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    if (state.accounts == 0) {
        Text(stringResource(CatalogGridContract.textOf(card.slug, card.category)), fontSize = 12.sp, lineHeight = 16.sp, color = muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
        return
    }
    val summary = when {
        state.accounts == 1 -> "${stringResource(if (state.needing > 0) R.string.mexerica_catalog_reconnect_required else R.string.mexerica_catalog_only_me)} · ${state.label}"
        state.needing > 0 -> stringResource(R.string.mexerica_catalog_grid_attention, state.needing, state.accounts)
        else -> stringResource(R.string.mexerica_catalog_grid_connections, state.accounts)
    }
    val dot = if (state.needing > 0) MaterialTheme.colorScheme.error else if (ai.nuphos.android.ui.theme.LocalDarkTheme.current) ai.nuphos.android.ui.theme.SuccessDark else ai.nuphos.android.ui.theme.SuccessLight
    Text(buildAnnotatedString {
        withStyle(SpanStyle(color = dot)) { append("● ") }
        append(summary)
    }, Modifier.testTag("mexerica-catalog-card-state-${card.slug}"), fontSize = 12.sp, lineHeight = 16.sp,
        color = if (state.needing > 0) MaterialTheme.colorScheme.error else muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
}

@Composable
internal fun CatalogLogo(card: CatalogCard, loader: ImageLoader?, size: Dp = 20.dp) = ServiceLogo(card.name, card.logoUrl, card.nativeKey, loader, size)

/** A native service's own logo, else the catalog's (https only, through the screen's guarded loader), else a coloured initial. */
@Composable
internal fun ServiceLogo(name: String, logoUrl: String?, nativeKey: String?, loader: ImageLoader?, size: Dp = 20.dp) {
    var failed by remember(logoUrl) { mutableStateOf(false) }
    when {
        nativeKey != null && loader != null -> ConnectorLogo(nativeKey, loader)
        logoUrl != null && loader != null && !failed -> {
            val dark = MaterialTheme.colorScheme.background.luminance() < 0.5f
            AsyncImage(model = logoUrl, imageLoader = loader, contentDescription = null, onError = { failed = true },
                modifier = Modifier.size(size).then(
                    if (CatalogScreenContract.logoDisappears(logoUrl, dark)) {
                        Modifier.background(if (dark) Color.White else Color.Black, RoundedCornerShape(3.dp)).padding(1.dp)
                    } else {
                        Modifier
                    }))
        }
        else -> Surface(shape = CircleShape, color = Color.hsl(CatalogGridContract.initialHue(name).toFloat(), 0.55f, 0.45f), modifier = Modifier.size(size)) {
            Box(contentAlignment = Alignment.Center) {
                Text(name.take(1).uppercase(), color = Color.White, fontSize = (size.value * 0.55f).sp, lineHeight = (size.value * 0.6f).sp)
            }
        }
    }
}

/** The top of a service's sheet: its logo, its name, where it connects through, and Done. */
@Composable
internal fun CatalogServiceHeader(card: CatalogCard, loader: ImageLoader?, onDone: () -> Unit) {
    Row(Modifier.fillMaxWidth().heightIn(min = 56.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        CatalogLogo(card, loader, 28.dp)
        Column(Modifier.weight(1f)) {
            Text(card.name, Modifier.semantics { heading() }, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text("${stringResource(R.string.mexerica_catalog_grid_plugins)} · ${stringResource(CatalogGridContract.textOf(card.slug, card.category))}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 2)
        }
        TextButton(onDone) { Text(stringResource(R.string.done)) }
    }
}

/** What a service's sheet may do with each account, and with one more. */
internal class CatalogAccounts(
    val label: (CatalogConnection) -> String,
    val canReconnect: (CatalogConnection) -> Boolean,
    val canRename: (CatalogConnection) -> Boolean,
    val canShare: (CatalogConnection) -> Boolean,
    val canAdd: Boolean,
    /** No sign-in or change is running. */
    val idle: Boolean,
    val shareIdle: Boolean,
    val reconnect: (CatalogConnection) -> Unit,
    val rename: (CatalogConnection) -> Unit,
    val share: (CatalogConnection) -> Unit,
    val remove: (CatalogConnection) -> Unit,
    val add: () -> Unit,
    /** The official connector that replaced this service's card, and the way into it. */
    val native: ai.nuphos.android.mexerica.officialmcp.OfficialMcpProvider? = null,
    val openNative: () -> Unit = {},
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun CatalogServiceSheet(card: CatalogCard, loader: ImageLoader?, notices: @Composable () -> Unit, onDismiss: () -> Unit, accounts: CatalogAccounts) {
    ModalBottomSheet(onDismissRequest = onDismiss, containerColor = MaterialTheme.colorScheme.background,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        CatalogServiceDetail(card, loader, notices, onDismiss, accounts)
    }
}

/** One service's accounts: each renamed, shared with the team or removed, and another one added. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun CatalogServiceDetail(card: CatalogCard, loader: ImageLoader?, notices: @Composable () -> Unit, onDone: () -> Unit, accounts: CatalogAccounts) {
    LazyColumn(Modifier.fillMaxWidth().testTag("mexerica-catalog-detail"), contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)) {
        item { CatalogServiceHeader(card, loader, onDone) }
        item { notices() }
        items(card.accounts, key = { it.id }) { connection ->
            val attention = connection.status == "needs_reconnect"
            Surface(color = MaterialTheme.colorScheme.surface, shape = MaterialTheme.shapes.large,
                modifier = Modifier.fillMaxWidth().testTag("mexerica-catalog-row-${connection.id}")) {
                Column(Modifier.padding(horizontal = 16.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    val label = accounts.label(connection)
                    Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    val state = stringResource(when {
                        attention -> R.string.mexerica_catalog_reconnect_required
                        connection.project == "bound" -> R.string.mexerica_catalog_project_confirmed
                        else -> R.string.mexerica_catalog_only_me
                    })
                    Text(listOfNotNull(connection.serviceName, CatalogScreenContract.account(connection, label), state).joinToString(" · "),
                        style = MaterialTheme.typography.bodySmall,
                        color = if (attention) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1, overflow = TextOverflow.Ellipsis)
                    if (connection.shareable == false) Text(stringResource(R.string.mexerica_catalog_stays_private), style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.testTag("mexerica-catalog-private-${connection.id}"))
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        if (accounts.canReconnect(connection)) TextButton({ accounts.reconnect(connection) }, enabled = accounts.idle,
                            modifier = Modifier.testTag("mexerica-catalog-reconnect-${connection.id}")) { Text(stringResource(R.string.mexerica_catalog_reconnect)) }
                        if (accounts.canRename(connection)) TextButton({ accounts.rename(connection) }, enabled = accounts.idle,
                            modifier = Modifier.testTag("mexerica-catalog-rename-${connection.id}")) { Text(stringResource(R.string.mexerica_catalog_rename)) }
                        if (accounts.canShare(connection)) TextButton({ accounts.share(connection) }, enabled = accounts.idle && accounts.shareIdle,
                            modifier = Modifier.testTag("mexerica-team-share-${connection.id}")) { Text(stringResource(R.string.mexerica_team_share)) }
                        TextButton({ accounts.remove(connection) }, enabled = accounts.idle,
                            modifier = Modifier.testTag("mexerica-catalog-remove-${connection.id}")) { Text(stringResource(R.string.mexerica_catalog_remove)) }
                    }
                }
            }
        }
        item {
            Text(stringResource(R.string.mexerica_catalog_each_starts_empty), Modifier.padding(horizontal = 12.dp), style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        accounts.native?.let { provider ->
            item {
                OutlinedButton(accounts.openNative, enabled = accounts.idle, modifier = Modifier.testTag("mexerica-catalog-native")) {
                    Text(stringResource(when (ai.nuphos.android.mexerica.officialmcp.OfficialMcpContract.action(provider)) {
                        ai.nuphos.android.mexerica.officialmcp.OfficialMcpAction.Connect -> R.string.mexerica_catalog_connect
                        ai.nuphos.android.mexerica.officialmcp.OfficialMcpAction.Reconnect -> R.string.mexerica_official_mcp_reconnect
                        else -> R.string.mexerica_catalog_grid_manage
                    }))
                    Spacer(Modifier.size(8.dp))
                    ai.nuphos.android.mexerica.officialmcp.OfficialMcpNativeTag()
                }
            }
        }
        if (accounts.canAdd) item {
            OutlinedButton(accounts.add, enabled = accounts.idle, modifier = Modifier.testTag("mexerica-catalog-add-account")) {
                Icon(Icons.Default.Add, null, Modifier.size(18.dp))
                Spacer(Modifier.size(8.dp))
                Text(stringResource(if (card.accounts.isEmpty()) R.string.mexerica_catalog_connect else R.string.mexerica_catalog_grid_add_another))
            }
        }
        item { Spacer(Modifier.size(24.dp)) }
    }
}
