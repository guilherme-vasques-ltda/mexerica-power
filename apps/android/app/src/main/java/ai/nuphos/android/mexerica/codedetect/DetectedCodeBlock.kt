package ai.nuphos.android.mexerica.codedetect

import ai.nuphos.android.R
import ai.nuphos.android.ui.components.CodeBlockFrame
import ai.nuphos.android.ui.theme.IosText
import ai.nuphos.android.ui.theme.LocalMuted
import android.graphics.Typeface
import android.text.SpannableString
import android.text.Spanned
import android.text.style.ForegroundColorSpan
import android.text.style.LeadingMarginSpan
import android.util.TypedValue
import android.view.View
import android.widget.TextView
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView

private const val FOLDED_LINES = 10
private const val FOLDED_CHARS = 900
private const val COLORED_CHARS = 60_000
private const val OPEN_SHARE = 0.7f
private const val CODE_SP = 13f
private const val LINE_SP = 18f

/** The first lines of a long block, or null when it is short enough to show whole. */
internal fun firstLines(code: String): String? {
    var end = -1
    repeat(FOLDED_LINES) { if (it == 0 || end >= 0) end = code.indexOf('\n', end + 1) }
    // Two more lines cost less room than the button.
    val long = end >= 0 && code.indexOf('\n', end + 1).let { it >= 0 && code.indexOf('\n', it + 1) >= 0 }
    if (!long && code.length <= FOLDED_CHARS * 1.5) return null
    return code.take(minOf(if (end < 0) code.length else end, FOLDED_CHARS))
}

/** Code found in a message, in the chat's own code block: indented, in color and folded when long. */
@Composable
internal fun DetectedCodeBlock(source: String, language: String) {
    val shown = remember(source, language) { formatCode(language, source) }
    val start = remember(shown) { firstLines(shown) }
    var open by rememberSaveable { mutableStateOf(false) }
    CodeBlockFrame(shown, language) {
        CodeLines(if (start != null && !open) start else shown)
        if (start != null) Text(
            stringResource(if (open) R.string.mexerica_code_show_less else R.string.mexerica_code_show_all),
            style = IosText.footnote.copy(fontWeight = FontWeight.Medium),
            color = LocalMuted.current,
            modifier = Modifier.fillMaxWidth().clickable(role = Role.Button) { open = !open }
                .heightIn(min = 48.dp).wrapContentHeight(Alignment.CenterVertically)
                .padding(horizontal = 12.dp).testTag("detected-code-toggle"),
        )
    }
}

/**
 * A platform text, since a line that wraps goes on under its own indentation: Compose would need each line
 * to be a paragraph of its own, and copying a selection would then lose the line breaks.
 */
@Composable
private fun CodeLines(code: String) {
    val ink = MaterialTheme.colorScheme.onSurface.toArgb()
    val dark = MaterialTheme.colorScheme.background.luminance() < 0.5f
    val tallest = (LocalConfiguration.current.screenHeightDp * OPEN_SHARE).dp
    AndroidView(
        factory = { context ->
            TextView(context).apply {
                typeface = Typeface.MONOSPACE
                textDirection = View.TEXT_DIRECTION_LTR
                setTextIsSelectable(true)
            }
        },
        update = { view ->
            val look = Triple(code, ink, dark)
            if (view.tag != look) {
                view.tag = look
                view.setTextColor(ink)
                view.setTextSize(TypedValue.COMPLEX_UNIT_SP, CODE_SP)
                view.lineHeight = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, LINE_SP, view.resources.displayMetrics).toInt()
                view.text = if (code.length > COLORED_CHARS) code else drawn(code, view.paint.measureText(" "), dark)
            }
        },
        modifier = Modifier.fillMaxWidth().heightIn(max = tallest).verticalScroll(rememberScrollState())
            .padding(12.dp).testTag("detected-code"),
    )
}

internal fun drawn(code: String, space: Float, dark: Boolean): SpannableString {
    val text = SpannableString(code)
    val colors = if (dark) DARK else LIGHT
    for (match in TOKEN.findAll(code)) {
        val kind = (1..colors.size).first { match.groups[it] != null }
        text.setSpan(ForegroundColorSpan(colors[kind - 1]), match.range.first, match.range.last + 1, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
    }
    var at = 0
    while (at < code.length) {
        val end = code.indexOf('\n', at).let { if (it < 0) code.length else it + 1 }
        var indent = 0
        while (at + indent < end && code[at + indent] == ' ') indent++
        if (indent > 0) text.setSpan(LeadingMarginSpan.Standard(0, (indent * space).toInt()), at, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        at = end
    }
    return text
}

// Comments, names (a text before a colon), texts, numbers and common words, in the colors of the Desktop block.
private val TOKEN = Regex(
    """(//.*|/\*[\s\S]*?\*/|<!--[\s\S]*?-->)|("(?:[^"\\\n]|\\.)*+"(?=\s*:))|("(?:[^"\\\n]|\\.)*+"|'(?:[^'\\\n]|\\.)*+')|\b([0-9][0-9.]*)\b|\b(true|false|null|const|let|var|function|return|import|export|from|class|def|if|else|for|while|select|where|insert|into|values|update|set|create|table|join|on|and|or|order|group|by|limit)\b""",
    RegexOption.IGNORE_CASE,
)
private val DARK = listOf(0xFF8A9A9A, 0xFF7FDBCA, 0xFFC792EA, 0xFFF78C6C, 0xFF82AAFF).map { it.toInt() }
private val LIGHT = listOf(0xFF5F6870, 0xFF005CC5, 0xFF032F62, 0xFF005CC5, 0xFFC0303F).map { it.toInt() }
