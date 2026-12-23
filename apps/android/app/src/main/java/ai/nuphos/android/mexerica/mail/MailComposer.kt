package ai.nuphos.android.mexerica.mail

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.files.pickedFile
import ai.nuphos.android.ui.profile.PushedPage
import android.content.Context
import android.net.Uri
import android.text.format.Formatter
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Send
import androidx.compose.material.icons.outlined.AttachFile
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private const val AUTOSAVE_MS = 1200L

/** Writing one draft. It is saved on the server a moment after the last key, when the app leaves the screen and on closing. */
@Composable
internal fun MailComposer(store: MailStore, session: MailDraftSession, accounts: List<MailAccount>, onClose: () -> Unit) {
    val context = LocalContext.current
    val resources = LocalResources.current
    val snapshot = session.snapshot
    val fields = snapshot.fields
    val draft = snapshot.draft
    var copies by remember { mutableStateOf(fields.cc.isNotBlank() || fields.bcc.isNotBlank()) }
    var problem by remember { mutableStateOf<String?>(null) }
    var confirming by remember { mutableStateOf<MailDraft?>(null) }
    var discarding by remember { mutableStateOf(false) }
    val sending = snapshot.busy == MailBusy.Sending
    val locked = sending || draft?.editable == false

    fun text(id: Int, vararg args: Any) = resources.getString(id, *args)
    fun toast(message: String) = Toast.makeText(context, message, Toast.LENGTH_LONG).show()
    // Requests about the draft outlive the page: closing it never cuts a send or a save in half.
    fun attempt(title: Int, job: suspend () -> Unit) {
        problem = null
        store.scope.launch {
            try { job() } catch (e: MailFailure) {
                val why = text(title) + ". " + text(mailErrorText(e.code))
                if (session.snapshot.done) { toast(why); onClose() } else problem = why
            }
        }
    }
    fun review() = attempt(R.string.mexerica_mail_send_failed) {
        when (val review = session.review()) {
            is MailReview.Ready -> confirming = review.draft
            MailReview.Invalid -> problem = text(R.string.mexerica_mail_invalid_address)
            MailReview.Empty -> problem = text(R.string.mexerica_mail_add_recipient)
            MailReview.TooMany -> problem = text(R.string.mexerica_mail_use_up_to, MailLimits.RECIPIENTS.toString())
            MailReview.Ignored -> if (session.snapshot.done) onClose()
        }
    }
    fun send(confirmed: MailDraft) = attempt(R.string.mexerica_mail_send_failed) {
        when (val outcome = session.send(confirmed)) {
            is MailOutcome.Sent -> {
                toast(buildList {
                    add(text(R.string.mexerica_mail_sent))
                    if (outcome.rejected.isNotEmpty()) add(text(R.string.mexerica_mail_some_refused) + ": " + outcome.rejected.joinToString(", "))
                    if (!outcome.savedToSent) add(text(R.string.mexerica_mail_no_sent_copy))
                }.joinToString("\n"))
                onClose()
            }
            MailOutcome.Unknown -> if (session.snapshot.done) { toast(text(R.string.mexerica_mail_may_have_sent)); onClose() }
            MailOutcome.Uncertain, MailOutcome.Ignored -> Unit
        }
    }

    LaunchedEffect(session) { if (session.isForward) attempt(R.string.mexerica_mail_copy_files_failed) { session.prepare() } }
    LaunchedEffect(session, fields) {
        delay(AUTOSAVE_MS)
        if (session.snapshot.dirty) attempt(R.string.mexerica_mail_save_draft_failed) { session.save() }
    }
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { store.leave(session) {} }
    DisposableEffect(session) {
        onDispose { store.leave(session) { toast(text(R.string.mexerica_mail_save_draft_failed)) } }
    }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.GetMultipleContents()) { uris ->
        if (uris.isNotEmpty()) attempt(R.string.mexerica_mail_attach_failed) {
            val picked = withContext(Dispatchers.IO) { uris.map { it to (runCatching { pickedFile(context.contentResolver, it) }.getOrNull() ?: throw MailFailure(null)) } }
            when (MailRules.fileProblem(session.snapshot.draft?.attachments.orEmpty(), picked.map { it.second.size })) {
                MailRules.FileProblem.TooMany -> problem = text(R.string.mexerica_mail_too_many_files, MailLimits.ATTACHMENTS.toString())
                MailRules.FileProblem.TooLarge -> problem = text(R.string.mexerica_mail_file_limit, Formatter.formatShortFileSize(context, MailLimits.ATTACHMENT_BYTES))
                MailRules.FileProblem.TooLargeTogether -> problem = text(R.string.mexerica_mail_files_limit, Formatter.formatShortFileSize(context, MailLimits.ATTACHMENTS_BYTES))
                null -> picked.forEach { (uri, file) -> session.attach(MailFile(file.name, file.type, readFile(context, uri))) }
            }
        }
    }

    PushedPage(
        title = stringResource(when {
            session.isReply -> R.string.mexerica_mail_reply
            session.isForward -> R.string.mexerica_mail_forward
            else -> R.string.mexerica_mail_new
        }),
        onBack = onClose,
        titleTag = "mail-composer-title",
        actions = {
            Row {
                IconButton(onClick = { picker.launch("*/*") }, enabled = !locked && snapshot.busy != MailBusy.Attaching, modifier = Modifier.testTag("mail-attach")) {
                    Icon(Icons.Outlined.AttachFile, stringResource(R.string.mexerica_mail_attach))
                }
                IconButton(onClick = ::review, enabled = !locked && snapshot.busy != MailBusy.Attaching && !snapshot.unconfirmed && snapshot.files == null && fields.hasRecipient,
                    modifier = Modifier.testTag("mail-send")) {
                    Icon(Icons.AutoMirrored.Outlined.Send, stringResource(R.string.mexerica_mail_send))
                }
            }
        },
    ) {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).imePadding().navigationBarsPadding().padding(horizontal = 16.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            when {
                draft?.state == "uncertain" -> MailNote(stringResource(R.string.mexerica_mail_uncertain), true, stringResource(R.string.try_again), "mail-reopen") {
                    attempt(R.string.mexerica_mail_reopen_failed) { session.reopen() }
                }
                draft?.state == "sending" && !sending -> MailNote(stringResource(R.string.mexerica_mail_being_sent), true, stringResource(R.string.mexerica_mail_refresh), "mail-refresh") {
                    attempt(R.string.mexerica_mail_refresh_draft_failed) {
                        session.refresh()
                        if (session.snapshot.done) { toast(text(R.string.mexerica_mail_may_have_sent)); onClose() }
                    }
                }
                snapshot.unconfirmed -> MailNote(stringResource(R.string.mexerica_mail_unconfirmed), true, stringResource(R.string.mexerica_mail_checked_sent), "mail-checked") { session.acknowledge() }
                snapshot.files == MailFiles.Failed && snapshot.busy == null -> MailNote(stringResource(R.string.mexerica_mail_files_not_copied), true, stringResource(R.string.try_again), "mail-copy-files") {
                    attempt(R.string.mexerica_mail_copy_files_failed) { session.prepare() }
                }
            }
            session.note?.let { MailNote(it, attention = true) }
            if (snapshot.leftOut.isNotEmpty()) MailNote(stringResource(R.string.mexerica_mail_left_out, snapshot.leftOut.joinToString(", ")), attention = true)
            problem?.let { MailNote(it, attention = true) }
            From(accounts, fields.accountId, !locked && snapshot.files == null && !(session.isReply && accounts.any { it.id == fields.accountId })) { id -> session.edit { it.copy(accountId = id) } }
            Line(R.string.mexerica_mail_to, fields.to, locked, "mail-to", KeyboardType.Email) { value -> session.edit { it.copy(to = value) } }
            if (copies) {
                Line(R.string.mexerica_mail_cc, fields.cc, locked, "mail-cc", KeyboardType.Email) { value -> session.edit { it.copy(cc = value) } }
                Line(R.string.mexerica_mail_bcc, fields.bcc, locked, "mail-bcc", KeyboardType.Email) { value -> session.edit { it.copy(bcc = value) } }
            } else TextButton(onClick = { copies = true }, Modifier.heightIn(min = 48.dp).testTag("mail-copies")) { Text(stringResource(R.string.mexerica_mail_add_copies)) }
            Line(R.string.mexerica_mail_subject, fields.subject, locked, "mail-subject-field", KeyboardType.Text) { value ->
                session.edit { it.copy(subject = value.take(MailLimits.SUBJECT_CHARS)) }
            }
            OutlinedTextField(
                value = fields.text,
                onValueChange = { value -> session.edit { it.copy(text = value.take(MailLimits.BODY_CHARS)) } },
                label = { Text(stringResource(R.string.mexerica_mail_message)) },
                readOnly = locked,
                minLines = 8,
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                modifier = Modifier.fillMaxWidth().testTag("mail-body"),
            )
            draft?.attachments.orEmpty().forEach { file ->
                Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("mail-attached"), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Icon(Icons.Outlined.AttachFile, null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                    Column(Modifier.weight(1f)) {
                        Text(file.name, style = MaterialTheme.typography.bodyMedium, maxLines = 1, overflow = TextOverflow.MiddleEllipsis)
                        Text(Formatter.formatShortFileSize(context, file.bytes), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    IconButton(enabled = !locked && snapshot.busy != MailBusy.Attaching, onClick = { attempt(R.string.mexerica_mail_remove_file_failed) { session.detach(file.id) } }) {
                        Icon(Icons.Outlined.Close, stringResource(R.string.mexerica_mail_remove_name, file.name))
                    }
                }
            }
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                val status = when {
                    sending -> R.string.mexerica_mail_sending
                    snapshot.busy == MailBusy.Saving -> R.string.mexerica_mail_saving
                    snapshot.busy == MailBusy.Attaching -> R.string.mexerica_mail_uploading
                    draft?.editable == true && !snapshot.dirty -> R.string.mexerica_mail_draft_saved
                    else -> null
                }
                Text(status?.let { stringResource(it) }.orEmpty(), Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite }.testTag("mail-status"),
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                TextButton(enabled = !sending && draft?.state != "sending", modifier = Modifier.heightIn(min = 48.dp).testTag("mail-discard"),
                    onClick = { if (draft != null || snapshot.dirty) discarding = true else onClose() }) {
                    Text(stringResource(R.string.mexerica_mail_discard), color = MaterialTheme.colorScheme.error)
                }
            }
        }
    }

    confirming?.let { asked ->
        ConfirmSend(asked, accounts.firstOrNull { it.id == asked.accountId }, onDismiss = { confirming = null }) { confirming = null; send(asked) }
    }
    if (discarding) MailConfirm(stringResource(R.string.mexerica_mail_discard_title), stringResource(R.string.mexerica_mail_discard_body),
        stringResource(R.string.mexerica_mail_discard), onDismiss = { discarding = false }) {
        discarding = false
        attempt(R.string.mexerica_mail_discard_failed) { session.discard(); onClose() }
    }
}

private suspend fun readFile(context: Context, uri: Uri): ByteArray = withContext(Dispatchers.IO) {
    val bytes = runCatching {
        context.contentResolver.openInputStream(uri)?.use { it.readNBytes(MailLimits.ATTACHMENT_BYTES.toInt() + 1) }
    }.getOrNull() ?: throw MailFailure(null)
    if (bytes.size > MailLimits.ATTACHMENT_BYTES) throw MailFailure("mail_too_large")
    bytes
}

/** The last question before a message leaves: who gets it, hidden copies too, as the server has it. */
@Composable
private fun ConfirmSend(draft: MailDraft, from: MailAccount?, onDismiss: () -> Unit, onConfirm: () -> Unit) = AlertDialog(
    onDismissRequest = onDismiss,
    title = { Text(stringResource(R.string.mexerica_mail_confirm_title)) },
    text = {
        Column(Modifier.verticalScroll(rememberScrollState()).testTag("mail-confirm-send"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Fact(R.string.mexerica_mail_from, from?.address.orEmpty())
            Fact(R.string.mexerica_mail_to, draft.to.joinToString("\n") { it.full })
            Fact(R.string.mexerica_mail_cc, draft.cc.joinToString("\n") { it.full })
            Fact(R.string.mexerica_mail_bcc, draft.bcc.joinToString("\n") { it.full })
            Fact(R.string.mexerica_mail_subject, subjectText(draft.subject))
            Fact(R.string.mexerica_mail_attachments, draft.attachments.joinToString("\n") { it.name })
        }
    },
    confirmButton = { Button(onClick = onConfirm, Modifier.heightIn(min = 48.dp).testTag("mail-confirm")) { Text(stringResource(R.string.mexerica_mail_send)) } },
    dismissButton = { TextButton(onClick = onDismiss, Modifier.heightIn(min = 48.dp).testTag("mail-confirm-cancel")) { Text(stringResource(R.string.cancel)) } },
)

@Composable
private fun Fact(label: Int, value: String) {
    if (value.isNotBlank()) Column {
        Text(stringResource(label), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value, style = MaterialTheme.typography.bodyMedium)
    }
}

@Composable
private fun Line(label: Int, value: String, readOnly: Boolean, tag: String, keyboard: KeyboardType, onChange: (String) -> Unit) = OutlinedTextField(
    value = value,
    onValueChange = { onChange(MailRules.oneLine(it)) },
    label = { Text(stringResource(label)) },
    readOnly = readOnly,
    singleLine = true,
    keyboardOptions = KeyboardOptions(keyboardType = keyboard,
        capitalization = if (keyboard == KeyboardType.Text) KeyboardCapitalization.Sentences else KeyboardCapitalization.None),
    modifier = Modifier.fillMaxWidth().testTag(tag),
)

@Composable
private fun From(accounts: List<MailAccount>, accountId: String, enabled: Boolean, onChange: (String) -> Unit) {
    var open by remember { mutableStateOf(false) }
    val current = accounts.firstOrNull { it.id == accountId }
    val choose = enabled && (accounts.size > 1 || current == null)
    Box {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable(enabled = choose, role = androidx.compose.ui.semantics.Role.DropdownList) { open = true }.testTag("mail-from"),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text(stringResource(R.string.mexerica_mail_from), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            current?.let { AccountDot(it.color) }
            Text(current?.address.orEmpty(), Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (choose) Icon(Icons.Outlined.ExpandMore, null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            accounts.forEach { account ->
                DropdownMenuItem(text = { Text(account.address) }, leadingIcon = { AccountDot(account.color) }, onClick = { open = false; onChange(account.id) })
            }
        }
    }
}
