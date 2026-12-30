package ai.nuphos.android.mexerica.berga

import ai.nuphos.android.R
import ai.nuphos.android.ui.components.BotFace
import ai.nuphos.android.ui.theme.IosColor
import ai.nuphos.android.ui.theme.IosText
import ai.nuphos.android.ui.theme.LocalMuted
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch

/** The name people see for Berga, never translated. */
const val BERGA_NAME = "Berga"
private const val BERGA_FACE = "mexeriquinha-berga.webp"

/** Berga's line, first in the Bots list, when the server offers it. */
fun bergaItem(scope: LazyListScope, berga: BergaState, home: ai.nuphos.android.mexerica.home.MexericaHome?, openSession: (String) -> Unit) {
    if (!berga.enabled) return
    scope.item(key = "berga-row") {
        val launch = rememberCoroutineScope()
        val context = LocalContext.current
        BergaRow(pending = berga.waiting.count, needsComputer = berga.needsComputer, opening = berga.opening, hasRequests = berga.waiting.requests.isNotEmpty(),
            expanded = home?.bergaExpanded != false, onExpand = { home?.expandBerga(it, context) },
            onOpen = { launch.launch { berga.open()?.let(openSession) } }, onOpenRequests = { berga.requestsOpen = true })
    }
}

@Composable
private fun supportText(pending: Int, needsComputer: Boolean): String = when {
    pending > 0 -> pluralStringResource(R.plurals.mexerica_berga_waiting, pending, pending)
    needsComputer -> stringResource(R.string.mexerica_berga_needs_computer)
    else -> stringResource(R.string.mexerica_berga_delegates)
}

/**
 * Berga over the Bots: the brand's orange in light, graphite in dark. Open, it greets and offers to be asked;
 * closed, it is one line. Tapping opens the person's conversation; the count opens what waits on their decision.
 */
@Composable
fun BergaRow(pending: Int, needsComputer: Boolean, opening: Boolean, onOpen: () -> Unit, onOpenRequests: () -> Unit, hasRequests: Boolean = false,
    expanded: Boolean = true, onExpand: (Boolean) -> Unit = {}) {
    val ink = IosColor.bergaInk
    val support = supportText(pending, needsComputer)
    val chatLabel = stringResource(R.string.mexerica_berga_chat)
    val shape = RoundedCornerShape(16.dp)
    /** Reads as a field, and opens the conversation where the message is written. */
    @Composable
    fun Ask(modifier: Modifier) {
        val color = if (expanded) LocalMuted.current else ink
        Row(
            modifier.heightIn(min = 48.dp).then(if (expanded) Modifier.clip(RoundedCornerShape(12.dp)).background(MaterialTheme.colorScheme.surface) else Modifier)
                .clickable(enabled = !opening, role = Role.Button, onClick = onOpen)
                .semantics(mergeDescendants = true) { contentDescription = "$chatLabel, $support" }
                .testTag("berga-open").padding(horizontal = if (expanded) 14.dp else 0.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            if (!expanded) BotFace(BERGA_FACE, 36.dp)
            Text(stringResource(R.string.mexerica_look_ask_berga), Modifier.weight(1f), style = IosText.callout, color = color, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (opening) CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 1.5.dp, color = color)
        }
    }
    Column(
        Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surface).padding(horizontal = 16.dp, vertical = 8.dp).testTag("berga-row")
            .clip(shape).background(IosColor.bergaCard).border(0.75.dp, IosColor.outline, shape).animateContentSize()
            .padding(start = 12.dp, end = if (expanded) 12.dp else 4.dp, top = if (expanded) 12.dp else 4.dp, bottom = if (expanded) 12.dp else 4.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            if (expanded) Row(Modifier.weight(1f).semantics(mergeDescendants = true) {}, verticalAlignment = Alignment.CenterVertically) {
                BotFace(BERGA_FACE, 56.dp)
                Spacer(Modifier.width(12.dp))
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(BERGA_NAME, Modifier.testTag("berga-name"), style = IosText.subheadline, fontWeight = FontWeight.Medium, color = ink, maxLines = 1)
                    Text(stringResource(R.string.mexerica_look_berga_hello), style = IosText.headline, color = ink)
                }
            } else Ask(Modifier.weight(1f))
            if (pending > 0) Box(
                Modifier.sizeIn(minWidth = 48.dp, minHeight = 48.dp).clip(CircleShape).clickable(role = Role.Button, onClick = onOpenRequests)
                    .semantics { contentDescription = support }.testTag("berga-count"),
                contentAlignment = Alignment.Center,
            ) {
                Box(Modifier.sizeIn(minWidth = 24.dp, minHeight = 24.dp).clip(CircleShape).background(ink).padding(horizontal = 7.dp), contentAlignment = Alignment.Center) {
                    Text(if (pending > 99) "99+" else "$pending", style = IosText.caption, color = IosColor.bergaCard, fontWeight = FontWeight.SemiBold, maxLines = 1)
                }
            } else if (hasRequests) TextButton(onClick = onOpenRequests, modifier = Modifier.testTag("berga-orders")) {
                Text(stringResource(R.string.mexerica_berga_orders), color = ink)
            }
            IconButton(onClick = { onExpand(!expanded) }, modifier = Modifier.testTag("berga-toggle")) {
                Icon(painterResource(R.drawable.mexerica_home_chev_d), stringResource(if (expanded) R.string.mexerica_look_berga_close else R.string.mexerica_look_berga_open),
                    Modifier.size(18.dp).rotate(if (expanded) 180f else 0f), tint = ink)
            }
        }
        if (expanded) Ask(Modifier.fillMaxWidth())
    }
}

/** What Berga shows over the Bots list: what waits on the person, the confirmation, failures and notices. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun BergaOverlays(berga: BergaState, openSession: (String) -> Unit, showNotice: (String) -> Unit) {
    val scope = rememberCoroutineScope()
    val approved = stringResource(R.string.mexerica_berga_handoff_approved)
    val created = stringResource(R.string.mexerica_berga_bot_created)
    LaunchedEffect(berga.notice) {
        when (berga.notice) {
            BergaState.Notice.HandoffApproved -> showNotice(approved)
            BergaState.Notice.BotCreated -> showNotice(created)
            null -> return@LaunchedEffect
        }
        berga.notice = null
    }
    if (berga.requestsOpen) ModalBottomSheet(onDismissRequest = { berga.requestsOpen = false }) {
        BergaRequests(berga.waiting, berga.answering, changing = berga.changing,
            change = { request, action -> scope.launch { berga.change(request, action) } },
            answer = { proposal, accept ->
                if (accept && !proposal.handoff) berga.confirming = proposal
                else scope.launch { berga.answer(proposal, accept) }
            },
            open = { sessionId -> berga.requestsOpen = false; openSession(sessionId) })
    }
    berga.confirming?.let { proposal ->
        AlertDialog(
            onDismissRequest = { berga.confirming = null },
            title = { Text(stringResource(R.string.mexerica_berga_create_title, proposal.name)) },
            text = { Text(stringResource(R.string.mexerica_berga_create_body)) },
            dismissButton = { TextButton(onClick = { berga.confirming = null }) { Text(stringResource(R.string.mexerica_berga_cancel)) } },
            confirmButton = { TextButton(onClick = { scope.launch { berga.answer(proposal, true) } }, Modifier.testTag("berga-confirm-create")) {
                Text(stringResource(R.string.mexerica_berga_create_bot))
            } },
        )
    }
    BergaFailureDialog(berga)
}

@Composable
internal fun BergaFailureDialog(berga: BergaState) {
    berga.failure?.let { failure ->
        val title = when (failure) {
            BergaState.Failure.Change -> stringResource(R.string.mexerica_berga_update_failed)
            BergaState.Failure.NoSlot -> stringResource(R.string.mexerica_berga_full)
            BergaState.Failure.NeedsComputer -> stringResource(R.string.mexerica_berga_needs_computer_title)
            is BergaState.Failure.Open -> stringResource(R.string.mexerica_berga_open_failed)
            is BergaState.Failure.Answer -> stringResource(R.string.mexerica_berga_answer_failed)
        }
        val detail = when (failure) {
            BergaState.Failure.Change, BergaState.Failure.NoSlot -> null
            BergaState.Failure.NeedsComputer -> stringResource(R.string.mexerica_berga_needs_computer)
            is BergaState.Failure.Open -> failure.message
            is BergaState.Failure.Answer -> failure.message
        }
        AlertDialog(
            onDismissRequest = { berga.failure = null },
            title = { Text(title) },
            text = detail?.let { { Text(it) } },
            confirmButton = { TextButton(onClick = { berga.failure = null }) { Text(stringResource(R.string.mexerica_berga_ok)) } },
        )
    }
}

/** The proposals to approve or decline, then the work that needs the person, each opening its conversation. */
@Composable
internal fun BergaRequests(
    waiting: BergaWaiting,
    answering: String?,
    answer: (BergaProposal, Boolean) -> Unit,
    open: (String) -> Unit,
    changing: Boolean = false,
    change: (BergaRequest, BergaAction) -> Unit = { _, _ -> },
) {
    val muted = LocalMuted.current
    Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp).padding(bottom = 24.dp)
        .navigationBarsPadding().testTag("berga-requests"), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            BotFace(BERGA_FACE, 36.dp)
            Spacer(Modifier.width(10.dp))
            Column {
                Text(BERGA_NAME, style = IosText.headline, color = MaterialTheme.colorScheme.onSurface)
                if (waiting.count > 0) Text(pluralStringResource(R.plurals.mexerica_berga_waiting, waiting.count, waiting.count), style = IosText.footnote, color = muted)
            }
        }
        if (waiting.proposals.isNotEmpty()) Text(stringResource(R.string.mexerica_berga_proposals), style = IosText.footnote,
            fontWeight = FontWeight.SemiBold, color = muted)
        waiting.proposals.forEach { proposal ->
            val busy = answering != null
            Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(MaterialTheme.colorScheme.surfaceVariant)
                .padding(12.dp).testTag("berga-proposal:${proposal.id}"), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(stringResource(if (proposal.handoff) R.string.mexerica_berga_handoff_kind else R.string.mexerica_berga_specialist_kind),
                    style = IosText.caption, color = muted)
                Text(if (proposal.handoff) stringResource(R.string.mexerica_berga_pass_to, proposal.name) else proposal.name,
                    style = IosText.headline, color = MaterialTheme.colorScheme.onSurface)
                if (proposal.role.isNotBlank()) Text(proposal.role, style = IosText.subheadline, color = muted)
                FlowRow(Modifier.padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(onClick = { answer(proposal, true) }, enabled = !busy, modifier = Modifier.testTag("berga-approve:${proposal.id}")) {
                        Text(stringResource(if (proposal.handoff) R.string.mexerica_berga_approve_handoff else R.string.mexerica_berga_create_without))
                    }
                    OutlinedButton(onClick = { answer(proposal, false) }, enabled = !busy, modifier = Modifier.testTag("berga-decline:${proposal.id}")) {
                        Text(stringResource(R.string.mexerica_berga_not_now))
                    }
                    proposal.originSessionId?.let { origin ->
                        TextButton(onClick = { open(origin) }) { Text(stringResource(R.string.mexerica_berga_open_origin)) }
                    }
                }
            }
        }
        if (waiting.attention.isNotEmpty()) Text(stringResource(R.string.mexerica_berga_needs_you), style = IosText.footnote,
            fontWeight = FontWeight.SemiBold, color = muted)
        waiting.attention.forEach { item ->
            Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(MaterialTheme.colorScheme.surfaceVariant)
                .clickable(role = Role.Button) { open(item.sessionId) }.padding(horizontal = 12.dp, vertical = 10.dp)
                .testTag("berga-attention:${item.key}"), verticalAlignment = Alignment.CenterVertically) {
                Text(item.title.ifBlank { stringResource(R.string.mexerica_berga_untitled) }, Modifier.weight(1f), style = IosText.subheadline,
                    color = MaterialTheme.colorScheme.onSurface, maxLines = 2, overflow = TextOverflow.Ellipsis)
                Text(stringResource(R.string.mexerica_berga_open), style = IosText.subheadline, fontWeight = FontWeight.SemiBold,
                    color = MaterialTheme.colorScheme.primary)
            }
        }
        if (waiting.requests.isNotEmpty()) {
            Text(stringResource(R.string.mexerica_berga_delegated), style = IosText.footnote, fontWeight = FontWeight.SemiBold, color = muted)
            waiting.requests.forEach { request ->
                androidx.compose.runtime.key(request.id) { BergaRequestCard(request, changing, change) }
            }
        }
    }
}
