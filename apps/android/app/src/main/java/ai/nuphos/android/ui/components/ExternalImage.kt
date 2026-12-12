package ai.nuphos.android.ui.components

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.ExternalImagePolicy
import ai.nuphos.android.mexerica.OriginHostGuard
import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.mutableStateSetOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextMeasurer
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.dp
import coil3.compose.rememberAsyncImagePainter
import coil3.network.NetworkHeaders
import coil3.network.httpHeaders
import coil3.request.ImageRequest
import coil3.size.Size as CoilSize
import com.mikepenz.markdown.coil3.Coil3ImageTransformerImpl
import com.mikepenz.markdown.model.ImageData
import com.mikepenz.markdown.model.ImageTransformer

/** The external images the person tapped to load, for as long as the app runs. */
internal object ExternalImageApprovals {
    private val approved = mutableStateSetOf<String>()

    fun approve(url: String) { approved += url }

    /** Whether [url] may be fetched now: it loads on its own or the person asked for it. */
    fun loads(url: String): Boolean = ExternalImagePolicy.autoLoads(url) || url in approved
}

/** A message image's request: its redirects stay where [ExternalImagePolicy] allows, however it was reached. */
internal fun messageImageRequest(context: Context, url: String): ImageRequest =
    ImageRequest.Builder(context)
        .data(url)
        .size(CoilSize.ORIGINAL)
        .httpHeaders(NetworkHeaders.Builder().set(OriginHostGuard.MESSAGE_IMAGE_HEADER, "1").build())
        .build()

private val CARD_SHAPE = RoundedCornerShape(12.dp)
private val CARD_MIN_HEIGHT = 80.dp

/** An external image that has not been loaded: names its domain and loads on a tap. */
@Composable
internal fun ExternalImageCard(url: String, onLoad: () -> Unit) {
    val label = stringResource(R.string.mexerica_external_image_tap, ExternalImagePolicy.cardHost(url).orEmpty())
    Text(
        text = label,
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        textAlign = TextAlign.Center,
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = CARD_MIN_HEIGHT)
            .clip(CARD_SHAPE)
            .background(MaterialTheme.colorScheme.surfaceVariant)
            .clickable(role = Role.Button, onClickLabel = label, onClick = onLoad)
            .padding(16.dp)
            .testTag("markdown-image-external"),
    )
}

/**
 * Loads an image only when [ExternalImageApprovals.loads] says so (as the library's Coil transformer does, with [messageImageRequest]). Any other https address, found by the
 * renderer in a list, a quote or a reference link, shows the same card as a separate image; the rest shows nothing.
 */
internal object GatedImageTransformer : ImageTransformer {
    @Composable
    override fun transform(link: String): ImageData? {
        if (ExternalImageApprovals.loads(link)) return ImageData(rememberAsyncImagePainter(model = messageImageRequest(LocalContext.current, link)))
        val host = ExternalImagePolicy.cardHost(link) ?: return null
        val label = stringResource(R.string.mexerica_external_image_tap, host)
        val measurer = rememberTextMeasurer()
        val style = MaterialTheme.typography.bodyMedium
        val fill = MaterialTheme.colorScheme.surfaceVariant
        val ink = MaterialTheme.colorScheme.onSurfaceVariant
        val painter = remember(label, measurer, style, fill, ink) { CardPainter(label, measurer, style.copy(color = ink, textAlign = TextAlign.Center), fill) }
        return ImageData(
            painter = painter,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = CARD_MIN_HEIGHT)
                .clip(CARD_SHAPE)
                .border(1.dp, fill, CARD_SHAPE)
                .clickable(role = Role.Button, onClickLabel = label) { ExternalImageApprovals.approve(link) }
                .testTag("markdown-image-external"),
            contentDescription = label,
            alignment = Alignment.Center,
        )
    }

    @Composable
    override fun intrinsicSize(painter: Painter): Size =
        if (painter is CardPainter) Size.Unspecified else Coil3ImageTransformerImpl.intrinsicSize(painter)
}

private class CardPainter(
    private val text: String,
    private val measurer: TextMeasurer,
    private val style: TextStyle,
    private val fill: Color,
) : Painter() {
    override val intrinsicSize: Size = Size.Unspecified

    override fun DrawScope.onDraw() {
        drawRect(fill)
        val inset = 16.dp.toPx()
        val width = (size.width - 2 * inset).toInt().coerceAtLeast(0)
        val layout = measurer.measure(text, style, TextOverflow.Ellipsis, constraints = Constraints(maxWidth = width))
        drawText(layout, topLeft = Offset((size.width - layout.size.width) / 2f, (size.height - layout.size.height) / 2f))
    }
}
