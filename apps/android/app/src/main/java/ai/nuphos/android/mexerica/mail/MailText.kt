package ai.nuphos.android.mexerica.mail

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.clock.ClockPreference
import ai.nuphos.android.ui.theme.LocalDarkTheme
import ai.nuphos.android.ui.theme.LocalAttention
import ai.nuphos.android.ui.theme.SuccessDark
import ai.nuphos.android.ui.theme.SuccessLight
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import java.time.Instant
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Locale

/** What each refusal of the server reads as. The server's own text is never shown. */
internal fun mailErrorText(code: String?): Int = when (code) {
    "mail_sign_in_failed" -> R.string.mexerica_mail_error_sign_in
    "mail_unreachable" -> R.string.mexerica_mail_error_unreachable
    "mail_host_not_allowed" -> R.string.mexerica_mail_error_host
    "mail_gmail_unreachable" -> R.string.mexerica_mail_error_gmail_unreachable
    "mail_gmail_reconnect" -> R.string.mexerica_mail_error_gmail_reconnect
    "mail_gmail_off" -> R.string.mexerica_mail_error_gmail_off
    "mail_account_exists" -> R.string.mexerica_mail_error_account_exists
    "mail_account_limit" -> R.string.mexerica_mail_error_account_limit
    "mail_inactive" -> R.string.mexerica_mail_error_inactive
    "mail_not_found" -> R.string.mexerica_mail_error_not_found
    "mail_draft_limit" -> R.string.mexerica_mail_error_draft_limit
    "mail_draft_space" -> R.string.mexerica_mail_error_draft_space
    "mail_move_unsupported" -> R.string.mexerica_mail_error_move_unsupported
    "mail_draft_changed" -> R.string.mexerica_mail_error_draft_changed
    "mail_send_refused" -> R.string.mexerica_mail_error_send_refused
    "mail_too_large" -> R.string.mexerica_mail_error_too_large
    "mail_busy" -> R.string.mexerica_mail_error_busy
    MailboxState.SEARCH_UNSUPPORTED -> R.string.mexerica_mail_error_search
    else -> R.string.mexerica_mail_error_other
}

@Composable
internal fun folderName(folder: MailFolder): String = when (folder.role) {
    "inbox" -> stringResource(R.string.mexerica_mail_inbox)
    "sent" -> stringResource(R.string.mexerica_mail_folder_sent)
    "drafts" -> stringResource(R.string.mexerica_mail_provider_drafts)
    "archive" -> stringResource(R.string.mexerica_mail_folder_archive)
    "junk" -> stringResource(R.string.mexerica_mail_spam)
    "trash" -> stringResource(R.string.mexerica_mail_folder_trash)
    else -> folder.name
}

@Composable
internal fun subjectText(subject: String) = subject.ifBlank { stringResource(R.string.mexerica_mail_no_subject) }

/** The time for today, the day and month this year, the full date before that. */
internal fun mailShortDate(value: String, now: Instant = Instant.now()): String {
    val at = runCatching { Instant.parse(value) }.getOrNull() ?: return ""
    val zone = ClockPreference.zone()
    val day = at.atZone(zone).toLocalDate()
    val today = now.atZone(zone).toLocalDate()
    if (day == today) return ClockPreference.label(at)
    val locale = Locale.getDefault()
    if (day.year != today.year) return DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM).withLocale(locale).format(day)
    val pattern = android.icu.text.DateTimePatternGenerator.getInstance(locale).getBestPattern("dMMM")
    return DateTimeFormatter.ofPattern(pattern, locale).format(day)
}

internal fun mailLongDate(value: String): String {
    val at = runCatching { Instant.parse(value) }.getOrNull() ?: return ""
    val day = DateTimeFormatter.ofLocalizedDate(FormatStyle.LONG).withLocale(Locale.getDefault()).format(at.atZone(ClockPreference.zone()))
    return "$day, ${ClockPreference.label(at)}"
}

/** One hue per account, only to tell accounts apart; the address is always written beside it. */
@Composable
internal fun AccountDot(color: String) {
    val dark = LocalDarkTheme.current
    val scheme = MaterialTheme.colorScheme
    val hue = when (color) {
        "orange" -> scheme.primary
        "green" -> if (dark) SuccessDark else SuccessLight
        "blue" -> if (dark) Color(0xFF7C9CCB) else Color(0xFF2F4F7F)
        "purple" -> if (dark) Color(0xFFB79AE0) else Color(0xFF6B3FA0)
        "pink" -> if (dark) Color(0xFFEA8FBD) else Color(0xFFAD2E6B)
        "yellow" -> if (dark) Color(0xFFE3C34A) else Color(0xFF8A6A00)
        else -> scheme.onSurfaceVariant
    }
    Box(Modifier.size(8.dp).background(hue, CircleShape))
}

@Composable
internal fun MailCentered(content: @Composable () -> Unit) = Column(
    Modifier.fillMaxWidth().padding(32.dp),
    verticalArrangement = Arrangement.spacedBy(12.dp),
    horizontalAlignment = Alignment.CenterHorizontally,
) { content() }

@Composable
internal fun MailLoading() = MailCentered { CircularProgressIndicator(Modifier.testTag("mail-loading")) }

@Composable
internal fun MailEmpty(text: String) = MailCentered {
    Text(text, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
}

@Composable
internal fun MailRetry(text: String, busy: Boolean = false, retry: () -> Unit) = MailCentered {
    Text(text, Modifier.semantics { liveRegion = LiveRegionMode.Polite },
        color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
    OutlinedButton(onClick = retry, Modifier.heightIn(min = 48.dp).testTag("mail-retry"), enabled = !busy) {
        Text(stringResource(if (busy) R.string.mexerica_mail_loading else R.string.try_again))
    }
}

/** A sentence with, at most, the one thing to do about it. */
@Composable
internal fun MailNote(text: String, attention: Boolean = false, action: String? = null, tag: String = "mail-note", onAction: () -> Unit = {}) = Surface(
    shape = RoundedCornerShape(12.dp),
    color = MaterialTheme.colorScheme.surfaceContainer,
    modifier = Modifier.fillMaxWidth(),
) {
    Row(Modifier.padding(start = 12.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(text, Modifier.weight(1f).padding(vertical = 12.dp).semantics { liveRegion = LiveRegionMode.Polite },
            color = if (attention) LocalAttention.current else MaterialTheme.colorScheme.onSurfaceVariant,
            style = MaterialTheme.typography.bodyMedium)
        if (action != null) TextButton(onClick = onAction, Modifier.heightIn(min = 48.dp).testTag(tag)) { Text(action) }
    }
}

@Composable
internal fun MailConfirm(title: String, body: String, confirm: String, onDismiss: () -> Unit, onConfirm: () -> Unit) = AlertDialog(
    onDismissRequest = onDismiss,
    title = { Text(title) },
    text = { Text(body) },
    confirmButton = {
        TextButton(onClick = onConfirm, Modifier.testTag("mail-confirm")) { Text(confirm, color = MaterialTheme.colorScheme.error) }
    },
    dismissButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.cancel)) } },
)
