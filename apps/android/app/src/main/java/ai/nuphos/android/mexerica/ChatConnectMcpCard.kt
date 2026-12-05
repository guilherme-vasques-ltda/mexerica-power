package ai.nuphos.android.mexerica

import ai.nuphos.android.R
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.session.BotQuestion
import ai.nuphos.android.ui.LocalAgentStore
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/**
 * The card when nothing was found in Mexerica Plugins: the team's own MCP server, Desktop's
 * `ChatConnectMcpCard`. Only a team administrator adds or picks one; anyone else is told who does, and
 * nothing is saved. Then the same Bots step; the server answers the bot and selects the server for them.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun ChatConnectMcpCard(question: BotQuestion, gate: ChatConnectGate, api: ChatConnectApi) {
    val progress = remember(question.id) { ChatConnectReturns.progress("${gate.teamId}|${question.id}") }
    val scope = rememberCoroutineScope()
    val teamId = gate.teamId
    val isAdmin = LocalAgentStore.current.teams.firstOrNull { it.id == teamId }?.isAdministrator == true
    val (bots, thisBot) = cardBots(api, gate)
    val botIds = progress.chosen ?: listOfNotNull(thisBot)
    val reader = thisBot ?: bots.firstOrNull()?.id
    var draft by remember { mutableStateOf<McpServerDraft?>(null) }
    var reads by remember { mutableIntStateOf(0) }
    val added = remember { mutableStateListOf<McpServer>() }
    val read by produceState<List<McpServer>>(emptyList(), teamId, isAdmin, reads) {
        value = runCatching { ChatConnectMcp.servers(api, teamId, isAdmin) }.getOrDefault(value)
    }
    val servers = ChatConnectMcp.listed(read, added)

    fun take(choice: ChatConnectMcp.Choice) {
        when (choice) {
            is ChatConnectMcp.Choice.Chosen -> { progress.mcp = choice.chosen; progress.allActions = false }
            ChatConnectMcp.Choice.Blocked -> { progress.mcp = null; progress.mcpBlocked = true }
        }
    }
    fun run(title: Int, block: suspend () -> Unit) {
        progress.problem = null
        progress.mcpBlocked = false
        progress.busy = ChatConnectProgress.Busy.Mcp
        scope.launch {
            try { block() } catch (e: CancellationException) { throw e } catch (e: Exception) {
                progress.problem = ChatConnectProblem(title, text = (e as? AgentChatApi.Conflict.Other)?.message)
            } finally {
                progress.busy = null
            }
        }
    }
    fun choose(server: McpServer) = run(R.string.mexerica_chat_connect_finish_failed) {
        take(ChatConnectMcp.choose(api, teamId, server, reader))
    }
    fun add(typed: McpServerDraft) = run(R.string.mexerica_chat_connect_mcp_save_failed) {
        val created = ChatConnectMcp.add(api, teamId, typed)
        draft = null
        added += created
        reads++
        try {
            take(ChatConnectMcp.choose(api, teamId, created, reader))
        } catch (e: CancellationException) { throw e } catch (e: Exception) {
            progress.problem = ChatConnectProblem(R.string.mexerica_chat_connect_finish_failed, text = (e as? AgentChatApi.Conflict.Other)?.message)
        }
    }
    fun submit() {
        val chosen = progress.mcp ?: return
        run(R.string.mexerica_chat_connect_finish_failed) {
            progress.told(ChatConnectFinish.enableAndAnswer(api, teamId, question.sessionId, question.request.id, chosen.key,
                botIds, progress.effects, allActions = chosen.unclassified && progress.allActions))
        }
    }

    Surface(shape = RoundedCornerShape(16.dp), color = MaterialTheme.colorScheme.surfaceContainerHigh,
        modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp).testTag("mexerica-chat-connect")) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            val chosen = progress.mcp
            ChatConnectHeading(question.request.question, chosen?.server?.name ?: stringResource(R.string.mexerica_chat_connect_mcp_title))
            val done = progress.done
            val typed = draft
            when {
                done != null -> ChatConnectDoneLine(done)
                chosen != null -> ChatConnectAccess(progress, bots, thisBot, botIds, allActions = chosen.unclassified,
                    onBack = { progress.mcp = null; progress.problem = null }, onDone = ::submit)
                !isAdmin -> Text(stringResource(R.string.mexerica_chat_connect_mcp_admin_only), style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.testTag("mexerica-chat-connect-mcp-admin-only"))
                typed != null -> McpServerForm(typed, busy = progress.busy != null, onCancel = { draft = null }, onSave = { add(typed) })
                else -> {
                    if (progress.mcpBlocked) Text(stringResource(R.string.mexerica_chat_connect_mcp_blocked),
                        style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        servers.forEach { server ->
                            OutlinedButton({ choose(server) }, enabled = progress.busy == null) {
                                Text(stringResource(R.string.mexerica_chat_connect_use, server.name))
                            }
                        }
                        Button({ progress.problem = null; draft = McpServerDraft() }, enabled = progress.busy == null,
                            modifier = Modifier.testTag("mexerica-chat-connect-mcp-add")) {
                            Text(stringResource(R.string.mexerica_chat_connect_mcp_add))
                        }
                    }
                }
            }
            ChatConnectProblemText(progress.problem)
        }
    }
}

/**
 * The new server's name, https URL and up to ten headers. A header value is typed in a password field
 * without suggestions, and lives only in [draft], never in saved state.
 */
@Composable
private fun McpServerForm(draft: McpServerDraft, busy: Boolean, onCancel: () -> Unit, onSave: () -> Unit) {
    val plain = KeyboardOptions(capitalization = KeyboardCapitalization.None, autoCorrectEnabled = false)
    Text(stringResource(R.string.mexerica_chat_connect_mcp_new), style = MaterialTheme.typography.labelLarge)
    OutlinedTextField(draft.name, { draft.name = it.take(64) }, label = { Text(stringResource(R.string.mexerica_chat_connect_mcp_name)) },
        singleLine = true, keyboardOptions = plain, modifier = Modifier.fillMaxWidth())
    OutlinedTextField(draft.url, { draft.url = it.take(2048) }, label = { Text(stringResource(R.string.mexerica_chat_connect_mcp_url)) },
        singleLine = true, keyboardOptions = plain.copy(keyboardType = KeyboardType.Uri), modifier = Modifier.fillMaxWidth())
    Text(stringResource(R.string.mexerica_chat_connect_mcp_headers), style = MaterialTheme.typography.labelLarge)
    Text(stringResource(R.string.mexerica_chat_connect_mcp_headers_hint), style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant)
    draft.headers.forEach { header ->
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(header.name, { header.name = it.take(64) }, placeholder = { Text("Authorization") },
                label = { Text(stringResource(R.string.mexerica_chat_connect_mcp_header_name)) },
                singleLine = true, keyboardOptions = plain, modifier = Modifier.weight(2f))
            OutlinedTextField(header.value, { header.value = it.take(4096) },
                label = { Text(stringResource(R.string.mexerica_chat_connect_mcp_header_value)) },
                singleLine = true, visualTransformation = PasswordVisualTransformation(),
                keyboardOptions = plain.copy(keyboardType = KeyboardType.Password),
                modifier = Modifier.weight(3f).testTag("mexerica-chat-connect-mcp-header-value"))
        }
        TextButton({ draft.headers.remove(header) }) { Text(stringResource(R.string.mexerica_chat_connect_mcp_remove_header)) }
    }
    if (draft.headers.size < ChatConnectContract.MCP_HEADERS) {
        TextButton({ draft.headers.add(McpHeaderDraft()) }) { Text("+ " + stringResource(R.string.mexerica_chat_connect_mcp_add_header)) }
    }
    if (!draft.ready && draft.name.isNotBlank()) Text(stringResource(R.string.mexerica_chat_connect_mcp_missing),
        style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)) {
        OutlinedButton(onCancel) { Text(stringResource(R.string.mexerica_chat_connect_cancel)) }
        Button(onSave, enabled = !busy && draft.ready, modifier = Modifier.testTag("mexerica-chat-connect-mcp-save")) {
            Text(stringResource(R.string.mexerica_chat_connect_mcp_save))
        }
    }
}
