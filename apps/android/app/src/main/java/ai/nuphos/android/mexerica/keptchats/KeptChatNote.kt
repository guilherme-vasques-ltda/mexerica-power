package ai.nuphos.android.mexerica.keptchats

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import ai.nuphos.android.R
import ai.nuphos.android.ui.theme.LocalMuted

/** Over the composer of a chat shown from this device while it cannot be read: what is missing there. */
@Composable
internal fun KeptChatNote(shown: Boolean) {
    if (shown) Text(
        stringResource(R.string.mexerica_kept_words_only),
        Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp).testTag("kept-chat-note"),
        color = LocalMuted.current, style = MaterialTheme.typography.labelMedium, textAlign = TextAlign.Center,
    )
}
