package ai.nuphos.android.mexerica.home

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.berga.BergaFailureDialog
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

class BergaSearchDraft(
    val needsConfirmation: Boolean,
    val save: suspend () -> Boolean,
    val open: () -> Unit,
)

@Composable
internal fun BergaSearchAction(
    home: MexericaHome,
    query: String,
    prepare: suspend (String, () -> Boolean) -> BergaSearchDraft?,
    isCurrent: (String) -> Boolean,
    onOpened: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    var working by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf(false) }
    var confirmation by remember { mutableStateOf<BergaSearchDraft?>(null) }

    suspend fun finish(draft: BergaSearchDraft) {
        if (draft.save()) {
            onOpened()
            draft.open()
        } else if (home.searchOpen && isCurrent(query)) {
            failed = true
        }
    }

    fun launchTransfer(action: suspend () -> Unit) {
        if (working) return
        working = true
        failed = false
        scope.launch {
            try {
                action()
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                failed = true
            } finally {
                working = false
            }
        }
    }

    BergaFailureDialog(home.berga)
    if (query.codePointCount(0, query.length) < 2 || !home.berga.enabled) return

    Column(Modifier.fillMaxWidth().padding(horizontal = 12.dp)) {
        TextButton(
            onClick = {
                if (confirmation == null && !home.berga.opening) launchTransfer {
                    val draft = prepare(query) { isCurrent(query) } ?: return@launchTransfer
                    if (draft.needsConfirmation) confirmation = draft else finish(draft)
                }
            },
            enabled = !working && confirmation == null && !home.berga.opening,
            modifier = Modifier.heightIn(min = 48.dp).testTag("search-berga"),
        ) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                if (working) CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp)
                Text(stringResource(R.string.mexerica_look_ask_berga))
            }
        }
        if (failed) {
            Text(stringResource(R.string.composer_draft_save_failed), Modifier.padding(horizontal = 8.dp),
                color = MaterialTheme.colorScheme.error)
        }
    }
    confirmation?.let { draft ->
        AlertDialog(
            onDismissRequest = { confirmation = null },
            title = { Text(stringResource(R.string.mexerica_search_add_draft_title)) },
            dismissButton = { TextButton(onClick = { confirmation = null }) { Text(stringResource(R.string.cancel)) } },
            confirmButton = {
                TextButton(onClick = {
                    launchTransfer {
                        confirmation = null
                        finish(draft)
                    }
                }) { Text(stringResource(R.string.composer_add_to_draft)) }
            },
        )
    }
}
