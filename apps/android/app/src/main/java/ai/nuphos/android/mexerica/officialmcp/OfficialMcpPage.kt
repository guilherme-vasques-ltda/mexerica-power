package ai.nuphos.android.mexerica.officialmcp

import ai.nuphos.android.R
import ai.nuphos.android.ui.connectors.rememberConnectorImageLoader
import ai.nuphos.android.ui.profile.PushedPage
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp

/**
 * Dedicated MCP connections page opened from the Atalhos drawer ("MCP") and Account sheet.
 * Reuses [rememberOfficialMcp] and [OfficialMcpCardRow] over `/teams/:teamId/official-mcp`.
 */
@Composable
fun MexericaMcpPage(
    token: String,
    teamId: String,
    userId: String,
    openPlugins: () -> Unit,
    onBack: () -> Unit,
) {
    val loader = rememberConnectorImageLoader()
    val grid = rememberOfficialMcp(teamId = teamId, token = token, account = userId, loader = loader)

    PushedPage(
        title = "MCP",
        onBack = onBack,
        titleTag = "mexerica-mcp-title",
    ) {
        if (grid.providers.isEmpty()) {
            Column(
                Modifier.fillMaxSize().padding(32.dp),
                verticalArrangement = Arrangement.Center,
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Icon(
                    painterResource(R.drawable.mexerica_home_mcp),
                    contentDescription = null,
                    modifier = Modifier.size(36.dp),
                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Spacer(Modifier.height(12.dp))
                Text(stringResource(R.string.mexerica_mcp_unavailable_title), style = MaterialTheme.typography.titleMedium)
                Spacer(Modifier.height(6.dp))
                Text(
                    stringResource(R.string.mexerica_mcp_unavailable_body),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                )
                Spacer(Modifier.height(16.dp))
                Button(
                    onClick = { onBack(); openPlugins() },
                    modifier = Modifier.heightIn(min = 48.dp),
                ) {
                    Text(stringResource(R.string.mexerica_mcp_open_plugins))
                }
            }
        } else {
            Column(
                Modifier.fillMaxSize().verticalScroll(rememberScrollState()).navigationBarsPadding().padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                grid.notices()
                Text(
                    stringResource(R.string.mexerica_mcp_section_title),
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(horizontal = 4.dp),
                )
                Column {
                    grid.providers.forEachIndexed { index, provider ->
                        val top = if (index == 0) 14.dp else 0.dp
                        val bottom = if (index == grid.providers.lastIndex) 14.dp else 0.dp
                        OfficialMcpCardRow(
                            provider = provider,
                            loader = loader,
                            shape = RoundedCornerShape(topStart = top, topEnd = top, bottomStart = bottom, bottomEnd = bottom),
                            last = index == grid.providers.lastIndex,
                            onOpen = { grid.open(provider) },
                        )
                    }
                }
                Spacer(Modifier.height(8.dp))
                OutlinedButton(
                    onClick = { onBack(); openPlugins() },
                    modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                ) {
                    Text(stringResource(R.string.mexerica_mcp_open_plugins))
                }
            }
        }
    }
}
