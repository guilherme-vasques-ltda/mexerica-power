package ai.nuphos.android.ui.agent

import ai.nuphos.android.R
import ai.nuphos.android.ui.LocalAgentStore
import ai.nuphos.android.ui.theme.IosText
import ai.nuphos.android.ui.theme.LocalDarkTheme
import ai.nuphos.android.ui.theme.LocalMuted
import ai.nuphos.android.ui.theme.RaisedDark
import ai.nuphos.android.ui.theme.RaisedLight
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Memory
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/** Guidance shown while the workspace has no runtime. A Box still coming up is awaited, not sent to Desktop. */
@Composable
fun FirstRuntimePrompt() {
    val store = LocalAgentStore.current
    val box = store.startingBox
    if (box == null) {
        var guide by remember { mutableStateOf(false) }
        if (guide) ConnectComputerFlow { guide = false }
        EmptyState(
            icon = Icons.Outlined.Memory,
            title = stringResource(R.string.agent_first_runtime_title),
            body = stringResource(R.string.agent_first_runtime_body),
            action = stringResource(R.string.box_connect),
            onAction = { guide = true },
        )
        return
    }
    // Home's periodic refresh reads the runtimes and devices again while none is usable and a Box is
    // creating, connecting or running, which covers every Box shown here, until its runtimes are listed.
    EmptyState(
        icon = Icons.Outlined.Memory,
        title = stringResource(R.string.agent_first_runtime_starting_title, box),
        body = stringResource(R.string.agent_first_runtime_starting_body),
    )
}

/** The same invitation as a compact card, the first row of a Conversations list that has chats. */
@Composable
internal fun FirstRuntimeCard(onConnect: () -> Unit) {
    val box = LocalAgentStore.current.startingBox
    val colors = MaterialTheme.colorScheme
    val shape = RoundedCornerShape(14.dp)
    Column(
        Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp)
            .background(if (LocalDarkTheme.current) RaisedDark else RaisedLight, shape)
            .border(Dp.Hairline, colors.outlineVariant, shape)
            .padding(14.dp)
            .testTag("connect-computer-card"),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            if (box == null) Icon(Icons.Outlined.Memory, null, Modifier.size(28.dp), tint = colors.primary)
            else CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp, color = LocalMuted.current)
            Text(
                if (box == null) stringResource(R.string.agent_first_runtime_title)
                else stringResource(R.string.agent_first_runtime_starting_title, box),
                style = IosText.body, fontWeight = FontWeight.SemiBold, color = colors.onSurface,
            )
        }
        Text(stringResource(if (box == null) R.string.agent_first_runtime_body else R.string.agent_first_runtime_starting_body),
            style = IosText.footnote, color = LocalMuted.current)
        if (box == null) Button(onClick = onConnect, modifier = Modifier.testTag("connect-computer-action")) {
            Text(stringResource(R.string.box_connect))
        }
    }
}
