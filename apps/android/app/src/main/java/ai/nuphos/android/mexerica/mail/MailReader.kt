package ai.nuphos.android.mexerica.mail

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.files.safeName
import ai.nuphos.android.ui.profile.PushedPage
import android.content.ContentResolver
import android.net.Uri
import android.provider.DocumentsContract
import android.text.format.Formatter
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Reply
import androidx.compose.material.icons.outlined.Archive
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Download
import androidx.compose.material.icons.outlined.MarkEmailRead
import androidx.compose.material.icons.outlined.MarkEmailUnread
import androidx.compose.material.icons.outlined.Star
import androidx.compose.material.icons.outlined.StarBorder
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.IOException

@Composable
internal fun MailReader(
    api: MailApi,
    key: MailKey,
    account: MailAccount?,
    answers: MailAnswers,
    onAnswer: (MailMessage, MailAnswer) -> Unit,
    onAct: (MailAction, () -> Unit) -> Unit,
    onBack: () -> Unit,
) {
    var images by remember(key) { mutableStateOf(false) }
    var attempt by remember(key) { mutableIntStateOf(0) }
    var message by remember(key) { mutableStateOf<MailMessage?>(null) }
    // The images that came with [message], so the page never allows more than what was asked and answered.
    var shown by remember(key) { mutableStateOf(false) }
    var failure by remember(key) { mutableStateOf<MailFailure?>(null) }
    LaunchedEffect(key, images, attempt) {
        failure = null
        try {
            val read = api.message(key.accountId, key.id, images)
            message = read
            shown = images
        } catch (e: MailFailure) { failure = e }
    }
    val open = message
    PushedPage(stringResource(R.string.mexerica_mail_message), onBack, titleTag = "mail-reader-title", actions = if (open == null) null else ({
        var choosing by remember { mutableStateOf(false) }
        val offered = answers.offered(open)
        Box {
            IconButton(onClick = { if (offered.size > 1) choosing = true else onAnswer(open, MailAnswer.Reply) }, Modifier.testTag("mail-reply")) {
                Icon(Icons.AutoMirrored.Outlined.Reply, stringResource(R.string.mexerica_mail_reply))
            }
            DropdownMenu(expanded = choosing, onDismissRequest = { choosing = false }) {
                offered.forEach { answer ->
                    DropdownMenuItem(text = { Text(stringResource(answer.label)) }, leadingIcon = { Icon(answer.icon, null) },
                        onClick = { choosing = false; onAnswer(open, answer) }, modifier = Modifier.testTag("mail-answer-${answer.name}"))
                }
            }
        }
    })) {
        if (open == null) {
            failure?.let { MailRetry(stringResource(mailErrorText(it.code))) { attempt++ } } ?: MailLoading()
            return@PushedPage
        }
        Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp), horizontalArrangement = Arrangement.End) {
            BarButton(if (open.starred) Icons.Outlined.Star else Icons.Outlined.StarBorder,
                if (open.starred) R.string.mexerica_mail_remove_star else R.string.mexerica_mail_add_star) {
                onAct(if (open.starred) MailAction.Unstar else MailAction.Star) { message = open.copy(starred = !open.starred) }
            }
            BarButton(if (open.read) Icons.Outlined.MarkEmailUnread else Icons.Outlined.MarkEmailRead,
                if (open.read) R.string.mexerica_mail_mark_unread else R.string.mexerica_mail_mark_read) {
                onAct(if (open.read) MailAction.Unread else MailAction.Read) { message = open.copy(read = !open.read) }
            }
            BarButton(Icons.Outlined.Archive, R.string.mexerica_mail_archive) { onAct(MailAction.Archive) {} }
            BarButton(Icons.Outlined.Delete, R.string.mexerica_mail_trash) { onAct(MailAction.Trash) {} }
        }
        BoxWithConstraints(Modifier.weight(1f).fillMaxWidth()) {
            val half = maxHeight / 2
            if (open.html == null) Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).navigationBarsPadding()) {
                Header(api, open, account, images, shown, failure) { images = true; attempt++ }
                PlainText(open.text)
            }
            // The message scrolls and zooms on its own, so a long header never takes more than half the page.
            else Column(Modifier.fillMaxSize()) {
                Column(Modifier.heightIn(max = half).verticalScroll(rememberScrollState())) {
                    Header(api, open, account, images, shown, failure) { images = true; attempt++ }
                }
                MailMessageFrame(open.html, shown, Modifier.weight(1f).fillMaxWidth()) {
                    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) { PlainText(open.text) }
                }
            }
        }
    }
}

@Composable
private fun PlainText(text: String) = SelectionContainer {
    Text(text, Modifier.fillMaxWidth().padding(16.dp).testTag("mail-text"), style = MaterialTheme.typography.bodyLarge)
}

@Composable
private fun Header(
    api: MailApi, message: MailMessage, account: MailAccount?, asked: Boolean, shown: Boolean, failure: MailFailure?, onImages: () -> Unit,
) = Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
    val quiet = MaterialTheme.colorScheme.onSurfaceVariant
    val small = MaterialTheme.typography.bodySmall
    Text(subjectText(message.subject), Modifier.semantics { heading() }.testTag("mail-subject"), style = MaterialTheme.typography.titleLarge)
    val from = message.from.firstOrNull()
    Text(from?.shown ?: stringResource(R.string.mexerica_mail_unknown_sender), style = MaterialTheme.typography.titleSmall)
    // The address is always written: a name alone can say anything.
    if (from != null && from.shown != from.address) Text(from.address, style = small, color = quiet)
    if (message.to.isNotEmpty()) Text(stringResource(R.string.mexerica_mail_to_people, message.to.joinToString(", ") { it.full }), style = small, color = quiet,
        maxLines = 2, overflow = TextOverflow.Ellipsis)
    if (message.cc.isNotEmpty()) Text(stringResource(R.string.mexerica_mail_cc_people, message.cc.joinToString(", ") { it.full }), style = small, color = quiet,
        maxLines = 2, overflow = TextOverflow.Ellipsis)
    Text(mailLongDate(message.date), style = small, color = quiet)
    if (account != null) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        AccountDot(account.color)
        Text(account.address, style = small, color = quiet)
    }
    if (message.attachments.isNotEmpty()) Attachments(api, message)
    if (message.blockedImages > 0 && !shown) MailNote(
        if (asked && failure != null) stringResource(mailErrorText(failure.code)) else stringResource(R.string.mexerica_mail_images_hidden),
        action = stringResource(if (asked && failure == null) R.string.mexerica_mail_loading else R.string.mexerica_mail_show_images),
        tag = "mail-show-images", onAction = onImages)
    if (message.truncated) MailNote(stringResource(R.string.mexerica_mail_truncated), attention = true)
}

@Composable
private fun Attachments(api: MailApi, message: MailMessage) {
    val context = LocalContext.current
    val resources = LocalResources.current
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf<String?>(null) }
    var pending by remember { mutableStateOf<MailAttachment?>(null) }
    val save = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/octet-stream")) { uri ->
        val attachment = pending
        pending = null
        if (uri == null) return@rememberLauncherForActivityResult
        if (attachment == null) {
            runCatching { DocumentsContract.deleteDocument(context.contentResolver, uri) }
            return@rememberLauncherForActivityResult
        }
        busy = attachment.id
        scope.launch {
            val text = try {
                saveAttachment(context.contentResolver, uri) { api.download(message.accountId, message.id, attachment.id) }
                resources.getString(R.string.mexerica_mail_file_saved)
            } catch (e: MailFailure) {
                resources.getString(R.string.mexerica_mail_download_failed) + ". " + resources.getString(mailErrorText(e.code))
            } finally { busy = null }
            Toast.makeText(context, text, Toast.LENGTH_LONG).show()
        }
    }
    message.attachments.forEach { attachment ->
        Row(Modifier.fillMaxWidth().heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Column(Modifier.weight(1f)) {
                Text(attachment.name, style = MaterialTheme.typography.bodyMedium, maxLines = 1, overflow = TextOverflow.MiddleEllipsis)
                Text(if (busy == attachment.id) stringResource(R.string.mexerica_mail_downloading) else Formatter.formatShortFileSize(context, attachment.bytes),
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            IconButton(enabled = busy == null, modifier = Modifier.testTag("mail-download"), onClick = {
                pending = attachment
                save.launch(safeName(attachment.name))
            }) { Icon(Icons.Outlined.Download, stringResource(R.string.mexerica_mail_download_name, attachment.name)) }
        }
    }
}

/** The bytes go from the server to the place the person picked, with no copy of ours; a failure leaves no empty file. */
internal suspend fun saveAttachment(resolver: ContentResolver, uri: Uri, download: suspend () -> ByteArray) {
    try {
        val bytes = download()
        withContext(Dispatchers.IO) {
            try {
                (resolver.openOutputStream(uri, "wt") ?: throw IOException("no destination")).use { it.write(bytes) }
            } catch (_: Exception) { throw MailFailure(null) }
        }
    } catch (e: Throwable) {
        withContext(NonCancellable + Dispatchers.IO) { runCatching { DocumentsContract.deleteDocument(resolver, uri) } }
        throw e
    }
}
