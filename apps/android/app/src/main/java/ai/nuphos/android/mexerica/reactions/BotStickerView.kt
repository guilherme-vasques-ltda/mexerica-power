package ai.nuphos.android.mexerica.reactions

import androidx.compose.foundation.layout.size
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage

/** The bot's sticker under its reply; its emoji when the image cannot be read. */
@Composable
fun BotStickerView(sticker: BotSticker) {
    var failed by remember(sticker) { mutableStateOf(false) }
    if (failed) Text(sticker.emoji, style = MaterialTheme.typography.headlineLarge)
    else AsyncImage(model = sticker.asset, contentDescription = sticker.emoji, contentScale = ContentScale.Fit,
        onError = { failed = true }, modifier = Modifier.size(128.dp))
}
