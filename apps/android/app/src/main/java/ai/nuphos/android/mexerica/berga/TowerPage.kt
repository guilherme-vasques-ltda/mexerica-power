package ai.nuphos.android.mexerica.berga

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.berga.notices.BergaFollowUps
import ai.nuphos.android.mexerica.berga.notices.BergaNoticesModel
import ai.nuphos.android.mexerica.berga.notices.BergaNoticesSection
import ai.nuphos.android.ui.profile.PushedPage
import ai.nuphos.android.ui.theme.LocalAttention
import ai.nuphos.android.ui.theme.NuphosRadius
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch

/**
 * Dedicated native Material 3 Control Tower page for Berga (`/teams/:teamId/berga/tower`).
 * Reuses [BergaOverlays] (specialist confirmation, failures and notices) and [BergaRequestCard]
 * (Stop/Resume confirmation dialogs with full consequences).
 */
@Composable
fun MexericaTowerPage(
    token: String,
    teamId: String,
    openSession: (String) -> Unit,
    onBack: () -> Unit,
) {
    val state = remember(token, teamId) {
        BergaState(teamId.takeIf { token.isNotEmpty() }?.let { BergaApi(token, it) })
    }
    val notices = remember(token, teamId) { BergaNoticesModel(token, teamId) }
    var loaded by remember(state) { mutableStateOf(false) }
    var refreshing by remember(state) { mutableStateOf(false) }
    var notice by remember(state) { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    LaunchedEffect(state) {
        state.refresh()
        if (state.enabled) notices.refresh()
        loaded = true
    }

    BergaOverlays(
        berga = state,
        openSession = { sessionId ->
            onBack()
            openSession(sessionId)
        },
        showNotice = { notice = it },
    )

    PushedPage(
        title = stringResource(R.string.mexerica_tower_title),
        onBack = onBack,
        titleTag = "mexerica-tower-title",
        actions = if (loaded && state.enabled) {
            {
                IconButton(
                    onClick = {
                        scope.launch {
                            refreshing = true
                            state.refresh()
                            notices.refresh()
                            refreshing = false
                        }
                    },
                    enabled = !refreshing,
                ) {
                    if (refreshing) {
                        CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                    } else {
                        Icon(Icons.Outlined.Refresh, contentDescription = stringResource(R.string.try_again))
                    }
                }
            }
        } else null,
    ) {
        when {
            !loaded -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator()
            }

            !state.enabled && state.lastReadFailed -> Column(
                Modifier.fillMaxSize().padding(32.dp),
                verticalArrangement = Arrangement.Center,
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text(stringResource(R.string.mexerica_tower_load_error), style = MaterialTheme.typography.titleMedium)
                Button(onClick = { scope.launch { state.refresh() } }) { Text(stringResource(R.string.try_again)) }
            }

            !state.enabled -> Column(
                Modifier.fillMaxSize().padding(32.dp),
                verticalArrangement = Arrangement.Center,
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Icon(painterResource(R.drawable.mexerica_home_tower), null, Modifier.size(36.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                Spacer(Modifier.height(12.dp))
                Text(stringResource(R.string.mexerica_tower_unavailable_title), style = MaterialTheme.typography.titleMedium)
                Spacer(Modifier.height(6.dp))
                Text(stringResource(R.string.mexerica_tower_unavailable_body), style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
            }

            else -> Column(
                Modifier.fillMaxSize().verticalScroll(rememberScrollState()).navigationBarsPadding().padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                notice?.let { message ->
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = MaterialTheme.colorScheme.surfaceVariant,
                    ) {
                        Row(
                            Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(message, style = MaterialTheme.typography.bodySmall, modifier = Modifier.weight(1f))
                            TextButton(onClick = { notice = null }) { Text(stringResource(R.string.mexerica_berga_ok)) }
                        }
                    }
                }

                Surface(
                    shape = RoundedCornerShape(16.dp),
                    color = MaterialTheme.colorScheme.surfaceContainer,
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                ) {
                    Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(BERGA_NAME, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                            val subtitle = when {
                                state.lastReadFailed && !state.waiting.hasContent -> stringResource(R.string.mexerica_tower_load_error)
                                state.waiting.count > 0 -> stringResource(R.string.mexerica_tower_waiting_count, state.waiting.count)
                                else -> stringResource(R.string.mexerica_tower_subtitle)
                            }
                            Text(
                                subtitle,
                                style = MaterialTheme.typography.bodySmall,
                                color = if (state.waiting.count > 0 || state.lastReadFailed) LocalAttention.current else MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        Button(
                            onClick = {
                                scope.launch {
                                    state.open()?.let { sessionId ->
                                        onBack()
                                        openSession(sessionId)
                                    }
                                }
                            },
                            enabled = !state.opening,
                            shape = NuphosRadius.button,
                            modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                        ) {
                            Text(stringResource(R.string.mexerica_tower_chat_berga))
                        }
                    }
                }

                if (state.lastReadFailed && state.waiting.hasContent) {
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = MaterialTheme.colorScheme.surfaceContainer,
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    ) {
                        Row(
                            Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                stringResource(R.string.mexerica_tower_refresh_error),
                                style = MaterialTheme.typography.bodySmall,
                                color = LocalAttention.current,
                                modifier = Modifier.weight(1f),
                            )
                            TextButton(onClick = { scope.launch { state.refresh() } }) {
                                Text(stringResource(R.string.try_again))
                            }
                        }
                    }
                }

                if (state.waiting.proposals.isNotEmpty()) {
                    TowerSectionHeader(stringResource(R.string.mexerica_tower_proposals), state.waiting.proposals.size)
                    state.waiting.proposals.forEach { proposal ->
                        Surface(
                            shape = RoundedCornerShape(14.dp),
                            color = MaterialTheme.colorScheme.surfaceContainer,
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                        ) {
                            Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text(
                                    stringResource(if (proposal.handoff) R.string.mexerica_berga_handoff_kind else R.string.mexerica_berga_specialist_kind),
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                                Text(
                                    if (proposal.handoff) stringResource(R.string.mexerica_berga_pass_to, proposal.name) else proposal.name,
                                    style = MaterialTheme.typography.titleSmall,
                                    fontWeight = FontWeight.SemiBold,
                                )
                                if (proposal.role.isNotBlank()) {
                                    Text(proposal.role, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                    FilledTonalButton(
                                        onClick = { scope.launch { state.answer(proposal, accept = false) } },
                                        enabled = state.answering == null,
                                        shape = NuphosRadius.button,
                                        modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                                    ) {
                                        Text(stringResource(R.string.mexerica_not_now))
                                    }
                                    Button(
                                        onClick = {
                                            if (proposal.handoff) {
                                                scope.launch { state.answer(proposal, accept = true) }
                                            } else {
                                                state.confirming = proposal
                                            }
                                        },
                                        enabled = state.answering == null,
                                        shape = NuphosRadius.button,
                                        modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                                    ) {
                                        Text(
                                            stringResource(
                                                if (proposal.handoff) R.string.mexerica_berga_approve_handoff
                                                else R.string.mexerica_berga_create_without,
                                            ),
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                        )
                                    }
                                }
                                proposal.originSessionId?.let { origin ->
                                    TextButton(onClick = { onBack(); openSession(origin) }) {
                                        Text(stringResource(R.string.mexerica_open_conversation))
                                    }
                                }
                            }
                        }
                    }
                }

                if (state.waiting.attention.isNotEmpty()) {
                    TowerSectionHeader(stringResource(R.string.mexerica_tower_needs_you), state.waiting.attention.size)
                    state.waiting.attention.forEach { item ->
                        Surface(
                            shape = RoundedCornerShape(14.dp),
                            color = MaterialTheme.colorScheme.surfaceContainer,
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                            modifier = Modifier.fillMaxWidth().clickable {
                                onBack()
                                openSession(item.sessionId)
                            },
                        ) {
                            Row(
                                Modifier.padding(14.dp).heightIn(min = 36.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                Box(Modifier.size(8.dp).clip(CircleShape).background(LocalAttention.current))
                                Text(
                                    item.title.ifBlank { stringResource(R.string.mexerica_untitled) },
                                    style = MaterialTheme.typography.bodyMedium,
                                    fontWeight = FontWeight.Medium,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.weight(1f),
                                )
                                Text(stringResource(R.string.mexerica_open), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
                            }
                        }
                    }
                }

                BergaNoticesSection(notices, header = { title, count -> TowerSectionHeader(title, count) },
                    followUps = { BergaFollowUps(token, teamId) }) { sessionId ->
                    onBack()
                    openSession(sessionId)
                }

                if (state.waiting.requests.isNotEmpty()) {
                    TowerSectionHeader(stringResource(R.string.mexerica_tower_delegated), state.waiting.requests.size)
                    state.waiting.requests.forEach { request ->
                        BergaRequestCard(
                            request = request,
                            busy = state.changing,
                            change = { req, action -> scope.launch { state.change(req, action) } },
                        )
                    }
                }

                if (state.waiting.hasMore) {
                    TextButton(
                        enabled = !refreshing && !state.changing,
                        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                        onClick = {
                            scope.launch {
                                refreshing = true
                                state.loadMore()
                                refreshing = false
                            }
                        },
                    ) { Text(stringResource(R.string.agent_load_more)) }
                }

                if (state.lastReadFailed && !state.waiting.hasContent) {
                    Column(
                        Modifier.fillMaxWidth().padding(vertical = 28.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Icon(painterResource(R.drawable.mexerica_home_tower), null, Modifier.size(32.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text(stringResource(R.string.mexerica_tower_load_error), style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center)
                        Button(onClick = { scope.launch { state.refresh() } }, modifier = Modifier.heightIn(min = 48.dp)) {
                            Text(stringResource(R.string.try_again))
                        }
                    }
                } else if (!state.waiting.hasContent && !state.waiting.hasMore && notices.notices?.items.isNullOrEmpty()) {
                    Column(
                        Modifier.fillMaxWidth().padding(vertical = 28.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Icon(painterResource(R.drawable.mexerica_home_tower), null, Modifier.size(32.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text(stringResource(R.string.mexerica_tower_all_clear_title), style = MaterialTheme.typography.titleMedium)
                        Text(stringResource(R.string.mexerica_tower_all_clear_body), style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
                    }
                }
            }
        }
    }
}

@Composable
private fun TowerSectionHeader(title: String, count: Int) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(horizontal = 4.dp)) {
        Text(title, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Surface(shape = CircleShape, color = MaterialTheme.colorScheme.surfaceVariant) {
            Text("$count", style = MaterialTheme.typography.labelSmall, modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp))
        }
    }
}
