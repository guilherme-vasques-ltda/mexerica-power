package ai.nuphos.android.mexerica.deviceapps

import ai.nuphos.android.R
import ai.nuphos.android.data.NuphosApi
import ai.nuphos.android.ui.LocalAuthSession
import ai.nuphos.android.ui.profile.PushedPage
import ai.nuphos.android.ui.theme.IosColor
import ai.nuphos.android.ui.theme.IosText
import ai.nuphos.android.ui.theme.LocalMuted
import android.icu.text.ListFormatter
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException

sealed interface AccountDevicesLoad {
    data object Loading : AccountDevicesLoad
    data object Failed : AccountDevicesLoad
    data class Ready(val devices: List<AccountDevice>) : AccountDevicesLoad
}

/** Whether this server has the list; false until it says so, and on any failure. */
@Composable
fun rememberAccountDevicesOffered(token: String?, teamId: String?): Boolean =
    produceState(false, token, teamId) {
        value = false
        if (token == null || teamId.isNullOrBlank()) return@produceState
        value = try {
            AccountDevicesApi(token).offered()
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            false
        }
    }.value

/** Account → Device apps: the person's devices and what each can connect. Nothing is changed here. */
@Composable
fun AccountDevicesPage(token: String, teamId: String, onDismiss: () -> Unit) {
    val auth = LocalAuthSession.current
    var load by remember(token, teamId) { mutableStateOf<AccountDevicesLoad>(AccountDevicesLoad.Loading) }
    var attempt by remember(token, teamId) { mutableIntStateOf(0) }
    LaunchedEffect(token, teamId, attempt) {
        load = AccountDevicesLoad.Loading
        load = try {
            AccountDevicesLoad.Ready(AccountDevicesApi(token).list(teamId))
        } catch (e: CancellationException) {
            throw e
        } catch (e: NuphosApi.Failure.Unauthorized) {
            if (auth.token == token) { onDismiss(); auth.signOut(e.message) }
            AccountDevicesLoad.Failed
        } catch (_: Exception) {
            AccountDevicesLoad.Failed
        }
    }
    PushedPage(stringResource(R.string.mexerica_device_apps_title), onDismiss) {
        AccountDevicesContent(load) { attempt++ }
    }
}

@Composable
internal fun AccountDevicesContent(load: AccountDevicesLoad, onReload: () -> Unit) {
    Column(
        Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 20.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Surface(shape = RoundedCornerShape(26.dp), color = MaterialTheme.colorScheme.surface) {
            Column(Modifier.fillMaxWidth()) {
                when (load) {
                    AccountDevicesLoad.Loading -> Box(Modifier.fillMaxWidth().heightIn(min = 52.dp), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator(Modifier.size(20.dp).testTag("account-devices-loading"), strokeWidth = 2.dp)
                    }
                    AccountDevicesLoad.Failed -> Message(stringResource(R.string.mexerica_device_apps_load_failed))
                    is AccountDevicesLoad.Ready -> {
                        if (load.devices.isEmpty()) Message(stringResource(R.string.mexerica_device_apps_none))
                        load.devices.forEachIndexed { index, device ->
                            if (index > 0) HorizontalDivider(Modifier.padding(horizontal = 20.dp), thickness = 0.5.dp, color = IosColor.separator)
                            DeviceRow(device)
                        }
                    }
                }
            }
        }
        Text(stringResource(R.string.mexerica_device_apps_private), Modifier.padding(horizontal = 20.dp),
            style = IosText.footnote, color = LocalMuted.current)
        if (load != AccountDevicesLoad.Loading) {
            TextButton(onClick = onReload, Modifier.padding(horizontal = 8.dp)) {
                Text(stringResource(if (load == AccountDevicesLoad.Failed) R.string.profile_retry else R.string.agent_refresh), color = IosColor.link)
            }
        }
    }
}

@Composable
private fun Message(text: String) =
    Text(text, Modifier.padding(horizontal = 20.dp, vertical = 15.dp), style = IosText.body, color = MaterialTheme.colorScheme.onSurface)

@Composable
private fun DeviceRow(device: AccountDevice) {
    val state = when {
        device.current -> stringResource(R.string.profile_devices_this_device)
        device.online == true -> stringResource(R.string.computer_notifications_online)
        device.online == false -> stringResource(R.string.computer_notifications_offline)
        else -> null
    }
    Column(
        Modifier.fillMaxWidth().semantics(mergeDescendants = true) {}.padding(horizontal = 20.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(device.name, Modifier.weight(1f), style = IosText.body, color = MaterialTheme.colorScheme.onSurface)
            if (state != null) Text(state, style = IosText.footnote, color = LocalMuted.current)
        }
        Text(connects(device.apps), style = IosText.footnote, color = LocalMuted.current)
    }
}

@Composable
private fun connects(apps: List<String>?): String {
    if (apps == null) return stringResource(R.string.mexerica_device_apps_not_verified)
    if (apps.isEmpty()) return stringResource(R.string.mexerica_device_apps_no_apps)
    val names = apps.map {
        stringResource(when (it) {
            "calendar" -> R.string.mexerica_device_apps_calendar
            "reminders" -> R.string.mexerica_device_apps_reminders
            "notes" -> R.string.mexerica_device_apps_notes
            "contacts" -> R.string.mexerica_device_apps_contacts
            "health" -> R.string.mexerica_device_apps_health
            else -> R.string.mexerica_device_apps_location
        })
    }
    return stringResource(R.string.mexerica_device_apps_can_connect, ListFormatter.getInstance(LocalConfiguration.current.locales[0]).format(names))
}
