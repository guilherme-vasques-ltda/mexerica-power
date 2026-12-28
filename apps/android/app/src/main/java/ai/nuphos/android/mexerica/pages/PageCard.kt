package ai.nuphos.android.mexerica.pages

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.actalone.ActAloneContract
import ai.nuphos.android.mexerica.files.BotStorageApi
import ai.nuphos.android.mexerica.files.StorageCapabilities
import ai.nuphos.android.model.ChatMessage
import ai.nuphos.android.model.ChatPart
import ai.nuphos.android.ui.LocalAuthSession
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import java.util.UUID

/** A page a Bot made and the server kept in the Bot's Drive, as the chat's call carries it. */
data class BotPage(val teamId: String, val botId: String, val artifactId: String, val content: String) {
    companion object {
        /** The page the call [toolCallId] made; null for anything else, and for an earlier version of it. */
        fun of(toolCallId: String, messages: List<ChatMessage>, teamId: String): BotPage? {
            val calls = messages.asSequence().flatMap { it.parts }.filterIsInstance<ChatPart.Tool>()
                .filter { it.toolName == "render_artifact" && it.state != ChatPart.Tool.State.OutputError }.toList()
            val call = calls.firstOrNull { it.toolCallId == toolCallId } ?: return null
            val input = call.input ?: return null
            val artifactId = input["artifactId"]?.stringValue ?: return null
            if (calls.last { it.input?.get("artifactId")?.stringValue == artifactId }.toolCallId != toolCallId) return null
            if (input["kind"]?.stringValue != "html") return null
            val botId = ActAloneContract.payloadOf(call.output)?.get("drive")?.get("botId")?.stringValue ?: return null
            return BotPage(teamId, botId, artifactId, input["content"]?.stringValue ?: return null)
        }
    }
}

/** What the person is asked to confirm. [requestId] is the same for every try, so none is published twice. */
data class ReadyPage(val version: Int, val missing: List<String>, val replaces: OnlinePage?, val requestId: String = UUID.randomUUID().toString())

/** The server's answer for the signed-in account, asked once for all the cards of a chat. */
private object CardPages {
    private var known: Pair<String, StorageCapabilities>? = null

    suspend fun offered(token: String): Boolean {
        known?.takeIf { it.first == token }?.let { return it.second.pagesPublish }
        return BotStorageApi.capabilities(token).also { if (it.pagesPublish) known = token to it }.pagesPublish
    }
}

/** Publish, update and share on the card of [page], only where the server can build its file. */
@Composable
fun PageOnCard(page: BotPage?) {
    val auth = LocalAuthSession.current
    val token = auth.token?.takeIf { auth.aiAllowed }
    if (page == null || token == null) return
    val offered by produceState(false, token) { value = CardPages.offered(token) }
    if (offered) PageActions(remember(token) { PagesApi(token) }, page)
}

/** Nothing goes online unconfirmed. Shows nothing until the Drive has this version and the server says what is online. */
@Composable
internal fun PageActions(api: PagesApi, page: BotPage) {
    val task = rememberPageTask()
    val uri = LocalUriHandler.current
    val tooLarge = stringResource(R.string.mexerica_pages_size)
    var version by remember(page) { mutableStateOf<Int?>(null) }
    var publication by remember(page) { mutableStateOf<Publication?>(null) }
    var ready by remember(page) { mutableStateOf<ReadyPage?>(null) }
    var sharing by remember(page) { mutableStateOf(false) }

    suspend fun load() {
        try {
            version = api.driveVersion(page)
            if (version != null) publication = api.publication(page)
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            // The card stays as it was: a server or a computer that is off offers nothing new.
        }
    }

    fun change(failed: Int, action: suspend () -> Unit) = task.run(failed) {
        try {
            action()
        } finally {
            load()
        }
    }

    LaunchedEffect(api, page) { load() }
    val shown = publication ?: return
    val kept = version ?: return
    val online = shown.page

    Column(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, bottom = 10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        if (online != null) Text(if (online.expired) stringResource(R.string.mexerica_pages_expired)
            else stringResource(R.string.mexerica_pages_published) + " · " + stringResource(online.visibility.label),
            style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        PublicationReviewNotice(online?.review)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (online != null && !online.offline) OutlinedButton(onClick = { sharing = true }, modifier = Modifier.testTag("mexerica-page-share")) {
                Text(stringResource(R.string.chat_share))
            }
            if (online == null || online.shows != kept) Button(
                onClick = {
                    task.run(R.string.mexerica_pages_publish_failed) {
                        val check = api.check(page, kept)
                        if (check.tooLarge) task.say(tooLarge) else ready = ReadyPage(kept, check.missing, online)
                    }
                },
                enabled = !task.busy, modifier = Modifier.testTag("mexerica-page-publish"),
            ) {
                if (task.busy) CircularProgressIndicator(Modifier.padding(end = 8.dp).size(16.dp), color = LocalContentColor.current, strokeWidth = 2.dp)
                Text(stringResource(if (online == null) R.string.mexerica_pages_publish else R.string.mexerica_pages_update))
            }
        }
    }

    ready?.let { asked ->
        ConfirmPublish(asked, shown, task.busy, onDismiss = { ready = null }) {
            change(R.string.mexerica_pages_publish_failed) {
                try {
                    api.publish(page, asked)
                    ready = null
                } catch (e: BotStorageApi.Failed) {
                    // What was confirmed is no longer what would go online: the person looks again.
                    if (pagesRefusal(e.code) == R.string.mexerica_pages_changed) ready = null
                    throw e
                }
            }
        }
    }
    if (sharing && online != null) SharePage(online, task.busy, { sharing = false },
        onOpen = { task.run(R.string.mexerica_pages_open_failed) { uri.openUri(api.link(online)) } }) { visibility ->
        change(R.string.mexerica_pages_access_failed) { api.share(online, visibility) }
    }
}

@Composable
private fun ConfirmPublish(ready: ReadyPage, publication: Publication, busy: Boolean, onDismiss: () -> Unit, onConfirm: () -> Unit) {
    val online = ready.replaces
    val action = stringResource(if (online == null) R.string.mexerica_pages_publish else R.string.mexerica_pages_update)
    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text(stringResource(if (online == null) R.string.mexerica_pages_publish_title else R.string.mexerica_pages_update_title)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(stringResource(when (online?.visibility) {
                    null -> R.string.mexerica_pages_publish_body
                    PageVisibility.LINK -> if (online?.reviewsPublicChanges == true) R.string.publication_review_public_changes else R.string.mexerica_pages_update_link
                    PageVisibility.PRIVATE -> R.string.mexerica_pages_update_private
                }))
                Text(when {
                    online != null -> stringResource(R.string.mexerica_pages_update_free)
                    publication.used >= publication.limit -> stringResource(R.string.mexerica_pages_monthly_limit)
                    else -> stringResource(R.string.mexerica_pages_will_use, (publication.used + 1).toString(), publication.limit.toString())
                })
                if (ready.missing.isNotEmpty()) {
                    val names = ready.missing.take(3).map { missingText(it) }.joinToString(", ")
                    Text(stringResource(R.string.mexerica_pages_missing, if (ready.missing.size > 3) "$names…" else names))
                }
            }
        },
        confirmButton = {
            Button(onClick = onConfirm, enabled = !busy, modifier = Modifier.testTag("mexerica-page-confirm")) { Text(action) }
        },
        dismissButton = { TextButton(onClick = onDismiss, enabled = !busy) { Text(stringResource(R.string.cancel)) } },
    )
}

/** The server names two cases by code; anything else is the address that did not load. */
@Composable
private fun missingText(item: String): String {
    val imports = item.removePrefix("module_imports:")
    return when {
        item == "live_data" -> stringResource(R.string.mexerica_pages_missing_live)
        item == "module_imports" -> stringResource(R.string.mexerica_pages_missing_module)
        imports != item -> stringResource(R.string.mexerica_pages_missing_imports, imports)
        else -> item
    }
}
