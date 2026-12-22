package ai.nuphos.android.ui.profile

import ai.nuphos.android.R
import ai.nuphos.android.data.AgentRuntimeApi
import ai.nuphos.android.data.RuntimeDevice
import ai.nuphos.android.data.RuntimeHttpFailure
import ai.nuphos.android.mexerica.computeraccess.StopBots
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** What the bot may do on each managed computer without asking (MEP-393). Off by default. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun ComputerAccessSheet(token: String, teamId: String,
    runtime: AgentRuntimeApi = remember(token, teamId) { AgentRuntimeApi(token, teamId) }, onDismiss: () -> Unit) {
    val scope = rememberCoroutineScope()
    var computers by remember(runtime) { mutableStateOf<List<RuntimeDevice>>(emptyList()) }
    var saving by remember(runtime) { mutableStateOf(false) }
    var loading by remember(runtime) { mutableStateOf(true) }
    var failed by remember(runtime) { mutableStateOf(false) }
    var loaded by remember(runtime) { mutableStateOf(false) }
    var retry by remember(runtime) { mutableIntStateOf(0) }
    var stopFailure by remember(runtime) { mutableStateOf<Pair<String, Int>?>(null) }

    LaunchedEffect(runtime, retry) {
        loading = true
        failed = false
        try {
            computers = runtime.devices(metrics = false)
                .filter { it.canManage && it.box == null }
                .sortedBy { it.label.lowercase() }
            loaded = true
        } catch (error: CancellationException) {
            throw error
        } catch (_: Exception) {
            failed = true
            loaded = false
        } finally {
            loading = false
        }
    }

    fun value(device: RuntimeDevice, kind: String): Boolean = when (kind) {
        "screen" -> device.computerAccess?.screen == true
        "apps" -> device.computerAccess?.apps == true
        else -> device.computerAccess?.terminal == true
    }

    fun save(device: RuntimeDevice, kind: String, enabled: Boolean) {
        saving = true
        scope.launch {
            try {
                runtime.setComputerAccess(device.id, kind, enabled)
                computers = runtime.devices(metrics = false).filter { it.canManage && it.box == null }
            } catch (error: CancellationException) {
                throw error
            } catch (_: Exception) {
                failed = true
            } finally {
                saving = false
            }
        }
    }

    // Mexerica (MEP-1145): the list shows a computer paused only once the computer itself says so.
    fun stopBots(device: RuntimeDevice) {
        saving = true
        stopFailure = null
        scope.launch {
            try {
                try {
                    runtime.pauseComputer(device.id)
                } catch (error: CancellationException) {
                    throw error
                } catch (error: Exception) {
                    stopFailure = device.id to if ((error as? RuntimeHttpFailure)?.errorCode == "runtime_offline")
                        R.string.mx_server_error_runtime_offline else R.string.mexerica_stop_bots_failed
                    return@launch
                }
                for (attempt in 1..3) {
                    computers = runtime.devices(metrics = false).filter { it.canManage && it.box == null }
                    if (computers.firstOrNull { it.id == device.id }?.computerPaused != false) break
                    delay(1_000)
                }
            } catch (error: CancellationException) {
                throw error
            } catch (_: Exception) {
                failed = true
            } finally {
                saving = false
            }
        }
    }

    PushedPage(stringResource(R.string.computer_access_title), onDismiss) {
        Column(
            Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Text(stringResource(R.string.computer_access_intro_title), style = MaterialTheme.typography.titleMedium)
            Text(stringResource(R.string.computer_access_intro))
            when {
                loading -> CircularProgressIndicator()
                failed && !loaded -> Text(stringResource(R.string.computer_access_load_failed))
                loaded && computers.isEmpty() -> Text(stringResource(R.string.computer_access_empty))
            }
            computers.forEach { computer ->
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(computer.label, style = MaterialTheme.typography.titleSmall)
                    Text(stringResource(if (computer.online) R.string.computer_notifications_online
                        else R.string.computer_notifications_offline))
                    listOf(
                        Triple("screen", R.string.computer_access_screen, R.string.computer_access_screen_body),
                        Triple("apps", R.string.computer_access_apps, R.string.computer_access_apps_body),
                        Triple("terminal", R.string.computer_access_terminal, R.string.computer_access_terminal_body),
                    ).forEach { (kind, title, body) ->
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(stringResource(title))
                                Text(stringResource(body), style = MaterialTheme.typography.bodySmall)
                            }
                            Switch(
                                checked = value(computer, kind),
                                enabled = loaded && !loading && !saving && computer.online,
                                modifier = Modifier.testTag("computer-access.${computer.id}.$kind"),
                                onCheckedChange = { enabled -> save(computer, kind, enabled) },
                            )
                        }
                    }
                    StopBots(computer, enabled = loaded && !loading && !saving && computer.online) { stopBots(computer) }
                    stopFailure?.takeIf { it.first == computer.id }?.let {
                        Text(stringResource(it.second), color = MaterialTheme.colorScheme.error)
                    }
                }
            }
            Text(stringResource(R.string.computer_access_help))
            if (failed) {
                TextButton(enabled = !saving, onClick = { retry++ }) {
                    Text(stringResource(R.string.try_again), color = MaterialTheme.colorScheme.error)
                }
            }
        }
    }
}
