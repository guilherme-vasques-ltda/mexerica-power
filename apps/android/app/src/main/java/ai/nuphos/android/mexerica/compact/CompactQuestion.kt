package ai.nuphos.android.mexerica.compact

import ai.nuphos.android.R
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp

/** Asks before the AI of [chat] restarts (MEP-1981). Putting it away is a no. */
@Composable
fun CompactQuestion(chat: String) {
    val question = Compact.questions[chat] ?: return
    AlertDialog(
        onDismissRequest = { question.answer(false) },
        title = { Text(stringResource(R.string.mexerica_compact_confirm_title)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (question.names.isNotEmpty()) Text(question.names.joinToString(), style = MaterialTheme.typography.titleSmall)
                Text(stringResource(R.string.mexerica_compact_confirm_body))
            }
        },
        confirmButton = {
            TextButton(onClick = { question.answer(true) }, modifier = Modifier.testTag("compact-confirm")) {
                Text(stringResource(R.string.mexerica_compact_confirm), color = MaterialTheme.colorScheme.error)
            }
        },
        dismissButton = {
            TextButton(onClick = { question.answer(false) }, modifier = Modifier.testTag("compact-keep")) {
                Text(stringResource(R.string.mexerica_chat_connect_cancel))
            }
        },
    )
}
