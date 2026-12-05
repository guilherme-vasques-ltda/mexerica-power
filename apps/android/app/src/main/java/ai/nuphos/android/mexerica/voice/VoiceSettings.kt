package ai.nuphos.android.mexerica.voice

import ai.nuphos.android.R
import ai.nuphos.android.ui.LocalAuthSession
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource

/** Settings -> Voice, shown only when the server offers voice. */
@Composable
fun MexericaVoiceSettings() {
    val token = LocalAuthSession.current.token
    var voice by remember(token) { mutableStateOf<VoiceCapabilities?>(null) }
    LaunchedEffect(token) {
        voice = token?.let { runCatching { VoiceApi(it).capabilities() }.getOrNull() }
    }
    val offer = voice ?: return
    Text(stringResource(R.string.mexerica_voice_title), style = MaterialTheme.typography.titleSmall,
        modifier = Modifier.testTag("mexerica-voice-settings"))
    Text(stringResource(R.string.mexerica_voice_privacy))
    Text(stringResource(R.string.mexerica_voice_limits, maxOf(1, offer.maxCallSeconds / 60), offer.silenceSeconds),
        style = MaterialTheme.typography.bodySmall)
}
