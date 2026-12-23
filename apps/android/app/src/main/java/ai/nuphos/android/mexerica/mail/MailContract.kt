package ai.nuphos.android.mexerica.mail

import kotlinx.serialization.Serializable

/** The server's E-mail contract, version 1 (`apps/backend/src/mexerica/mail/contract.ts`). */
internal object MailLimits {
    const val ACCOUNTS = 10
    const val RECIPIENTS = 100
    const val BULK = 200
    const val SUBJECT_CHARS = 998
    const val BODY_CHARS = 200_000
    const val ATTACHMENTS = 20
    const val ATTACHMENT_BYTES = 8L * 1024 * 1024
    const val ATTACHMENTS_BYTES = 20L * 1024 * 1024
    const val DOWNLOAD_BYTES = 25L * 1024 * 1024
    const val FILE_NAME_CHARS = 200
}

@Serializable
data class MailPlugin(val version: Int = 0, val providers: List<String> = emptyList(), val features: List<String> = emptyList())

@Serializable
data class MailState(val mail: MailPlugin, val active: Boolean = false) {
    /** An older server names no feature: what depends on it is not shown. */
    fun offers(feature: String) = feature in mail.features
}

@Serializable
data class MailAccount(
    val id: String,
    val provider: String = "imap",
    val address: String,
    val displayName: String = "",
    val color: String = "gray",
    val status: String = "connected",
) {
    val needsReconnect get() = status == "reconnect"
    val isGmail get() = provider == "gmail"
}

@Serializable
data class MailFolder(val path: String, val name: String, val role: String = "other", val unread: Int = 0)

@Serializable
data class MailPerson(val name: String = "", val address: String) {
    val shown get() = name.ifBlank { address }
    val full get() = if (name.isNotBlank() && name != address) "$name <$address>" else address
}

@Serializable
data class MailAttachment(val id: String, val name: String, val type: String = "", val bytes: Long = 0)

/** A row of the list. [id] is opaque: it is only ever given back to the server. */
@Serializable
data class MailSummary(
    val id: String,
    val accountId: String,
    val from: List<MailPerson> = emptyList(),
    val to: List<MailPerson> = emptyList(),
    val subject: String = "",
    val date: String = "",
    val read: Boolean = false,
    val starred: Boolean = false,
    val answered: Boolean = false,
    val hasAttachments: Boolean = false,
) {
    val key get() = MailKey(accountId, id)
}

data class MailKey(val accountId: String, val id: String)

@Serializable
data class MailMessage(
    val id: String,
    val accountId: String,
    val from: List<MailPerson> = emptyList(),
    val to: List<MailPerson> = emptyList(),
    val cc: List<MailPerson> = emptyList(),
    val replyTo: List<MailPerson> = emptyList(),
    val subject: String = "",
    val date: String = "",
    val read: Boolean = false,
    val starred: Boolean = false,
    val text: String = "",
    /** Already cleaned by the server; null for a plain text message. */
    val html: String? = null,
    val blockedImages: Int = 0,
    val truncated: Boolean = false,
    val attachments: List<MailAttachment> = emptyList(),
) {
    val key get() = MailKey(accountId, id)
}

@Serializable
data class MailMessages(val messages: List<MailSummary> = emptyList(), val nextCursor: String? = null)

@Serializable
data class MailDraftInput(
    val accountId: String,
    val to: List<MailPerson> = emptyList(),
    val cc: List<MailPerson> = emptyList(),
    val bcc: List<MailPerson> = emptyList(),
    val subject: String = "",
    val text: String = "",
    val replyTo: String? = null,
    /** The message being passed on, only when the draft is created. The server copies its files into the draft. */
    val forward: String? = null,
    val revision: Int? = null,
)

/** [leftOut] names the files of a forwarded message that did not fit in the draft. */
@Serializable
data class MailCreatedDraft(val draft: MailDraft, val leftOut: List<String> = emptyList())

@Serializable
data class MailDraft(
    val id: String,
    val accountId: String,
    val to: List<MailPerson> = emptyList(),
    val cc: List<MailPerson> = emptyList(),
    val bcc: List<MailPerson> = emptyList(),
    val subject: String = "",
    val text: String = "",
    val isReply: Boolean = false,
    val attachments: List<MailAttachment> = emptyList(),
    val state: String = "draft",
    val revision: Int,
    val digest: String,
    val updatedAt: String = "",
) {
    val editable get() = state == "draft"
}

@Serializable
data class MailSendResult(
    val state: String,
    val rejected: List<String> = emptyList(),
    val savedToSent: Boolean = true,
    val draft: MailDraft? = null,
)

@Serializable
data class MailEndpoint(val host: String, val port: Int, val security: String)

@Serializable
data class MailConnect(
    val address: String,
    val displayName: String,
    val username: String? = null,
    val password: String,
    val imap: MailEndpoint,
    val smtp: MailEndpoint,
) {
    override fun toString() = "MailConnect"
}

enum class MailAction(val wire: String) {
    Read("read"), Unread("unread"), Star("star"), Unstar("unstar"), Archive("archive"), Trash("trash");

    /** Whether the message leaves the folder it is in. */
    val moves get() = this == Archive || this == Trash
}

/** A refusal or a failure. [code] is the server's; its own text is never shown. */
class MailFailure(val code: String?, val status: Int? = null) : Exception("mail: ${code ?: status ?: "no answer"}")
