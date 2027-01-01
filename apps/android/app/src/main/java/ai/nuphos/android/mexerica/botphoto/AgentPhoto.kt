package ai.nuphos.android.mexerica.botphoto

import ai.nuphos.android.R
import ai.nuphos.android.ui.components.BotPhotoPreview
import ai.nuphos.android.ui.profile.avatarJpeg
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
internal fun AgentPhoto(
    face: String, url: String?, tint: String, saving: Boolean, uploading: Boolean,
    busy: (Boolean) -> Unit, upload: suspend (ByteArray) -> String, saved: (String) -> Unit,
) {
    val context = LocalContext.current
    val unreadable = stringResource(R.string.profile_edit_image_unreadable)
    val failed = stringResource(R.string.profile_edit_photo_failed)
    val scope = rememberCoroutineScope()
    var error by remember { mutableStateOf<String?>(null) }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null && !saving && !uploading) {
            busy(true)
            error = null
            scope.launch {
                try {
                    val image = withContext(Dispatchers.IO) { avatarJpeg(context, uri) }
                    if (image == null) error = unreadable
                    else saved(upload(image))
                } catch (e: CancellationException) {
                    throw e
                } catch (_: Exception) {
                    error = failed
                } finally {
                    busy(false)
                }
            }
        }
    }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        BotPhotoPreview(face, url, tint, 56.dp, Modifier.testTag("edit-bot-photo-preview"))
        OutlinedButton(
            onClick = { picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) },
            enabled = !saving && !uploading,
            modifier = Modifier.weight(1f).testTag("edit-bot-photo"),
        ) {
            Text(stringResource(if (url == null) R.string.profile_edit_choose_photo else R.string.profile_edit_change_photo))
        }
        if (uploading) CircularProgressIndicator(Modifier.size(24.dp))
    }
    error?.let { Text(it, Modifier.testTag("edit-bot-photo-error"), color = MaterialTheme.colorScheme.error) }
}
