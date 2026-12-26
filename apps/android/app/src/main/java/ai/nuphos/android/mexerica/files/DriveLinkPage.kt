package ai.nuphos.android.mexerica.files

import ai.nuphos.android.R
import ai.nuphos.android.ui.profile.PushedPage
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException

/** The tapped or received Drive link, over whatever is on screen. */
@Composable
fun DriveLinkHost(token: String, userId: String) {
    val links = (LocalContext.current.applicationContext as ai.nuphos.android.NuphosApplication).driveLinks
    val link = links.value.collectAsState().value ?: return
    key(link, token) {
        DriveLinkPage(link, userId, { BotStorageApi.capabilities(token) },
            { scope -> BotStorageApi(token, link.teamId, "", drive = scope) }, links::clear)
    }
}

/** Asks the server, with this person's sign-in, for what the link names; anything it will not give is "Not available". */
internal suspend fun openDriveLink(destination: DriveDestination, apiFor: (DriveScope) -> BotStorageApi): DriveStart = when (destination) {
    is DriveDestination.Document -> {
        val scope = apiFor(DriveScope.PERSONAL).document(destination.id).entry.scope
        val known = DriveScope.entries.firstOrNull { it.id == scope } ?: DriveScope.PERSONAL
        DriveStart(known, document = destination.id)
    }
    is DriveDestination.Folder -> {
        apiFor(destination.scope).list(destination.folder)
        DriveStart(destination.scope, destination.folder)
    }
    is DriveDestination.File -> {
        val api = apiFor(destination.scope)
        val file = destination.folder?.let { folder -> api.list(folder).files.first { it.id == destination.id } } ?: api.file(destination.id)
        DriveStart(destination.scope, file.folder, file = file)
    }
}

@Composable
internal fun DriveLinkPage(
    link: DriveLink, userId: String, capabilities: suspend () -> StorageCapabilities, apiFor: (DriveScope) -> BotStorageApi,
    onClose: () -> Unit,
) {
    var attempt by remember { mutableIntStateOf(0) }
    var offered by remember { mutableStateOf(StorageCapabilities.NONE) }
    var answer by remember { mutableStateOf<Result<DriveStart>?>(null) }
    var home by remember { mutableStateOf(false) }
    LaunchedEffect(attempt) {
        answer = null
        answer = try {
            offered = capabilities()
            check(offered.drive)
            Result.success(openDriveLink(checkNotNull(link.destination(userId)), apiFor))
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failure: Exception) {
            Result.failure(failure)
        }
    }
    val arrived = answer?.getOrNull()
    if (home || arrived != null) {
        DrivePage(apiFor, userId, offered, arrived, onClose)
        return
    }
    PushedPage(title = stringResource(R.string.mexerica_drive_title), onBack = onClose, titleTag = "mexerica-drive-title") {
        Column(Modifier.padding(16.dp).testTag("mexerica-drive-link"), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (answer == null) CircularProgressIndicator()
            else {
                Text(stringResource(R.string.mexerica_files_not_available))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(onClick = { attempt++ }, modifier = Modifier.testTag("mexerica-drive-link-retry")) {
                        Text(stringResource(R.string.shell_retry))
                    }
                    TextButton(onClick = { home = true }, modifier = Modifier.testTag("mexerica-drive-link-home")) {
                        Text(stringResource(R.string.mexerica_drive_title))
                    }
                }
            }
        }
    }
}
