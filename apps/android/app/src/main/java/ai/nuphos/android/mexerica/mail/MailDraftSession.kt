package ai.nuphos.android.mexerica.mail

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

data class MailFields(
    val accountId: String,
    val to: String = "",
    val cc: String = "",
    val bcc: String = "",
    val subject: String = "",
    val text: String = "",
) {
    val hasRecipient get() = listOf(to, cc, bcc).any { it.isNotBlank() }
    val hasContent get() = hasRecipient || subject.isNotBlank() || text.isNotBlank()
}

enum class MailBusy { Saving, Attaching, Sending }

/** A forwarded message whose files are not in the draft yet: it cannot be sent. */
enum class MailFiles { Waiting, Failed }

data class MailDraftSnapshot(
    val fields: MailFields,
    val draft: MailDraft?,
    val busy: MailBusy?,
    /** The last send got no clear answer: it waits until the person says they checked. */
    val unconfirmed: Boolean,
    /** Sent or discarded, or gone from the server: nothing is written again. */
    val done: Boolean,
    val dirty: Boolean,
    val files: MailFiles?,
    /** Files of the forwarded message that did not fit in the draft. */
    val leftOut: List<String>,
)

/** What the person is asked to confirm, or why there is nothing to confirm yet. */
sealed interface MailReview {
    data class Ready(val draft: MailDraft) : MailReview
    data object Invalid : MailReview
    data object Empty : MailReview
    data object TooMany : MailReview
    data object Ignored : MailReview
}

sealed interface MailOutcome {
    data class Sent(val rejected: List<String>, val savedToSent: Boolean) : MailOutcome
    /** The server could not tell whether it went out; the draft says so. */
    data object Uncertain : MailOutcome
    /** No answer came back. */
    data object Unknown : MailOutcome
    data object Ignored : MailOutcome
}

/**
 * One draft being written, as Desktop's `draft-session.ts`: every request about it runs in order, and it is only
 * ever sent with the revision and digest of the exact version the person was shown and confirmed. Main thread only.
 */
class MailDraftSession(
    private val api: MailDraftApi,
    accountId: String,
    saved: MailDraft? = null,
    prefill: MailDraftInput? = null,
    /** What the person should know before sending. */
    val note: String? = null,
) {
    private val replyTo = prefill?.replyTo
    private val forward = prefill?.forward
    private var copyFailed = false
    private var leftOut = emptyList<String>()
    private var fields = saved?.let(::fieldsOf) ?: prefill?.let {
        MailFields(it.accountId, MailRules.formatRecipients(it.to), MailRules.formatRecipients(it.cc),
            MailRules.formatRecipients(it.bcc), it.subject, it.text)
    } ?: MailFields(accountId)
    private var draft = saved
    private var savedPayload = payload(fields)
    private var operation: MailBusy? = null
    private var sending = false
    private var unconfirmed = false
    private var done = false
    private val turn = Mutex()

    val isForward: Boolean get() = forward != null
    val isReply: Boolean get() = draft?.isReply ?: (replyTo != null)

    var snapshot by mutableStateOf(read())
        private set

    private fun read() = MailDraftSnapshot(fields, draft, if (sending) MailBusy.Sending else operation, unconfirmed, done,
        payload(fields) != savedPayload, files(), leftOut)

    private fun files() = when {
        forward == null || draft != null || done -> null
        copyFailed -> MailFiles.Failed
        else -> MailFiles.Waiting
    }

    private fun emit() { snapshot = read() }

    private fun payload(fields: MailFields) = MailDraftInput(
        accountId = fields.accountId,
        to = MailRules.parseRecipients(fields.to).people,
        cc = MailRules.parseRecipients(fields.cc).people,
        bcc = MailRules.parseRecipients(fields.bcc).people,
        subject = fields.subject,
        text = fields.text,
        replyTo = replyTo,
    )

    private fun fieldsOf(draft: MailDraft) = MailFields(draft.accountId, MailRules.formatRecipients(draft.to),
        MailRules.formatRecipients(draft.cc), MailRules.formatRecipients(draft.bcc), draft.subject, draft.text)

    private fun adopt(next: MailDraft) {
        draft = next
        fields = fieldsOf(next)
        savedPayload = payload(fields)
    }

    /** Takes the server's version; a draft that is no longer there was sent or removed elsewhere. */
    private suspend fun reload() {
        val found = api.drafts().firstOrNull { it.id == draft?.id }
        if (found != null) adopt(found) else { draft = null; done = true }
        emit()
    }

    private suspend fun reloadQuietly() {
        try { reload() } catch (e: CancellationException) { throw e } catch (_: Exception) { }
    }

    private suspend fun <T> during(kind: MailBusy, job: suspend () -> T): T {
        operation = kind
        emit()
        try {
            return job()
        } catch (e: MailFailure) {
            if (e.code == CHANGED) reloadQuietly()
            throw e
        } finally {
            operation = null
            emit()
        }
    }

    private suspend fun create(body: MailDraftInput): MailDraft {
        if (forward == null) return api.createDraft(body)
        copyFailed = false
        try {
            return api.forward(body.copy(forward = forward)).also { leftOut = it.leftOut }.draft
        } catch (e: MailFailure) {
            copyFailed = true
            throw e
        }
    }

    /** Writes what is on screen; [required] creates the draft even when nothing was typed yet. */
    private suspend fun write(required: Boolean): MailDraft? {
        val current = draft
        if (done || (current != null && !current.editable)) return current
        val body = payload(fields)
        if (current != null && body == savedPayload) return current
        if (current == null && !required && (body == savedPayload || !fields.hasContent)) return null
        return during(MailBusy.Saving) {
            val next = if (current != null) api.updateDraft(current.id, current.revision, body) else create(body)
            draft = next
            savedPayload = body
            next
        }
    }

    private suspend fun writable(): MailDraft? = write(true)?.takeIf { !done && it.editable }

    fun edit(change: (MailFields) -> MailFields) {
        if (done || sending || draft?.editable == false) return
        fields = change(fields)
        emit()
    }

    /** Asks for the files of a forwarded message as soon as it opens, so the person sees them. */
    suspend fun prepare() = turn.withLock { if (forward != null) write(true) }

    suspend fun save() = turn.withLock { if (!done && !sending) write(false) }

    suspend fun attach(file: MailFile) = turn.withLock {
        val current = writable() ?: return@withLock
        during(MailBusy.Attaching) { draft = api.attach(current.id, current.revision, file) }
    }

    suspend fun detach(attachmentId: String) = turn.withLock {
        val current = writable() ?: return@withLock
        during(MailBusy.Attaching) { draft = api.detach(current.id, attachmentId, current.revision) }
    }

    /** Saves what is on screen and gives back the version the person is asked to confirm. */
    suspend fun review(): MailReview = turn.withLock {
        if (sending || done || unconfirmed || files() != null || draft?.editable == false) return@withLock MailReview.Ignored
        val typed = listOf(fields.to, fields.cc, fields.bcc).map(MailRules::parseRecipients)
        val count = typed.sumOf { it.people.size }
        when {
            typed.any { it.invalid } -> MailReview.Invalid
            count == 0 -> MailReview.Empty
            count > MailLimits.RECIPIENTS -> MailReview.TooMany
            else -> writable()?.let(MailReview::Ready) ?: MailReview.Ignored
        }
    }

    /** Sends [confirmed] and nothing else: any change since the person saw it stops the send. */
    suspend fun send(confirmed: MailDraft): MailOutcome {
        if (sending || done || unconfirmed || draft?.editable != true) return MailOutcome.Ignored
        sending = true
        emit()
        try {
            return turn.withLock {
                val current = draft
                if (done || current == null || current.id != confirmed.id || current.revision != confirmed.revision ||
                    current.digest != confirmed.digest || payload(fields) != savedPayload) throw MailFailure(CHANGED)
                deliver(confirmed)
            }
        } finally {
            sending = false
            emit()
        }
    }

    private suspend fun deliver(confirmed: MailDraft): MailOutcome = try {
        val result = api.send(confirmed.id, confirmed.revision, confirmed.digest)
        when {
            result.state == "sent" -> { done = true; MailOutcome.Sent(result.rejected, result.savedToSent) }
            result.state == "uncertain" && result.draft != null -> { draft = result.draft; MailOutcome.Uncertain }
            else -> throw MailFailure(null)
        }
    } catch (e: MailFailure) {
        if (e.code in NOT_SENT) {
            reloadQuietly()
            throw e
        }
        unconfirmed = true
        reloadQuietly()
        MailOutcome.Unknown
    }

    /** The person says they looked in the Sent folder. */
    fun acknowledge() {
        unconfirmed = false
        emit()
    }

    suspend fun refresh() = turn.withLock { reload() }

    /** From "it may have gone out" back to a draft, so the person can decide again. */
    suspend fun reopen() = turn.withLock {
        val current = draft ?: return@withLock
        try {
            adopt(api.reopen(current.id, current.revision))
            unconfirmed = false
        } catch (e: MailFailure) {
            if (e.code == CHANGED) reloadQuietly()
            throw e
        }
        emit()
    }

    suspend fun discard() {
        if (sending || draft?.state == "sending") return
        done = true
        emit()
        try {
            turn.withLock { draft?.let { api.deleteDraft(it.id) } }
        } catch (e: MailFailure) {
            done = false
            if (e.code == CHANGED) reloadQuietly()
            emit()
            throw e
        }
    }

    internal companion object {
        const val CHANGED = "mail_draft_changed"

        /** The refusals that say for certain the message did not leave. */
        val NOT_SENT = setOf(
            "mail_sign_in_failed", "mail_unreachable", "mail_gmail_unreachable", "mail_gmail_reconnect", "mail_gmail_off",
            "mail_sign_in_again", "mail_access_send", "mail_access_organize", "mail_outlook_unreachable", "mail_outlook_off",
            "mail_host_not_allowed",
            "mail_account_limit", "mail_inactive", "mail_not_found", CHANGED, "mail_send_refused", "mail_too_large", "mail_busy",
        )
    }
}
