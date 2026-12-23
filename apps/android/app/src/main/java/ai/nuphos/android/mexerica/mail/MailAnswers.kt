package ai.nuphos.android.mexerica.mail

import ai.nuphos.android.R
import android.content.res.Resources
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Forward
import androidx.compose.material.icons.automirrored.outlined.Reply
import androidx.compose.material.icons.automirrored.outlined.ReplyAll
import androidx.compose.ui.graphics.vector.ImageVector

/** The three ways to write from a message: to its sender, to everyone in it, or on to someone else. */
internal enum class MailAnswer(val label: Int, val icon: ImageVector) {
    Reply(R.string.mexerica_mail_reply, Icons.AutoMirrored.Outlined.Reply),
    ReplyAll(R.string.mexerica_mail_reply_all, Icons.AutoMirrored.Outlined.ReplyAll),
    Forward(R.string.mexerica_mail_forward, Icons.AutoMirrored.Outlined.Forward),
}

internal class MailAnswers(private val store: MailStore, private val accounts: List<MailAccount>, private val resources: Resources) {
    private val own = accounts.map { it.address }

    fun offered(message: MailMessage): List<MailAnswer> = buildList {
        add(MailAnswer.Reply)
        if (MailRules.everyone(message, own).let { it.to.size + it.cc.size } > 1) add(MailAnswer.ReplyAll)
        // Missing when the server cannot take the files along.
        if (store.state?.offers("forward") == true) add(MailAnswer.Forward)
    }

    fun start(message: MailMessage, answer: MailAnswer): MailDraftSession = when (answer) {
        MailAnswer.Reply -> session(message, reply(message))
        MailAnswer.ReplyAll -> MailRules.everyone(message, own).let { (to, cc, hiddenCopy) ->
            session(message, reply(message).copy(to = to, cc = cc), R.string.mexerica_mail_hidden_copy.takeIf { hiddenCopy })
        }
        MailAnswer.Forward -> session(message, MailRules.forward(message, heading(message)), R.string.mexerica_mail_text_cut.takeIf { message.truncated })
    }

    private fun session(message: MailMessage, prefill: MailDraftInput, note: Int? = null) =
        MailDraftSession(store.api, message.accountId, prefill = prefill, note = note?.let(resources::getString))

    private fun reply(message: MailMessage) = MailRules.reply(message,
        resources.getString(R.string.mexerica_mail_wrote, mailLongDate(message.date), message.from.firstOrNull()?.shown ?: resources.getString(R.string.mexerica_mail_unknown_sender)),
        accounts.firstOrNull { it.id == message.accountId }?.address.orEmpty())

    /** Never Bcc: the server does not say who was in it. */
    private fun heading(message: MailMessage) = buildList {
        add("---------- ${resources.getString(R.string.mexerica_mail_forwarded)} ----------")
        add(resources.getString(R.string.mexerica_mail_from_people, MailRules.formatRecipients(message.from)))
        add(resources.getString(R.string.mexerica_mail_date_line, mailLongDate(message.date)))
        add(resources.getString(R.string.mexerica_mail_subject_line, message.subject.ifBlank { resources.getString(R.string.mexerica_mail_no_subject) }))
        add(resources.getString(R.string.mexerica_mail_to_people, MailRules.formatRecipients(message.to)))
        if (message.cc.isNotEmpty()) add(resources.getString(R.string.mexerica_mail_cc_people, MailRules.formatRecipients(message.cc)))
    }.joinToString("\n")
}
