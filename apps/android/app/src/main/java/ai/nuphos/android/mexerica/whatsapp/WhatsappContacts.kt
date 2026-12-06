package ai.nuphos.android.mexerica.whatsapp

import ai.nuphos.android.R
import ai.nuphos.android.data.JsonValue
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** Someone who wrote to the bot's number; only a marked one may wake the bot. Never the full number. */
data class WhatsappContact(val id: String, val name: String?, val maskedNumber: String?, val marked: Boolean)

data class WhatsappContactPage(val contacts: List<WhatsappContact>, val next: String?)

object WhatsappContactsContract {
    fun parseContact(body: JsonValue?): WhatsappContact? {
        val json = body as? JsonValue.Obj ?: return null
        return WhatsappContact(
            id = json["id"]?.stringValue ?: return null,
            name = json["name"]?.stringValue?.takeIf { it.isNotBlank() },
            maskedNumber = json["maskedNumber"]?.stringValue,
            marked = json["marked"]?.boolValue == true,
        )
    }

    fun parsePage(body: JsonValue?): WhatsappContactPage? {
        val json = body as? JsonValue.Obj ?: return null
        val contacts = json["contacts"]?.arrayValue ?: return null
        return WhatsappContactPage(contacts.mapNotNull(::parseContact), json["next"]?.stringValue)
    }
}

/** The bot's contacts, a page at a time, and the mark that lets each one wake the bot (MEP-174). */
internal class WhatsappContacts(private val api: WhatsappApi, private val teamId: String, private val botId: String) {
    /** Null hides the list: a server without the inbox routes, or not read yet. */
    var list by mutableStateOf<List<WhatsappContact>?>(null)
        private set
    var next by mutableStateOf<String?>(null)
        private set
    var busy by mutableStateOf(false)
        private set
    var failed by mutableStateOf(false)
        private set

    suspend fun load() = page(null)

    suspend fun more() = next?.let { page(it) }

    suspend fun mark(id: String, marked: Boolean) = work {
        val saved = api.markContact(teamId, botId, id, marked)
        list = list?.map { if (it.id == saved.id) saved else it }
    }

    private suspend fun page(cursor: String?) = work {
        val read = api.contacts(teamId, botId, cursor)
        list = read?.let { if (cursor == null) it.contacts else list.orEmpty() + it.contacts }
        next = read?.next
    }

    private suspend fun work(block: suspend () -> Unit) {
        if (busy) return
        busy = true
        failed = false
        try {
            block()
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            failed = true
        } finally {
            busy = false
        }
    }
}

/** Who wrote to the number, each with the switch that lets them wake the bot. No messages here. */
@Composable
internal fun ContactsSection(contacts: WhatsappContacts) {
    val scope = rememberCoroutineScope()
    LaunchedEffect(contacts) { contacts.load() }
    val list = contacts.list
    if (list == null && !contacts.failed) return
    HorizontalDivider()
    Text(stringResource(R.string.mexerica_whatsapp_contacts_title), style = MaterialTheme.typography.titleMedium)
    Hint(R.string.mexerica_whatsapp_contacts_help)
    if (contacts.failed) Text(stringResource(R.string.mexerica_whatsapp_error_other), color = MaterialTheme.colorScheme.error,
        style = MaterialTheme.typography.bodySmall)
    if (list != null && list.isEmpty()) Hint(R.string.mexerica_whatsapp_contacts_empty)
    list?.forEach { contact ->
        Row(Modifier.fillMaxWidth().toggleable(contact.marked, enabled = !contacts.busy, role = Role.Switch) {
            scope.launch { contacts.mark(contact.id, it) }
        }.testTag("mexerica-whatsapp-contact"), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(contact.name ?: contact.maskedNumber ?: stringResource(R.string.mexerica_whatsapp_contacts_unknown),
                    style = MaterialTheme.typography.bodyMedium)
                if (contact.name != null) contact.maskedNumber?.let {
                    Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            Switch(contact.marked, null, enabled = !contacts.busy)
        }
    }
    if (contacts.next != null) TextButton(onClick = { scope.launch { contacts.more() } }, enabled = !contacts.busy,
        modifier = Modifier.testTag("mexerica-whatsapp-contacts-more")) { Text(stringResource(R.string.mexerica_whatsapp_contacts_more)) }
}

@Composable
private fun Hint(text: Int) =
    Text(stringResource(text), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
