package ai.nuphos.android.mexerica.files

import ai.nuphos.android.R
import ai.nuphos.android.ui.chat.SummaryCard
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch

/**
 * "Connect my storage" (MEP-1270): a page that takes the place of the Bot's files, with back to return. Without a
 * bucket it shows the form; with one, what is connected, with change and disconnect. The keys never come back.
 */
@Composable
internal fun MyStoragePage(api: BotStorageApi, onBack: () -> Unit) {
    BackHandler(onBack = onBack)
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var page by remember { mutableStateOf<StorageConnectionPage?>(null) }
    var loadFailed by remember { mutableStateOf(false) }
    var version by remember { mutableIntStateOf(0) }
    var form by remember { mutableStateOf<StorageForm?>(null) }
    var checked by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var refusal by remember { mutableStateOf<Refusal?>(null) }
    var asking by remember { mutableStateOf(false) }

    LaunchedEffect(version) {
        loadFailed = false
        runCatching { api.connectionPage() }
            .onSuccess { loaded ->
                page = loaded
                form = if (loaded.connection == null) loaded.services.firstOrNull()?.let { StorageForm(it.service) } else null
                checked = false
            }
            .onFailure { loadFailed = true }
    }

    fun act(action: suspend () -> Unit) {
        if (busy) return
        busy = true
        refusal = null
        scope.launch {
            runCatching { action() }.onFailure { refusal = Refusal(refusalText(it)) }
            busy = false
        }
    }

    Column(Modifier.fillMaxWidth().testTag("mexerica-my-storage"), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        PageHeader(onBack)
        val loaded = page
        when {
            loaded == null && loadFailed -> Row(verticalAlignment = Alignment.CenterVertically) {
                Text(stringResource(R.string.mexerica_storage_failed), Modifier.weight(1f), color = MaterialTheme.colorScheme.error)
                TextButton(onClick = { version++ }) { Text(stringResource(R.string.mexerica_files_retry)) }
            }
            loaded == null -> CircularProgressIndicator(Modifier.padding(16.dp))
            form != null -> MyStorageForm(
                services = loaded.services,
                form = form!!,
                problems = if (checked) form!!.problems() else emptyMap(),
                busy = busy,
                refusal = refusal,
                onForm = { form = it; refusal = null },
                onCancel = if (loaded.connection != null) ({ form = null; refusal = null }) else null,
                onSubmit = {
                    val typed = form!!
                    checked = true
                    if (typed.problems().isEmpty()) act {
                        val saved = api.saveConnection(typed)
                        android.widget.Toast.makeText(context, R.string.mexerica_my_storage_connected_done, android.widget.Toast.LENGTH_SHORT).show()
                        page = loaded.copy(connection = saved)
                        form = null
                        checked = false
                    }
                },
            )
            loaded.connection != null -> {
                val connection = loaded.connection
                MyStorageConnected(connection, loaded.label(connection.service), busy, refusal,
                    onChange = {
                        val fallback = loaded.services.firstOrNull()?.service ?: StorageService.R2
                        form = StorageForm.changing(connection, fallback)
                        checked = false
                        refusal = null
                    },
                    onDisconnect = { asking = true })
            }
            else -> Text(stringResource(R.string.mexerica_storage_failed), style = MaterialTheme.typography.bodySmall)
        }
    }

    if (asking) AlertDialog(
        onDismissRequest = { asking = false },
        title = { Text(stringResource(R.string.mexerica_my_storage_disconnect_title)) },
        text = { Text(stringResource(R.string.mexerica_my_storage_disconnect_body)) },
        confirmButton = {
            Button(
                onClick = {
                    asking = false
                    act {
                        api.disconnect()
                        android.widget.Toast.makeText(context, R.string.mexerica_my_storage_disconnected, android.widget.Toast.LENGTH_SHORT).show()
                        version++
                    }
                },
                colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error),
                modifier = Modifier.testTag("mexerica-my-storage-disconnect-confirm"),
            ) { Text(stringResource(R.string.mexerica_my_storage_disconnect)) }
        },
        dismissButton = { TextButton(onClick = { asking = false }) { Text(stringResource(R.string.mexerica_storage_cancel)) } },
    )
}

/** A refusal of the server: its own message, or null for the screen's sentence. */
internal data class Refusal(val text: String?)

@Composable
private fun PageHeader(onBack: () -> Unit) = Row(verticalAlignment = Alignment.CenterVertically) {
    IconButton(onClick = onBack, modifier = Modifier.testTag("mexerica-my-storage-back")) {
        Icon(Icons.AutoMirrored.Outlined.ArrowBack, stringResource(R.string.mexerica_files_back))
    }
    Text(stringResource(R.string.mexerica_my_storage_title), style = MaterialTheme.typography.titleLarge,
        modifier = Modifier.semantics { heading() })
}

/** The form: the services, the fields of the chosen one with their help, and one action that tests and saves. */
@Composable
internal fun MyStorageForm(
    services: List<OfferedService>,
    form: StorageForm,
    problems: Map<FormField, FormProblem>,
    busy: Boolean,
    refusal: Refusal?,
    onForm: (StorageForm) -> Unit,
    onCancel: (() -> Unit)?,
    onSubmit: () -> Unit,
) = Column(verticalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.testTag("mexerica-my-storage-form")) {
    Text(stringResource(R.string.mexerica_my_storage_intro), style = MaterialTheme.typography.bodyMedium)
    Text(stringResource(R.string.mexerica_my_storage_choose), style = MaterialTheme.typography.titleSmall,
        modifier = Modifier.semantics { heading() })
    Column(Modifier.selectableGroup()) {
        services.forEach { offered ->
            val selected = offered.service == form.service
            Row(
                Modifier.fillMaxWidth().heightIn(min = 48.dp)
                    .selectable(selected = selected, enabled = !busy, role = Role.RadioButton) {
                        if (!selected) onForm(form.copy(service = offered.service, address = ""))
                    }
                    .testTag("mexerica-my-storage-service-${offered.service.id}"),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                RadioButton(selected = selected, onClick = null, enabled = !busy)
                Text(offered.label, Modifier.padding(start = 12.dp).weight(1f), style = MaterialTheme.typography.bodyLarge)
                if (offered.testing) Surface(color = MaterialTheme.colorScheme.secondaryContainer, shape = MaterialTheme.shapes.small) {
                    Text(stringResource(R.string.mexerica_my_storage_testing), Modifier.padding(horizontal = 8.dp, vertical = 2.dp),
                        style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSecondaryContainer)
                }
            }
        }
    }
    val help = helpOf(form.service)
    if (form.service == StorageService.BUNNY) SummaryCard {
        Text(stringResource(R.string.mexerica_my_storage_help_bunny_warning), style = MaterialTheme.typography.bodySmall)
    }
    Field(R.string.mexerica_my_storage_bucket, form.bucket, help.bucket, problems[FormField.BUCKET], busy, "bucket") { onForm(form.copy(bucket = it)) }
    if (form.service.needsAddress) Field(R.string.mexerica_my_storage_address, form.address, help.place, problems[FormField.ADDRESS], busy, "address",
        keyboard = KeyboardType.Uri, serviceLabel = services.firstOrNull { it.service == form.service }?.label ?: form.service.label) { onForm(form.copy(address = it)) }
    else Field(R.string.mexerica_my_storage_region, form.region, help.place, problems[FormField.REGION], busy, "region") { onForm(form.copy(region = it)) }
    Field(R.string.mexerica_my_storage_key_id, form.keyId, help.keys, problems[FormField.KEY_ID], busy, "key-id") { onForm(form.copy(keyId = it)) }
    Field(R.string.mexerica_my_storage_secret, form.secret, if (form.changing) R.string.mexerica_my_storage_secret_again else null, problems[FormField.SECRET], busy, "secret", secret = true) { onForm(form.copy(secret = it)) }
    refusal?.let { RefusalNote(R.string.mexerica_my_storage_failed, it) }
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        Button(onClick = onSubmit, enabled = !busy, modifier = Modifier.heightIn(min = 48.dp).testTag("mexerica-my-storage-save")) {
            if (busy) CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp,
                color = MaterialTheme.colorScheme.onPrimary)
            Text(stringResource(if (busy) R.string.mexerica_my_storage_saving else R.string.mexerica_my_storage_save),
                Modifier.padding(start = if (busy) 8.dp else 0.dp))
        }
        if (onCancel != null) TextButton(onClick = onCancel, enabled = !busy) { Text(stringResource(R.string.mexerica_storage_cancel)) }
    }
}

@Composable
private fun Field(
    label: Int, value: String, help: Int?, problem: FormProblem?, busy: Boolean, tag: String,
    keyboard: KeyboardType = KeyboardType.Ascii, secret: Boolean = false, serviceLabel: String = "",
    onChange: (String) -> Unit,
) {
    val error = problem?.let { problemWords(it, serviceLabel) }
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        OutlinedTextField(
            value = value,
            onValueChange = onChange,
            label = { Text(stringResource(label)) },
            singleLine = true,
            enabled = !busy,
            isError = error != null,
            visualTransformation = if (secret) PasswordVisualTransformation() else androidx.compose.ui.text.input.VisualTransformation.None,
            keyboardOptions = KeyboardOptions(autoCorrectEnabled = false, keyboardType = if (secret) KeyboardType.Password else keyboard),
            supportingText = error?.let { { Text(it) } },
            modifier = Modifier.fillMaxWidth().testTag("mexerica-my-storage-$tag"),
        )
        if (help != null) Text(stringResource(help), style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
private fun problemWords(problem: FormProblem, serviceLabel: String): String = when (problem) {
    FormProblem.BUCKET -> stringResource(R.string.mexerica_my_storage_bucket_invalid)
    FormProblem.ADDRESS -> stringResource(R.string.mexerica_my_storage_address_invalid, serviceLabel)
    FormProblem.REGION -> stringResource(R.string.mexerica_my_storage_region_invalid)
    FormProblem.KEY_ID -> stringResource(R.string.mexerica_my_storage_key_id_invalid)
    FormProblem.SECRET -> stringResource(R.string.mexerica_my_storage_secret_invalid)
    FormProblem.SECRET_AGAIN -> stringResource(R.string.mexerica_my_storage_secret_again)
}

/** What failed, said by the screen, and below it the server's own words when it sent them. */
@Composable
internal fun RefusalNote(title: Int, refusal: Refusal) = Column(
    Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Assertive }.testTag("mexerica-my-storage-refusal"),
    verticalArrangement = Arrangement.spacedBy(2.dp),
) {
    Text(stringResource(title), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium)
    refusal.text?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
}

/** What is connected: the bucket and its service, the end of the key, a bucket to connect again, change and disconnect. */
@Composable
internal fun MyStorageConnected(
    connection: StorageConnection, serviceLabel: String, busy: Boolean, refusal: Refusal?,
    onChange: () -> Unit, onDisconnect: () -> Unit,
) = Column(verticalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.testTag("mexerica-my-storage-connected")) {
    SummaryCard {
        Text(stringResource(R.string.mexerica_my_storage_connected, connection.bucket, serviceLabel), style = MaterialTheme.typography.titleSmall)
        connection.keyTail?.let { Text(stringResource(R.string.mexerica_my_storage_key_tail, it), style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant) }
        if (connection.needsReconnect) Text(stringResource(R.string.mexerica_my_storage_reconnect), color = MaterialTheme.colorScheme.error,
            style = MaterialTheme.typography.bodyMedium, modifier = Modifier.testTag("mexerica-my-storage-reconnect"))
    }
    refusal?.let { RefusalNote(R.string.mexerica_my_storage_failed, it) }
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Button(onClick = onChange, enabled = !busy, modifier = Modifier.heightIn(min = 48.dp).testTag("mexerica-my-storage-change")) {
            Text(stringResource(R.string.mexerica_my_storage_change))
        }
        OutlinedButton(onClick = onDisconnect, enabled = !busy, modifier = Modifier.heightIn(min = 48.dp).testTag("mexerica-my-storage-disconnect")) {
            Text(stringResource(R.string.mexerica_my_storage_disconnect), color = MaterialTheme.colorScheme.error)
        }
    }
}

private class Help(val bucket: Int, val place: Int, val keys: Int)

private fun helpOf(service: StorageService) = when (service) {
    StorageService.R2 -> Help(R.string.mexerica_my_storage_help_r2_bucket, R.string.mexerica_my_storage_help_r2_address, R.string.mexerica_my_storage_help_r2_keys)
    StorageService.AWS -> Help(R.string.mexerica_my_storage_help_aws_bucket, R.string.mexerica_my_storage_help_aws_region, R.string.mexerica_my_storage_help_aws_keys)
    StorageService.B2 -> Help(R.string.mexerica_my_storage_help_b2_bucket, R.string.mexerica_my_storage_help_b2_address, R.string.mexerica_my_storage_help_b2_keys)
    StorageService.BUNNY -> Help(R.string.mexerica_my_storage_help_bunny_bucket, R.string.mexerica_my_storage_help_bunny_address, R.string.mexerica_my_storage_help_bunny_keys)
    StorageService.MAMUTE -> Help(R.string.mexerica_my_storage_help_mamute_bucket, R.string.mexerica_my_storage_help_mamute_address, R.string.mexerica_my_storage_help_mamute_keys)
}
