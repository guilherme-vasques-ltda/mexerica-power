// Connect your AI on the phone: the cards OpenCode's sign-in offers on a computer
// (apps/runtime/image/mexerica/connect-ai-login.mjs), drawn with each card's mark and name. A
// card's own OpenCode runtime is the one added under the card's name.
package ai.nuphos.android.mexerica

import ai.nuphos.android.R
import ai.nuphos.android.data.AgentRuntime
import ai.nuphos.android.session.RuntimeSetupStore
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Power
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage

object ConnectAiCards {
    /**
     * [name] is null for "Other compatible AI", whose name is translated. [logo] is its mark in
     * assets/connect-ai-logos (sources in the Desktop's connect-ai/logos/ORIGEM.md).
     */
    data class Card(val id: String, val name: String?, val initial: Color? = null, val logo: String? = null)

    const val PREFIX = "mexerica-card:"
    val cards = listOf(
        Card("maritaca", "Maritaca AI", logo = "maritaca.svg"),
        Card("fireworks", "Fireworks", logo = "fireworks.svg"),
        Card("kimi", "Kimi"),
        Card("glm", "GLM", logo = "glm.svg"),
        Card("openrouter", "OpenRouter"),
        Card("other", null),
    )

    /** The card a sign-in option stands for. */
    fun option(value: String): Card? = cards.firstOrNull { PREFIX + it.id == value }

    fun name(card: Card, otherName: String) = card.name ?: otherName

    /** The card an OpenCode runtime was added for: it carries the card's name, maybe numbered. */
    fun ofRuntime(provider: String?, label: String?, otherName: String): Card? {
        if (provider != "opencode") return null
        val text = label?.trim() ?: return null
        return cards.firstOrNull {
            val name = name(it, otherName)
            text == name || Regex("^${Regex.escape(name)} \\d+$").matches(text)
        }
    }

    /** The option a card's own runtime answers by itself, when the sign-in offers it. */
    fun answer(card: Card?, options: List<String>): String? = card?.let { PREFIX + it.id }?.takeIf { it in options }
}

@Composable
fun connectAiOtherName() = stringResource(R.string.connect_ai_other)

@Composable
fun connectAiCardOf(runtime: AgentRuntime?): ConnectAiCards.Card? =
    ConnectAiCards.ofRuntime(runtime?.provider, runtime?.local?.agentLabel ?: runtime?.label, connectAiOtherName())

/** A card's mark, else its initial in a color. */
@Composable
fun ConnectAiMark(card: ConnectAiCards.Card, size: Dp) {
    val shape = RoundedCornerShape(size / 4)
    when {
        card.initial != null -> Box(Modifier.size(size).clip(shape).background(card.initial), contentAlignment = Alignment.Center) {
            Text(card.name!!.take(1), color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = (size.value * 0.5f).sp)
        }
        card.id == "other" -> Box(Modifier.size(size).clip(shape).background(MaterialTheme.colorScheme.surfaceVariant), contentAlignment = Alignment.Center) {
            Icon(Icons.Outlined.Power, null, Modifier.size(size * 0.6f), tint = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        else -> Box(Modifier.size(size).clip(shape).background(Color.White), contentAlignment = Alignment.Center) {
            val inset = Modifier.padding(size / 8).size(size * 0.75f)
            if (card.logo != null) AsyncImage(model = "file:///android_asset/connect-ai-logos/${card.logo}",
                imageLoader = ai.nuphos.android.ui.components.agentImageLoader(), contentDescription = null, modifier = inset)
            else Image(if (card.id == "kimi") KIMI else OPENROUTER, null, inset)
        }
    }
}

/** A runtime's mark: its card's for a card's runtime, else the agent's own. */
@Composable
fun RuntimeOrCardMark(runtime: AgentRuntime?, provider: String?, size: Dp) {
    val card = connectAiCardOf(runtime)
    if (card != null) ConnectAiMark(card, size) else ai.nuphos.android.ui.components.RuntimeMark(provider, size)
}

private fun mark(width: Float, height: Float, vararg paths: Pair<String, Color>) =
    ImageVector.Builder(defaultWidth = width.dp, defaultHeight = height.dp, viewportWidth = width, viewportHeight = height).apply {
        paths.forEach { (d, color) -> addPath(PathParser().parsePathString(d).toNodes(), fill = SolidColor(color)) }
    }.build()

// OpenRouter's glyph in Grape, as its brand page publishes it (see the Desktop's logos/ORIGEM.md).
private val OPENROUTER = mark(1024f, 730f, "M795.893 0C915.776 0 1012.95 97.9963 1012.95 218.88C1012.95 339.764 915.776 437.76 795.893 437.76L1011.2 654.869C1038.55 682.447 1019.18 729.6 980.504 729.6H361.77C161.97 729.6 0 566.273 0 364.8C0 163.327 161.97 0 361.77 0L795.893 0ZM361.77 145.92C241.89 145.92 144.708 243.916 144.708 364.8C144.708 485.684 241.89 583.68 361.77 583.68C481.649 583.68 578.831 485.684 578.831 364.8C578.831 243.916 481.649 145.92 361.77 145.92Z" to Color(0xFF7624F4))

// Kimi's "K only" mark for light backgrounds, as its brand guide publishes it.
private val KIMI = mark(24f, 25f,
    "M21.7202 0.939941C22.9502 0.939941 23.9502 1.93994 23.9502 3.16994C23.9502 4.39994 22.9502 5.39994 21.7202 5.39994H19.7502C19.6002 5.39994 19.4902 5.27994 19.4902 5.13994V3.16994C19.4902 1.93994 20.4902 0.939941 21.7202 0.939941Z" to Color(0xFF1783FF),
    "M9.39 13.9501L17.82 5.59012C17.98 5.43012 17.89 5.12012 17.68 5.12012H13.14C13.14 5.12012 13.04 5.14012 13 5.18012L3.92 14.1901C3.78 14.3301 3.57 14.2101 3.57 13.9801V5.39012C3.57 5.24012 3.47 5.12012 3.35 5.12012H0.219999C0.0999993 5.12012 0 5.24012 0 5.39012V23.9201C0 24.0701 0.0999993 24.1901 0.219999 24.1901H3.35C3.47 24.1901 3.57 24.0701 3.57 23.9201V20.1401C3.57 20.0601 3.6 19.9801 3.65 19.9301L6.47 17.1401C6.54 17.0701 6.63 17.0601 6.71 17.1101L14.24 22.6501C15.47 23.4801 16.85 23.9901 18.25 24.1401C18.37 24.1501 18.48 24.0301 18.48 23.8701V20.3101C18.48 20.1701 18.4 20.0601 18.29 20.0501C17.47 19.9201 16.66 19.6001 15.94 19.1101L9.42 14.3901C9.28 14.3001 9.27 14.0701 9.39 13.9501Z" to Color.Black)

/**
 * A card's own runtime answers its card by itself, when its sign-in offers it and the attempt
 * shown is that runtime's own; [submit] sends the answer once per attempt.
 */
@Composable
fun ConnectAiAutoAnswer(store: RuntimeSetupStore, attemptId: String, options: List<String>, submit: (String) -> Unit) {
    val runtime = store.signInRuntime
    val answer = ConnectAiCards.answer(connectAiCardOf(runtime), options)
        ?.takeIf { runtime != null && store.selection.loginRuntimeId == runtime.id } ?: return
    androidx.compose.runtime.LaunchedEffect(attemptId, answer) { submit(answer) }
}

/** A sign-in choice: a card shows its mark and name, any other option its label as it came. */
@Composable
fun SignInOptionLabel(value: String, label: String, hint: String?) {
    val card = ConnectAiCards.option(value)
    androidx.compose.foundation.layout.Row(verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(12.dp)) {
        if (card != null) ConnectAiMark(card, 24.dp)
        androidx.compose.foundation.layout.Column {
            Text(card?.let { ConnectAiCards.name(it, connectAiOtherName()) } ?: label)
            hint?.let { Text(signInOptionHint(it), style = MaterialTheme.typography.bodySmall) }
        }
    }
}

/** The fixed English note a runtime puts beside a sign-in option, in the person's language. */
@Composable
private fun signInOptionHint(hint: String): String = when (hint) {
    "API key" -> stringResource(R.string.connectors_field_api_key)
    "Account" -> stringResource(R.string.account)
    else -> hint
}

/** What kind of runtime this is, as a list shows it: a card's runtime is its card, not OpenCode. */
@Composable
fun runtimeKindName(runtime: AgentRuntime?, providerName: String): String =
    connectAiCardOf(runtime)?.let { ConnectAiCards.name(it, connectAiOtherName()) } ?: providerName
