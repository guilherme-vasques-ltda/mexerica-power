package ai.nuphos.android.mexerica.pages

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.clock.ClockPreference
import ai.nuphos.android.mexerica.files.BotStorageApi
import ai.nuphos.android.mexerica.files.ItemAction
import ai.nuphos.android.mexerica.files.ItemMenu
import ai.nuphos.android.mexerica.files.StorageCapabilities
import ai.nuphos.android.mexerica.files.refusalText
import ai.nuphos.android.mexerica.moderation.ModerationDialogs
import ai.nuphos.android.mexerica.moderation.ReportTarget
import ai.nuphos.android.mexerica.moderation.rememberModeration
import ai.nuphos.android.mexerica.settings.SearchLine
import ai.nuphos.android.model.HistoryTime
import ai.nuphos.android.ui.profile.PushedPage
import ai.nuphos.android.ui.theme.IosColor
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.res.Resources
import android.text.format.DateFormat
import android.widget.Toast
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

private const val MAX_TITLE = 120

private enum class PageAsk { SHARE, RENAME, DELETE }

/** What this server offers for pages; nothing until it says so, and on any failure. */
@Composable
fun rememberPagesOffered(token: String?): StorageCapabilities =
    produceState(StorageCapabilities.NONE, token) { value = token?.let { BotStorageApi.capabilities(it) } ?: StorageCapabilities.NONE }.value

/** One change at a time, and a short notice when it fails. */
internal class PageTask(private val scope: CoroutineScope, private val context: Context, private val resources: Resources) {
    var busy by mutableStateOf(false)
        private set

    fun run(failed: Int?, action: suspend () -> Unit) {
        if (busy) return
        busy = true
        scope.launch {
            try {
                action()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                val reason = pagesRefusal((e as? BotStorageApi.Failed)?.code)?.let { resources.getString(it) }
                    ?: refusalText(e) ?: resources.getString(R.string.mexerica_pages_try_again)
                say(listOfNotNull(failed?.let { resources.getString(it) }, reason).joinToString("\n"))
            } finally {
                busy = false
            }
        }
    }

    fun say(text: String) = Toast.makeText(context, text, Toast.LENGTH_LONG).show()
}

@Composable
internal fun rememberPageTask(): PageTask {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val resources = LocalResources.current
    return remember(scope, context, resources) { PageTask(scope, context, resources) }
}

/** Settings → My pages: what the person has online, who opens it and the month's usage. */
@Composable
internal fun MyPages(api: PagesApi, publishes: Boolean, onDismiss: () -> Unit) {
    val moderation = rememberModeration(api.moderation)
    ModerationDialogs(moderation)
    val task = rememberPageTask()
    val busy = task.busy
    val uri = LocalUriHandler.current
    val scope = rememberCoroutineScope()
    var list by remember { mutableStateOf<Publications?>(null) }
    var loadFailed by remember { mutableStateOf(false) }
    var query by remember { mutableStateOf("") }
    var asked by remember { mutableStateOf<Pair<PageAsk, String>?>(null) }

    suspend fun load() {
        loadFailed = false
        try {
            list = api.list()
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            loadFailed = true
        }
    }

    fun change(failed: Int?, action: suspend () -> Unit) = task.run(failed) {
        try {
            action()
        } finally {
            load()
        }
    }

    fun open(page: OnlinePage) = task.run(R.string.mexerica_pages_open_failed) { uri.openUri(api.link(page)) }

    LaunchedEffect(api) { load() }
    PushedPage(stringResource(R.string.mexerica_pages_title), onDismiss, titleTag = "mexerica-pages-title") {
        val shown = matchingPages(list?.pages.orEmpty(), query)
        LazyColumn(Modifier.fillMaxWidth().testTag("mexerica-pages"), contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)) {
            item {
                Text(stringResource(R.string.mexerica_pages_description), style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant)
                if (moderation.features.pages) TextButton(
                    onClick = { moderation.report(ReportTarget.Page()) },
                    modifier = Modifier.testTag("moderation-report-page-link"),
                ) { Text(stringResource(R.string.moderation_report_page)) }
            }
            if (loadFailed) item {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(stringResource(R.string.mexerica_pages_load_failed), color = MaterialTheme.colorScheme.error,
                        modifier = Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite })
                    TextButton(onClick = { scope.launch { load() } }, modifier = Modifier.testTag("mexerica-pages-retry")) {
                        Text(stringResource(R.string.mexerica_files_retry))
                    }
                }
            }
            val loaded = list
            if (loaded == null) {
                if (!loadFailed) item { Loading() }
                return@LazyColumn
            }
            item { MonthUsage(loaded) }
            if (loaded.pages.isEmpty()) item {
                Text(stringResource(if (publishes) R.string.mexerica_pages_empty_card else R.string.mexerica_pages_empty), Modifier.padding(vertical = 24.dp).testTag("mexerica-pages-empty"),
                    color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            else item { SearchLine(query, { query = it }, stringResource(R.string.mexerica_pages_search), Modifier.testTag("mexerica-pages-search")) }
            if (loaded.pages.isNotEmpty() && shown.isEmpty()) item {
                Text(stringResource(R.string.mexerica_pages_no_match), Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                    color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            items(shown, key = { it.id }) { page ->
                PageRow(page, publishes, enabled = !busy, onOpen = { open(page) },
                    onReport = if (moderation.features.pages && !page.offline && page.visibility == PageVisibility.LINK) {
                        { moderation.report(ReportTarget.Page(page.url)) }
                    } else null,
                    onRenew = { change(null) { api.renew(page) } }) { asked = it to page.id }
            }
        }
    }

    val (ask, id) = asked ?: return
    val page = list?.pages?.firstOrNull { it.id == id } ?: return
    val close = { asked = null }
    when (ask) {
        PageAsk.SHARE -> SharePage(page, busy, close, onOpen = { open(page) }) { visibility ->
            change(R.string.mexerica_pages_access_failed) { api.share(page, visibility) }
        }
        PageAsk.RENAME -> RenamePage(page, busy, close) { title ->
            change(R.string.mexerica_pages_rename_failed) { api.rename(page, title); close() }
        }
        PageAsk.DELETE -> {
            val purge = list?.erasesDrive == true
            DeletePage(page, busy, purge, close) { change(null) { api.delete(page, purge); close() } }
        }
    }
}

@Composable
private fun Loading() {
    val label = stringResource(R.string.mexerica_mail_loading)
    Row(Modifier.semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Polite }.testTag("mexerica-pages-loading"),
        horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
        CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
        Text(label, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
private fun MonthUsage(list: Publications) = Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
    Text(stringResource(R.string.mexerica_pages_usage, list.used.toString(), list.limit.toString()), style = MaterialTheme.typography.bodyLarge)
    LinearProgressIndicator(
        progress = { if (list.limit > 0) (list.used.toFloat() / list.limit).coerceIn(0f, 1f) else 1f },
        modifier = Modifier.fillMaxWidth().heightIn(min = 6.dp).clearAndSetSemantics {},
        color = if (list.used >= list.limit) IosColor.warning else MaterialTheme.colorScheme.primary,
    )
    val small = MaterialTheme.typography.bodySmall
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    list.renewsAt?.let {
        Text(stringResource(R.string.mexerica_pages_renews, renewalDay(it, LocalConfiguration.current.locales[0])), style = small, color = muted)
    }
    Text(stringResource(R.string.mexerica_pages_usage_help), style = small, color = muted)
}

/** The server counts the month in São Paulo, so the day is that one wherever the person is. */
private fun renewalDay(at: Instant, locale: Locale): String =
    DateTimeFormatter.ofPattern(DateFormat.getBestDateTimePattern(locale, "dMMMM"), locale).format(at.atZone(ZoneId.of("America/Sao_Paulo")))

@Composable
private fun PageRow(page: OnlinePage, publishes: Boolean, enabled: Boolean, onOpen: () -> Unit, onReport: (() -> Unit)?,
                    onRenew: () -> Unit, onAsk: (PageAsk) -> Unit) = Column {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Column(
            Modifier.weight(1f).heightIn(min = 48.dp).testTag("mexerica-page-${page.id}")
                .clickable(enabled = enabled && !page.offline, onClickLabel = stringResource(R.string.mexerica_drive_open), role = Role.Button, onClick = onOpen)
                .padding(vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(3.dp),
        ) {
            val small = MaterialTheme.typography.bodySmall
            val muted = MaterialTheme.colorScheme.onSurfaceVariant
            Text(page.title, style = MaterialTheme.typography.bodyLarge, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text(page.url.removePrefix("https://").removeSuffix("/"), style = small.copy(textDirection = TextDirection.Ltr), color = muted)
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                Icon(painterResource(page.visibility.icon), null, Modifier.size(14.dp), tint = muted)
                Text(listOfNotNull(stringResource(page.visibility.label), page.updatedAt?.let { HistoryTime.stamp(it, zone = ClockPreference.zone()) })
                    .joinToString(" · "), style = small, color = muted)
            }
            PublicationReviewNotice(page.review)
            val deadline = page.expiresAt
            if (page.deleting) Text(stringResource(R.string.mexerica_pages_deletion_incomplete), style = small, color = MaterialTheme.colorScheme.error)
            else if (page.expired) Text(stringResource(R.string.mexerica_pages_expired), style = small, color = MaterialTheme.colorScheme.error)
            else if (deadline != null) {
                val day = HistoryTime.stamp(Instant.ofEpochSecond(deadline), zone = ClockPreference.zone())
                val soon = deadline - Instant.now().epochSecond <= 7 * 86400
                Text(stringResource(R.string.mexerica_pages_expires, day), style = small,
                    color = if (soon) MaterialTheme.colorScheme.error else muted)
            }
            if (page.outdated) Text(stringResource(if (publishes) R.string.mexerica_pages_outdated_card else R.string.mexerica_pages_outdated),
                style = small, color = muted)
        }
        ItemMenu(page.title, buildList {
            if (!page.offline) {
                add(ItemAction(R.string.mexerica_drive_open, onClick = onOpen))
                add(ItemAction(R.string.chat_share) { onAsk(PageAsk.SHARE) })
            }
            if (page.expiresAt != null && !page.deleting) add(ItemAction(R.string.mexerica_pages_renew, onClick = onRenew))
            if (!page.deleting) add(ItemAction(R.string.mexerica_home_rename) { onAsk(PageAsk.RENAME) })
            if (onReport != null) add(ItemAction(R.string.moderation_report_page, onClick = onReport))
            add(ItemAction(R.string.mexerica_pages_delete, danger = true) { onAsk(PageAsk.DELETE) })
        }, enabled)
    }
    HorizontalDivider(Modifier.padding(top = 8.dp), color = MaterialTheme.colorScheme.outlineVariant)
}

private val PageVisibility.icon get() = if (this == PageVisibility.LINK) R.drawable.dock_lucide_link else R.drawable.settings_lucide_lock
internal val PageVisibility.label get() = if (this == PageVisibility.LINK) R.string.mexerica_pages_link else R.string.mexerica_pages_private
private val PageVisibility.help get() = if (this == PageVisibility.LINK) R.string.mexerica_pages_link_help else R.string.mexerica_pages_private_help

/** Who opens the page, its address, and the ways to pass it on. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun SharePage(page: OnlinePage, busy: Boolean, onDismiss: () -> Unit, onOpen: () -> Unit, onVisibility: (PageVisibility) -> Unit) {
    val context = LocalContext.current
    val copied = stringResource(R.string.mexerica_drive_link_copied)
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(start = 20.dp, end = 20.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(page.title, style = MaterialTheme.typography.titleMedium)
            SelectionContainer { Text(page.url, style = MaterialTheme.typography.bodySmall.copy(textDirection = TextDirection.Ltr), color = muted) }
            PublicationReviewNotice(page.review)
            Text(stringResource(R.string.mexerica_pages_access), style = MaterialTheme.typography.titleSmall)
            Column(Modifier.selectableGroup()) {
                PageVisibility.entries.forEach { option ->
                    Row(
                        Modifier.fillMaxWidth().heightIn(min = 56.dp).testTag("mexerica-pages-access-${option.id}")
                            .selectable(selected = page.visibility == option, enabled = !busy, role = Role.RadioButton) {
                                if (page.visibility != option) onVisibility(option)
                            },
                        horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(painterResource(option.icon), null, Modifier.size(18.dp), tint = muted)
                        Column(Modifier.weight(1f)) {
                            Text(stringResource(option.label), style = MaterialTheme.typography.bodyLarge)
                            Text(stringResource(if (option == PageVisibility.LINK && page.reviewsPublicChanges)
                                R.string.publication_review_public_changes else option.help),
                                style = MaterialTheme.typography.bodySmall, color = muted)
                        }
                        RadioButton(selected = page.visibility == option, onClick = null, enabled = !busy)
                    }
                }
            }
            val wide = Modifier.fillMaxWidth().heightIn(min = 48.dp)
            if (page.visibility == PageVisibility.PRIVATE && page.review?.status == "pending") {
                TextButton(onClick = { onVisibility(PageVisibility.PRIVATE) }, enabled = !busy, modifier = wide) {
                    Text(stringResource(R.string.publication_review_cancel))
                }
            }
            if (!page.reviewsPublicChanges || page.visibility == PageVisibility.LINK) {
                Button(onClick = { shareLink(context, page) }, modifier = wide.testTag("mexerica-pages-share-link")) {
                    Text(stringResource(R.string.chat_share_link))
                }
                OutlinedButton(onClick = {
                    context.getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText(page.title, page.url))
                    Toast.makeText(context, copied, Toast.LENGTH_SHORT).show()
                }, modifier = wide.testTag("mexerica-pages-copy-link")) { Text(stringResource(R.string.chat_share_copy_link)) }
            }
            TextButton(onClick = onOpen, enabled = !busy, modifier = wide) { Text(stringResource(R.string.mexerica_drive_open)) }
        }
    }
}

private fun shareLink(context: Context, page: OnlinePage) = context.startActivity(Intent.createChooser(
    Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, page.url), page.title))

@Composable
private fun RenamePage(page: OnlinePage, busy: Boolean, onDismiss: () -> Unit, onTitle: (String) -> Unit) {
    var typed by remember(page.id) { mutableStateOf(page.title) }
    val title = typed.trim()
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.mexerica_home_rename)) },
        text = {
            OutlinedTextField(typed, { typed = it.take(MAX_TITLE) }, Modifier.fillMaxWidth().testTag("mexerica-pages-name"),
                label = { Text(stringResource(R.string.mexerica_drive_name)) }, singleLine = true)
        },
        confirmButton = {
            Button(onClick = { if (title == page.title) onDismiss() else onTitle(title) }, enabled = !busy && title.isNotEmpty(),
                modifier = Modifier.testTag("mexerica-pages-confirm")) { Text(stringResource(R.string.mexerica_home_save)) }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.cancel)) } },
    )
}

@Composable
private fun DeletePage(page: OnlinePage, busy: Boolean, purge: Boolean, onDismiss: () -> Unit, onDelete: () -> Unit) = AlertDialog(
    onDismissRequest = onDismiss,
    title = { Text(stringResource(if (purge) R.string.mexerica_pages_delete else R.string.mexerica_pages_delete_title)) },
    text = {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(page.title, style = MaterialTheme.typography.titleSmall)
            Text(stringResource(if (purge) R.string.mexerica_pages_delete_all else R.string.mexerica_pages_delete_body))
            if (!purge && page.inDrive) Text(stringResource(R.string.mexerica_pages_delete_keeps_file))
        }
    },
    confirmButton = {
        Button(onClick = onDelete, enabled = !busy, modifier = Modifier.testTag("mexerica-pages-confirm"),
            colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error)) {
            Text(stringResource(R.string.mexerica_pages_delete))
        }
    },
    dismissButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.cancel)) } },
)
