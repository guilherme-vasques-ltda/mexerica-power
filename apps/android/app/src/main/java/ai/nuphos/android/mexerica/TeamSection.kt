package ai.nuphos.android.mexerica

import ai.nuphos.android.R
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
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
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** The text a refused team change shows: the reasons the server documents, else the generic failure. */
internal fun teamReason(error: TeamError): Int = when (error) {
    TeamError.ListChanged -> R.string.mexerica_team_reason_list_changed
    TeamError.MemberUnknown -> R.string.mexerica_team_reason_member_unknown
    TeamError.Changed -> R.string.mexerica_team_reason_changed
    TeamError.NameUnavailable -> R.string.mexerica_team_reason_name_unavailable
    TeamError.Limit -> R.string.mexerica_team_reason_limit
    TeamError.Forbidden -> R.string.mexerica_team_reason_forbidden
    TeamError.Gone -> R.string.mexerica_team_reason_gone
    TeamError.Unavailable -> R.string.mexerica_team_reason_unavailable
    TeamError.Failed -> R.string.mexerica_chat_connect_error_failed
}

/** Asking to share a connection the server no longer finds says it could not be shared; other refusals read as [teamReason]. */
internal fun shareReason(error: TeamError): Int =
    if (error == TeamError.Gone) R.string.mexerica_team_reason_share_gone else teamReason(error)

/**
 * "Team connections" in Mexerica Plugins (MEP-96), the Android side of Desktop's `TeamConnections.tsx` and
 * `ShareRequests.tsx`: an administrator connects for the team, chooses who may use each one, renames, reconnects a
 * stopped one and reviews the requests to share a member's own; a member sees the ones that list them.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun MexericaTeamSection(
    model: TeamModel,
    signInBusy: Boolean,
    problem: ChatConnectProblem?,
    onConnect: () -> Unit,
    onReconnect: (TeamConnection) -> Unit,
) {
    val scope = rememberCoroutineScope()
    var notice by remember(model) { mutableStateOf<ChatConnectProblem?>(null) }
    var members by remember(model) { mutableStateOf<TeamConnection?>(null) }
    var removing by remember(model) { mutableStateOf<TeamConnection?>(null) }
    var unsharing by remember(model) { mutableStateOf<TeamConnection?>(null) }
    var renaming by remember(model) { mutableStateOf<TeamConnection?>(null) }
    var reviewing by remember(model) { mutableStateOf<ShareRequest?>(null) }
    val busy = model.busy || signInBusy

    fun run(title: Int, action: suspend () -> TeamError?, special: (TeamError) -> Int? = { null }) {
        notice = null
        scope.launch {
            action()?.let { notice = ChatConnectProblem(title, special(it) ?: teamReason(it)) }
        }
    }

    LaunchedEffect(model, model.visible) {
        while (model.visible) {
            delay(60_000)
            model.refreshRequests()
        }
    }
    LaunchedEffect(model.visible) {
        if (!model.visible) { members = null; removing = null; unsharing = null; renaming = null; reviewing = null }
    }
    if (!model.visible) return
    val rows = model.connections.orEmpty()
    Column(Modifier.fillMaxWidth().padding(top = 20.dp).testTag("mexerica-team"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(Modifier.fillMaxWidth().padding(start = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(stringResource(R.string.mexerica_team_title), Modifier.weight(1f).semantics { heading() },
                style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
            if (model.isAdmin) TextButton(onConnect, enabled = !busy, modifier = Modifier.testTag("mexerica-team-connect")) {
                Text(stringResource(R.string.mexerica_team_connect))
            }
        }
        ChatConnectProblemText(problem)
        ChatConnectProblemText(notice)
        if (rows.isEmpty()) {
            Text(stringResource(R.string.mexerica_team_empty), Modifier.padding(horizontal = 12.dp), style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        rows.forEach { row ->
            val admin = TeamContract.admin(row, model.isAdmin)
            Surface(color = MaterialTheme.colorScheme.surface, shape = MaterialTheme.shapes.large,
                modifier = Modifier.fillMaxWidth().testTag("mexerica-team-row-${row.id}")) {
                Column(Modifier.padding(horizontal = 16.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(model.label(row), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text("${row.connection.serviceName} · ${statusLine(row, admin)}", style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.testTag("mexerica-team-status-${row.id}"))
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        if (TeamContract.canReconnect(row, model.isAdmin)) {
                            TextButton({ notice = null; onReconnect(row) }, enabled = !busy, modifier = Modifier.testTag("mexerica-team-reconnect-${row.id}")) {
                                Text(stringResource(R.string.mexerica_catalog_reconnect))
                            }
                        }
                        if (admin != null && !row.stopped) {
                            TextButton({ members = row }, enabled = !busy, modifier = Modifier.testTag("mexerica-team-members-${row.id}")) {
                                Text(stringResource(R.string.mexerica_team_members))
                            }
                        }
                        if (TeamContract.canRename(row, model.isAdmin, model.named[row.id])) {
                            TextButton({ renaming = row }, enabled = !busy, modifier = Modifier.testTag("mexerica-team-rename-${row.id}")) {
                                Text(stringResource(R.string.mexerica_catalog_rename))
                            }
                        }
                        if (TeamContract.canMakePrivate(row, model.capabilities)) {
                            TextButton({ unsharing = row }, enabled = !busy, modifier = Modifier.testTag("mexerica-team-private-${row.id}")) {
                                Text(stringResource(R.string.mexerica_team_make_private))
                            }
                        }
                        if (admin != null) {
                            TextButton({ removing = row }, enabled = !busy, modifier = Modifier.testTag("mexerica-team-remove-${row.id}")) {
                                Text(stringResource(R.string.mexerica_catalog_remove))
                            }
                        }
                    }
                }
            }
        }
        if (model.isAdmin && model.screens.shares && (model.requests.isNotEmpty() || model.requestsFailed)) {
            Text(stringResource(R.string.mexerica_team_requests), Modifier.padding(start = 12.dp, top = 8.dp).semantics { heading() },
                style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
            if (model.requestsFailed) {
                Text(stringResource(R.string.mexerica_team_requests_failed),
                    Modifier.padding(horizontal = 12.dp).testTag("mexerica-team-requests-failed"),
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
            }
            model.requests.forEach { request ->
                Surface(color = MaterialTheme.colorScheme.surface, shape = MaterialTheme.shapes.large,
                    modifier = Modifier.fillMaxWidth().testTag("mexerica-team-request-${request.connectionId}")) {
                    Row(Modifier.padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(request.preview.displayName, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text("${request.identity ?: request.serviceName} · ${stringResource(R.string.mexerica_team_requested_by_name, requester(model, request))}",
                                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                        TextButton({ reviewing = request }, enabled = !busy, modifier = Modifier.testTag("mexerica-team-review-${request.connectionId}")) {
                            Text(stringResource(R.string.mexerica_team_review))
                        }
                    }
                }
            }
        }
    }

    members?.let { target -> MembersDialog(model, target, onDismiss = { members = null }) { chosen ->
        members = null
        run(R.string.mexerica_team_error_members, { model.setMembers(target, chosen) })
    } }

    removing?.let { target ->
        Confirm(stringResource(R.string.mexerica_team_remove_title), stringResource(R.string.mexerica_team_remove_body, model.label(target)),
            stringResource(R.string.mexerica_catalog_remove), "mexerica-team-remove-confirm", onDismiss = { removing = null }) {
            removing = null
            run(R.string.mexerica_team_error_remove, { model.remove(target) })
        }
    }

    unsharing?.let { target ->
        Confirm(stringResource(R.string.mexerica_team_make_private_title), stringResource(R.string.mexerica_team_make_private_body, model.label(target)),
            stringResource(R.string.mexerica_team_make_private), "mexerica-team-private-confirm", onDismiss = { unsharing = null }) {
            unsharing = null
            run(R.string.mexerica_team_error_make_private, { model.makePrivate(target) }) {
                if (it == TeamError.Gone) R.string.mexerica_team_reason_make_private_owner else null
            }
        }
    }

    renaming?.let { target ->
        var name by remember(target.id) { mutableStateOf(model.named[target.id]?.name.orEmpty()) }
        var error by remember(target.id) { mutableStateOf<Int?>(null) }
        AlertDialog(onDismissRequest = { if (!model.busy) renaming = null },
            title = { Text(stringResource(R.string.mexerica_catalog_rename_title)) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(name, { name = it.take(ChatConnectContract.NAME_LIMIT); error = null }, singleLine = true,
                        label = { Text(stringResource(R.string.mexerica_chat_connect_name)) }, placeholder = { Text(model.label(target)) },
                        modifier = Modifier.fillMaxWidth().testTag("mexerica-team-rename-field"))
                    Text(stringResource(R.string.mexerica_catalog_rename_hint), style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant)
                    error?.let { Text(stringResource(it), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error) }
                }
            },
            confirmButton = {
                TextButton({
                    scope.launch {
                        when (model.rename(target, name)) {
                            CatalogRename.Done, CatalogRename.Busy -> renaming = null
                            CatalogRename.Unavailable -> error = R.string.mexerica_catalog_rename_taken
                            CatalogRename.Invalid -> error = R.string.mexerica_catalog_rename_invalid
                            CatalogRename.Failed -> error = R.string.mexerica_catalog_rename_failed
                            CatalogRename.Stale -> {
                                renaming = null
                                notice = ChatConnectProblem(R.string.mexerica_catalog_rename_failed, R.string.mexerica_catalog_rename_stale)
                            }
                        }
                    }
                }, enabled = !model.busy, modifier = Modifier.testTag("mexerica-team-rename-save")) { Text(stringResource(R.string.mexerica_catalog_save)) }
            },
            dismissButton = { TextButton({ renaming = null }, enabled = !model.busy) { Text(stringResource(R.string.mexerica_chat_connect_cancel)) } })
    }

    reviewing?.let { request ->
        ApproveDialog(model, request, requester(model, request), onDismiss = { reviewing = null },
            onDecline = {
                reviewing = null
                run(R.string.mexerica_team_error_decline, { model.decline(request) })
            },
            onApprove = { typed ->
                reviewing = null
                run(R.string.mexerica_team_error_approve, { model.approve(request, typed) })
            })
    }
}

@Composable
private fun requester(model: TeamModel, request: ShareRequest): String =
    model.memberName(request.requestedBy) ?: stringResource(R.string.mexerica_team_a_member)

@Composable
private fun statusLine(row: TeamConnection, admin: TeamAdmin?): String = when {
    row.stopped -> stringResource(R.string.mexerica_team_stopped)
    row.connection.status == "needs_reconnect" -> stringResource(R.string.mexerica_catalog_reconnect_required)
    admin == null -> stringResource(R.string.mexerica_team_shared)
    admin.memberAllowList.isEmpty() -> stringResource(R.string.mexerica_team_no_members)
    else -> stringResource(R.string.mexerica_team_member_count, admin.memberAllowList.size)
}

@Composable
private fun Confirm(title: String, body: String, confirm: String, tag: String, onDismiss: () -> Unit, onConfirm: () -> Unit) {
    AlertDialog(onDismissRequest = onDismiss, title = { Text(title) }, text = { Text(body) },
        confirmButton = { TextButton(onConfirm, modifier = Modifier.testTag(tag)) { Text(confirm) } },
        dismissButton = { TextButton(onDismiss) { Text(stringResource(R.string.mexerica_chat_connect_cancel)) } })
}

/** Saved against the list's revision read when it opened, so a list changed meanwhile is refused and read again. */
@Composable
private fun MembersDialog(model: TeamModel, target: TeamConnection, onDismiss: () -> Unit, onSave: (List<String>) -> Unit) {
    val opened = remember(target.id) { target.admin }
    var chosen by remember(target.id) { mutableStateOf(opened?.memberAllowList.orEmpty().toSet()) }
    AlertDialog(onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.mexerica_team_members_title, model.label(target))) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(stringResource(R.string.mexerica_team_members_body), style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant)
                Column(Modifier.heightIn(max = 320.dp).verticalScroll(rememberScrollState())) {
                    model.members.forEach { member ->
                        Row(Modifier.fillMaxWidth().testTag("mexerica-team-member-${member.id}"), verticalAlignment = Alignment.CenterVertically) {
                            Checkbox(member.id in chosen, { on -> chosen = if (on) chosen + member.id else chosen - member.id })
                            Text(member.displayName, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
            }
        },
        confirmButton = {
            TextButton({ onSave(chosen.toList()) }, enabled = opened != null && !model.busy, modifier = Modifier.testTag("mexerica-team-members-save")) {
                Text(stringResource(R.string.mexerica_catalog_save))
            }
        },
        dismissButton = { TextButton(onDismiss) { Text(stringResource(R.string.mexerica_chat_connect_cancel)) } })
}

@Composable
private fun ApproveDialog(model: TeamModel, request: ShareRequest, requester: String, onDismiss: () -> Unit, onDecline: () -> Unit, onApprove: (String) -> Unit) {
    var name by remember(request.connectionId) { mutableStateOf(request.preview.name.orEmpty()) }
    val chosen = TeamContract.chosenName(request, name)
    val blocked = TeamContract.approveBlocked(request, name)
    val inTeam = chosen ?: if (request.preview.name == null) request.preview.displayName
        else stringResource(R.string.mexerica_team_name_number, request.preview.displayName, request.preview.number.toInt())
    AlertDialog(onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.mexerica_team_approve_title)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.testTag("mexerica-team-approve")) {
                Fact(stringResource(R.string.mexerica_team_requested_by), requester)
                Fact(stringResource(R.string.mexerica_team_account), request.identity ?: request.serviceName)
                Fact(stringResource(R.string.mexerica_team_in_the_team), inTeam)
                OutlinedTextField(name, { name = it.take(120) }, singleLine = true,
                    label = { Text(stringResource(R.string.mexerica_team_name_in_team)) }, placeholder = { Text(request.preview.displayName) },
                    modifier = Modifier.fillMaxWidth().testTag("mexerica-team-approve-name"))
                if (blocked) Text(stringResource(R.string.mexerica_team_name_blocked), Modifier.testTag("mexerica-team-approve-blocked"),
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
                Text(stringResource(R.string.mexerica_team_approve_note), style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        },
        confirmButton = {
            TextButton({ onApprove(name) }, enabled = !blocked && !model.busy, modifier = Modifier.testTag("mexerica-team-approve-confirm")) {
                Text(stringResource(R.string.mexerica_team_approve))
            }
        },
        dismissButton = {
            TextButton(onDecline, enabled = !model.busy, modifier = Modifier.testTag("mexerica-team-decline")) {
                Text(stringResource(R.string.mexerica_team_decline))
            }
        })
}

@Composable
private fun Fact(label: String, value: String) {
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(label, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value, style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}
