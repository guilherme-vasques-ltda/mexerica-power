package ai.nuphos.android.mexerica.moderation

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.files.BotStorageApi
import ai.nuphos.android.ui.LocalAuthSession
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

internal val LocalModeration = staticCompositionLocalOf<ModerationState?> { null }

internal class ModerationState(
    private val api: ModerationApi?,
    private val teamId: String?,
    private val directId: String?,
    private val scope: CoroutineScope,
) {
    var features by mutableStateOf(ModerationFeatures())
        private set
    var direct by mutableStateOf<DirectBlock?>(null)
        private set
    var target by mutableStateOf<ReportTarget?>(null)
        private set
    var block by mutableStateOf<Boolean?>(null)
        private set
    var busy by mutableStateOf(false)
        private set
    var received by mutableStateOf(false)
        private set
    var error by mutableStateOf<Int?>(null)
        private set

    suspend fun load() {
        if (api == null) return
        try {
            features = api.features()
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            return
        }
        if (features.blocks && teamId != null && directId != null) {
            try {
                direct = api.direct(teamId, directId)
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                direct = null
            }
        }
    }

    fun report(value: ReportTarget) {
        if (!features.reports || (value is ReportTarget.Page && !features.pages)) return
        error = null
        target = value
    }

    fun askBlock() {
        error = null
        block = direct?.let { !it.blocked }
    }

    fun close() {
        if (busy) return
        target = null
        block = null
        received = false
        error = null
    }

    fun send(value: ReportTarget, reason: String) {
        if (api == null || reason.isBlank() || reason.length > 240) return
        if (value is ReportTarget.Page && !publicPageLink(value.url)) return
        run {
            api.report(teamId, value, reason.trim())
            target = null
            received = true
        }
    }

    fun changeBlock(value: Boolean) {
        if (api == null || teamId == null || directId == null) return
        run {
            direct = api.direct(teamId, directId, value)
            block = null
        }
    }

    private fun run(action: suspend () -> Unit) {
        if (busy) return
        busy = true
        error = null
        scope.launch {
            try {
                action()
            } catch (e: CancellationException) {
                throw e
            } catch (e: BotStorageApi.Failed) {
                error = when (e.status) {
                    404 -> R.string.moderation_unavailable
                    429 -> R.string.moderation_rate_limit
                    else -> R.string.moderation_failed
                }
            } catch (_: Exception) {
                error = R.string.moderation_failed
            } finally {
                busy = false
            }
        }
    }
}

@Composable
internal fun rememberModeration(teamId: String? = null, directId: String? = null): ModerationState {
    val auth = LocalAuthSession.current
    val token = auth.token
    val api = remember(token, auth.generation) { token?.let { ModerationApi(it) } }
    return rememberModeration(api, teamId, directId)
}

@Composable
internal fun rememberModeration(api: ModerationApi?, teamId: String? = null, directId: String? = null): ModerationState {
    val scope = rememberCoroutineScope()
    val state = remember(api, teamId, directId, scope) {
        ModerationState(api, teamId, directId, scope)
    }
    LaunchedEffect(state) { state.load() }
    return state
}

@Composable
internal fun ModerationDialogs(state: ModerationState) {
    state.target?.let { target -> ReportDialog(state, target) }
    state.block?.let { block ->
        val action = stringResource(if (block) R.string.moderation_block else R.string.moderation_unblock)
        AlertDialog(
            onDismissRequest = state::close,
            title = { Text(action) },
            text = { Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(stringResource(if (block) R.string.moderation_block_info else R.string.moderation_unblock_info))
                ReportError(state.error)
            } },
            dismissButton = { TextButton(onClick = state::close, enabled = !state.busy) { Text(stringResource(R.string.cancel)) } },
            confirmButton = { Button(onClick = { state.changeBlock(block) }, enabled = !state.busy) { Text(action) } },
        )
    }
    if (state.received) AlertDialog(
        onDismissRequest = state::close,
        title = { Text(stringResource(R.string.moderation_received)) },
        confirmButton = { TextButton(onClick = state::close) { Text(stringResource(R.string.moderation_close)) } },
    )
}

@Composable
private fun ReportDialog(state: ModerationState, target: ReportTarget) {
    var reason by remember(target) { mutableStateOf("") }
    var url by remember(target) { mutableStateOf((target as? ReportTarget.Page)?.url.orEmpty()) }
    val title = when (target) {
        is ReportTarget.Message -> R.string.moderation_report_message
        is ReportTarget.Member -> R.string.moderation_report_member
        is ReportTarget.Page -> R.string.moderation_report_page
    }
    val disclosure = when (target) {
        is ReportTarget.Message -> R.string.moderation_message_info
        is ReportTarget.Member -> R.string.moderation_member_info
        is ReportTarget.Page -> R.string.moderation_page_info
    }
    val validLink = target !is ReportTarget.Page || publicPageLink(url)
    AlertDialog(
        onDismissRequest = state::close,
        title = { Text(stringResource(title)) },
        text = { Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(stringResource(disclosure))
            if (target is ReportTarget.Page) OutlinedTextField(
                value = url,
                onValueChange = { url = it.take(100) },
                label = { Text(stringResource(R.string.moderation_page_link)) },
                singleLine = true,
                enabled = !state.busy && target.url.isEmpty(),
                modifier = Modifier.fillMaxWidth().testTag("moderation-page-link"),
            )
            OutlinedTextField(
                value = reason,
                onValueChange = { reason = it.take(240) },
                label = { Text(stringResource(R.string.moderation_reason)) },
                enabled = !state.busy,
                minLines = 2,
                maxLines = 4,
                modifier = Modifier.fillMaxWidth().testTag("moderation-reason"),
            )
            ReportError(state.error)
        } },
        dismissButton = { TextButton(onClick = state::close, enabled = !state.busy) { Text(stringResource(R.string.cancel)) } },
        confirmButton = { Button(
            onClick = { state.send(if (target is ReportTarget.Page) ReportTarget.Page(url.trim()) else target, reason) },
            enabled = !state.busy && reason.isNotBlank() && validLink,
            modifier = Modifier.testTag("moderation-submit"),
        ) { Text(stringResource(R.string.moderation_send)) } },
    )
}

@Composable
private fun ReportError(error: Int?) {
    error?.let { Text(stringResource(it), color = MaterialTheme.colorScheme.error) }
}
