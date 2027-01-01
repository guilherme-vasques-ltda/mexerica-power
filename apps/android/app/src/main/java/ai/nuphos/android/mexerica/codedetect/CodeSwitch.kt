package ai.nuphos.android.mexerica.codedetect

import ai.nuphos.android.R
import ai.nuphos.android.ui.components.CodeBlockFrame
import ai.nuphos.android.ui.components.LocalMarkdownStreaming
import ai.nuphos.android.ui.components.MarkdownText
import ai.nuphos.android.ui.components.OutsideSelection
import ai.nuphos.android.ui.theme.IosText
import ai.nuphos.android.ui.theme.LocalMuted
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Inside a block's own view every block is only code: it neither runs nor switches again. */
internal val LocalInsideCodeView = compositionLocalOf { false }

private const val AT_ONCE = 10_000

/** Reads [source] before drawing when it is short, and away from the screen's thread when it is long. */
@Composable
private fun <T> readOf(source: String, key: Any?, read: () -> T?): T? {
    if (source.length <= AT_ONCE) return remember(source, key) { read() }
    return produceState<T?>(null, source, key) { value = withContext(Dispatchers.Default) { read() } }.value
}

/**
 * The chat's code block with "Code" and "Visualize" when seeing [source] helps. It opens in the code, the
 * choice stays with this block and Copy always takes [copied].
 */
@Composable
internal fun SwitchingCodeBlock(copied: String, language: String?, source: String = copied, code: @Composable () -> Unit) {
    val name = language?.trim()?.substringBefore(' ')?.lowercase()
    val reads = !LocalInsideCodeView.current && !LocalMarkdownStreaming.current
    val view = readOf(source, name to reads) { if (reads) codeView(name, source) else null }
    var visual by rememberSaveable { mutableStateOf(false) }
    CodeBlockFrame(copied, language, switch = { if (view != null) CodeSwitch(visual) { visual = it } }) {
        if (view == null || !visual) code() else CodePreview(view, source)
    }
}

@Composable
private fun CodeSwitch(visual: Boolean, choose: (Boolean) -> Unit) {
    Row(Modifier.selectableGroup().testTag("code-switch"), verticalAlignment = Alignment.CenterVertically) {
        for (option in listOf(false, true)) {
            val chosen = option == visual
            Box(Modifier.selectable(chosen, role = Role.RadioButton) { choose(option) }.minimumInteractiveComponentSize(), Alignment.Center) {
                Text(
                    stringResource(if (option) R.string.mexerica_code_visualize else R.string.mexerica_code_code),
                    style = IosText.footnote.copy(fontWeight = if (chosen) FontWeight.Medium else FontWeight.Normal),
                    color = if (chosen) MaterialTheme.colorScheme.onPrimaryContainer else LocalMuted.current,
                    maxLines = 1,
                    modifier = Modifier.clip(RoundedCornerShape(6.dp))
                        .background(if (chosen) MaterialTheme.colorScheme.primaryContainer else Color.Transparent)
                        .padding(horizontal = 8.dp, vertical = 4.dp),
                )
            }
        }
    }
}

@Composable
private fun CodePreview(view: CodeView, source: String) {
    CompositionLocalProvider(LocalInsideCodeView provides true) {
        Box(Modifier.fillMaxWidth().padding(12.dp).testTag("code-view")) {
            OutsideSelection {
                when (view) {
                    is CodeView.Data -> readOf(source, view) { view.read() }?.let { DataTree(it) }
                    is CodeView.Table -> readOf(source, view) { view.read() }?.let { rows ->
                        CellTable(rows.first(), rows.size - 1) { row, column -> rows[row + 1].getOrNull(column)?.let { DataNode.Value(it) } }
                    }
                    CodeView.Text -> MarkdownText(source, compact = true)
                }
            }
        }
    }
}
