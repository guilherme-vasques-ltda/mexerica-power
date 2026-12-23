package ai.nuphos.android.mexerica.mail

import java.time.Instant
import java.time.LocalDate
import java.util.Locale

/** The rules of E-mail that need no screen, the same as Desktop's `mexerica/mail/model.ts`. */
internal object MailRules {
    /** The same shapes the server accepts for an address and for a mail server's name. */
    private val EMAIL = Regex("^(?!\\.)(?!.*\\.\\.)([a-z0-9_'+\\-.]*)[a-z0-9_+-]@([a-z0-9][a-z0-9-]*\\.)+[a-z]{2,}$", RegexOption.IGNORE_CASE)
    private val HOST = Regex("^(?=.*[a-z])([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z0-9][a-z0-9-]*$")

    fun isAddress(value: String) = value.length <= 254 && EMAIL.matches(value)
    fun isHost(value: String) = value.length <= 253 && HOST.matches(value)

    data class Recipients(val people: List<MailPerson>, val invalid: Boolean)

    /** Splits on commas, semicolons and line breaks that are not inside quotes or angle brackets. */
    private fun split(value: String): List<String> {
        val parts = mutableListOf(StringBuilder())
        var quoted = false
        var angled = false
        for (char in value) {
            when {
                char == '"' -> quoted = !quoted
                char == '<' && !quoted -> angled = true
                char == '>' && !quoted -> angled = false
            }
            if (!quoted && !angled && char in ",;\n") parts += StringBuilder() else parts.last().append(char)
        }
        return parts.map { it.toString().trim() }.filter { it.isNotEmpty() }
    }

    fun parseRecipients(value: String): Recipients {
        var invalid = false
        val people = split(value).mapNotNull { part ->
            val open = if (part.endsWith('>')) part.lastIndexOf('<') else -1
            val address = (if (open == -1) part else part.substring(open + 1, part.length - 1)).trim()
            val name = if (open == -1) "" else part.take(open).trim().let {
                if (it.length >= 2 && it.startsWith('"') && it.endsWith('"')) it.substring(1, it.length - 1) else it
            }.take(200)
            if (isAddress(address)) MailPerson(name, address) else { invalid = true; null }
        }
        return Recipients(people, invalid)
    }

    fun formatRecipients(people: List<MailPerson>): String = people.joinToString(", ") { (name, address) ->
        val clean = name.replace(Regex("[\"<>\r\n]"), " ").trim()
        when {
            clean.isEmpty() || clean == address -> address
            clean.any { it in ",;" } -> "\"$clean\" <$address>"
            else -> "$clean <$address>"
        }
    }

    fun oneLine(value: String) = value.replace(Regex("[\\r\\n\\x00]"), " ")

    /** What a reply starts as; [intro] is the translated "On …, … wrote:" line. */
    fun reply(message: MailMessage, intro: String, own: String): MailDraftInput {
        // Answering one's own sent message goes on to the people it was sent to.
        val mine = message.from.firstOrNull()?.address.equals(own, ignoreCase = true)
        val quoted = message.text.trimEnd().lines().joinToString("\n") { if (it.isEmpty()) ">" else "> $it" }
        return MailDraftInput(
            accountId = message.accountId,
            to = message.replyTo.ifEmpty { if (mine) message.to else message.from },
            subject = if (message.subject.startsWith("re:", ignoreCase = true)) message.subject
                else "Re: ${message.subject}".take(MailLimits.SUBJECT_CHARS),
            text = if (message.text.isBlank()) "" else "\n\n$intro\n$quoted".take(MailLimits.BODY_CHARS),
            replyTo = message.id,
        )
    }

    /** What a forwarded message starts as; [heading] is its translated date, people and subject. */
    fun forward(message: MailMessage, heading: String) = MailDraftInput(
        accountId = message.accountId,
        subject = if (FORWARDED.containsMatchIn(message.subject)) message.subject else "Fwd: ${message.subject}".take(MailLimits.SUBJECT_CHARS),
        text = "\n\n$heading\n\n${message.text.trimEnd()}".take(MailLimits.BODY_CHARS),
        forward = message.id,
    )

    private val FORWARDED = Regex("^(?:fwd?|enc):", RegexOption.IGNORE_CASE)

    /** [hiddenCopy]: the person is in neither To nor Cc, so they may have been a hidden recipient. */
    data class Everyone(val to: List<MailPerson>, val cc: List<MailPerson>, val hiddenCopy: Boolean)

    /** Who an answer to everyone goes to; [own] is every address the person connected. The cases are Desktop's. */
    fun everyone(message: MailMessage, own: List<String>): Everyone {
        val mine = own.mapTo(mutableSetOf()) { it.lowercase() }
        val isMine = { person: MailPerson -> person.address.lowercase() in mine }
        val written = message.from.any(isMine)
        val seen = mine.toMutableSet()
        fun take(people: List<MailPerson>) = people.filter { isAddress(it.address) && seen.add(it.address.lowercase()) }
        val to = take(if (written) message.to else message.replyTo.ifEmpty { message.from } + message.to)
        val cc = take(message.cc)
        return Everyone(to.ifEmpty { cc }, if (to.isEmpty()) emptyList() else cc, !written && (message.to + message.cc).none(isMine))
    }

    /** The way of writing a day that every provider reads. */
    fun searchDay(daysAgo: Long, today: LocalDate = LocalDate.now()): String =
        today.minusDays(daysAgo).let { "%04d/%02d/%02d".format(Locale.ROOT, it.year, it.monthValue, it.dayOfMonth) }

    private fun millis(date: String) = runCatching { Instant.parse(date).toEpochMilli() }.getOrDefault(0L)

    /**
     * One page per account and request as the one list on screen, each message once. With several accounts, a
     * message older than the oldest one loaded of an account that has more stays back, so loading more never
     * puts a message above one already shown.
     */
    fun merge(loaded: Map<String, List<MailSummary>>, cursors: Map<String, String?>): List<MailSummary> {
        if (loaded.size <= 1) return loaded.values.flatten().distinctBy { it.key }
        val boundary = loaded.filter { (account, messages) -> cursors[account] != null && messages.isNotEmpty() }
            .maxOfOrNull { (_, messages) -> messages.minOf { millis(it.date) } } ?: Long.MIN_VALUE
        return loaded.values.flatten().distinctBy { it.key }
            .filter { millis(it.date) >= boundary }.sortedByDescending { millis(it.date) }
    }

    private val ROLES = listOf("inbox", "sent", "drafts", "archive", "junk", "trash")

    /** Known folders first, in the order Desktop shows them. */
    fun ordered(folders: List<MailFolder>): List<MailFolder> =
        folders.sortedBy { ROLES.indexOf(it.role).let { at -> if (at == -1) ROLES.size else at } }

    fun inboxPath(folders: List<MailFolder>) = folders.firstOrNull { it.role == "inbox" }?.path ?: "INBOX"

    /** A file's own name, cut to what the server takes with its extension kept. */
    fun fileName(name: String): String {
        val clean = oneLine(name).ifBlank { "file" }
        if (clean.length <= MailLimits.FILE_NAME_CHARS) return clean
        val extension = Regex("\\.[^.]{1,16}$").find(clean)?.value.orEmpty()
        return clean.take(MailLimits.FILE_NAME_CHARS - extension.length).trimEnd { it.isHighSurrogate() } + extension
    }

    enum class FileProblem { TooMany, TooLarge, TooLargeTogether }

    /** The first limit the files would pass, said before anything is uploaded. */
    fun fileProblem(current: List<MailAttachment>, sizes: List<Long>): FileProblem? = when {
        current.size + sizes.size > MailLimits.ATTACHMENTS -> FileProblem.TooMany
        sizes.any { it > MailLimits.ATTACHMENT_BYTES } -> FileProblem.TooLarge
        current.sumOf { it.bytes } + sizes.sum() > MailLimits.ATTACHMENTS_BYTES -> FileProblem.TooLargeTogether
        else -> null
    }
}

internal data class MailPreset(val id: String, val label: String, val imap: MailEndpoint, val smtp: MailEndpoint)

/** Only the providers' published server names, as on Desktop. */
internal val MAIL_PRESETS = listOf(
    MailPreset("icloud", "iCloud", MailEndpoint("imap.mail.me.com", 993, "tls"), MailEndpoint("smtp.mail.me.com", 587, "starttls")),
    MailPreset("yahoo", "Yahoo", MailEndpoint("imap.mail.yahoo.com", 993, "tls"), MailEndpoint("smtp.mail.yahoo.com", 465, "tls")),
    MailPreset("fastmail", "Fastmail", MailEndpoint("imap.fastmail.com", 993, "tls"), MailEndpoint("smtp.fastmail.com", 465, "tls")),
    MailPreset("zoho", "Zoho Mail", MailEndpoint("imap.zoho.com", 993, "tls"), MailEndpoint("smtp.zoho.com", 465, "tls")),
)
