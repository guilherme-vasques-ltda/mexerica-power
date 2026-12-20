package ai.nuphos.android.mexerica.files

import ai.nuphos.android.R
import ai.nuphos.android.ui.chat.SummaryCard
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.material.icons.outlined.ExpandLess
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material3.HorizontalDivider
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.automirrored.outlined.OpenInNew
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.unit.Dp
import coil3.compose.AsyncImage
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.offset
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
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.collapse
import androidx.compose.ui.semantics.expand
import androidx.compose.ui.semantics.contentDescription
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
internal fun MyStoragePage(api: BotStorageApi, modifier: Modifier = Modifier, onBack: () -> Unit) {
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

    val loaded = page
    val typing = form
    fun submit() {
        val shown = loaded ?: return
        val typed = form ?: return
        checked = true
        if (typed.problems().isEmpty()) act {
            val saved = api.saveConnection(typed)
            android.widget.Toast.makeText(context, R.string.mexerica_my_storage_connected_done, android.widget.Toast.LENGTH_SHORT).show()
            page = shown.copy(connection = saved)
            form = null
            checked = false
        }
    }
    Column(modifier.fillMaxWidth().testTag("mexerica-my-storage")) {
        PageHeader(onBack)
        Column(Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState()).padding(top = 8.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)) { when {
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
        } }
        if (loaded != null && typing != null) SaveBar(busy,
            onCancel = if (loaded.connection != null) ({ form = null; refusal = null }) else null, onSubmit = ::submit)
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
private fun PageHeader(onBack: () -> Unit) = Row(Modifier.offset(x = (-12).dp), verticalAlignment = Alignment.CenterVertically) {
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
) = Column(verticalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.testTag("mexerica-my-storage-form")) {
    Text(stringResource(R.string.mexerica_my_storage_intro), style = MaterialTheme.typography.bodyMedium)
    Text(stringResource(R.string.mexerica_my_storage_choose), style = MaterialTheme.typography.titleSmall,
        modifier = Modifier.padding(top = 12.dp).semantics { heading() })
    Text(stringResource(R.string.mexerica_my_storage_no_account), style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant)
    Column(Modifier.selectableGroup(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        services.forEach { offered ->
            ServiceCard(offered, selected = offered.service == form.service, busy = busy) {
                onForm(form.copy(service = offered.service, address = ""))
            }
        }
    }
    val help = helpOf(form.service)
    val serviceLabel = services.firstOrNull { it.service == form.service }?.label ?: form.service.label
    ConnectSteps(form.service, serviceLabel)
    if (form.service == StorageService.BUNNY) SummaryCard {
        Text(stringResource(R.string.mexerica_my_storage_help_bunny_warning), style = MaterialTheme.typography.bodySmall)
    }
    Column(Modifier.padding(top = 12.dp), verticalArrangement = Arrangement.spacedBy(24.dp)) {
    Field(R.string.mexerica_my_storage_bucket, form.bucket, help.bucket, problems[FormField.BUCKET], busy, "bucket",
        example = StorageGuides.BUCKET_EXAMPLE) { onForm(form.copy(bucket = it)) }
    if (form.service.needsAddress) Field(R.string.mexerica_my_storage_address, form.address, help.place, problems[FormField.ADDRESS], busy, "address",
        keyboard = KeyboardType.Uri, serviceLabel = serviceLabel, example = StorageGuides.placeExample(form.service)) { onForm(form.copy(address = it)) }
    else Field(R.string.mexerica_my_storage_region, form.region, help.place, problems[FormField.REGION], busy, "region",
        example = StorageGuides.placeExample(form.service)) { onForm(form.copy(region = it)) }
    Field(R.string.mexerica_my_storage_key_id, form.keyId, help.keys, problems[FormField.KEY_ID], busy, "key-id",
        example = StorageGuides.keyExample(form.service)) { onForm(form.copy(keyId = it)) }
    Field(R.string.mexerica_my_storage_secret, form.secret, if (form.changing) R.string.mexerica_my_storage_secret_again else null, problems[FormField.SECRET], busy, "secret", secret = true,
        collapsible = false) { onForm(form.copy(secret = it)) }
    }
    refusal?.let { RefusalNote(R.string.mexerica_my_storage_failed, it) }
}

/** Test and save, kept below the scrolling form so it never leaves the screen. */
@Composable
private fun SaveBar(busy: Boolean, onCancel: (() -> Unit)?, onSubmit: () -> Unit) = Column {
    HorizontalDivider(color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.08f))
    Row(Modifier.fillMaxWidth().imePadding().navigationBarsPadding().padding(vertical = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        Button(onClick = onSubmit, enabled = !busy, modifier = Modifier.weight(1f).heightIn(min = 48.dp).testTag("mexerica-my-storage-save")) {
            if (busy) CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp,
                color = MaterialTheme.colorScheme.onPrimary)
            Text(stringResource(if (busy) R.string.mexerica_my_storage_saving else R.string.mexerica_my_storage_save),
                Modifier.padding(start = if (busy) 8.dp else 0.dp), maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        if (onCancel != null) TextButton(onClick = onCancel, enabled = !busy, modifier = Modifier.heightIn(min = 48.dp)) {
            Text(stringResource(R.string.mexerica_storage_cancel))
        }
    }
}

@Composable
private fun Field(
    label: Int, value: String, help: Int?, problem: FormProblem?, busy: Boolean, tag: String,
    keyboard: KeyboardType = KeyboardType.Ascii, secret: Boolean = false, serviceLabel: String = "", example: String? = null,
    collapsible: Boolean = true,
    onChange: (String) -> Unit,
) {
    val error = problem?.let { problemWords(it, serviceLabel) }
    val name = stringResource(label)
    var helpOpen by remember(help) { mutableStateOf(false) }
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(name, style = MaterialTheme.typography.labelLarge, modifier = Modifier.clearAndSetSemantics {})
        OutlinedTextField(
            value = value,
            onValueChange = onChange,
            placeholder = example?.let { { Text(stringResource(R.string.mexerica_my_storage_example, it)) } },
            singleLine = true,
            enabled = !busy,
            isError = error != null,
            visualTransformation = if (secret) PasswordVisualTransformation() else androidx.compose.ui.text.input.VisualTransformation.None,
            keyboardOptions = KeyboardOptions(autoCorrectEnabled = false, keyboardType = if (secret) KeyboardType.Password else keyboard),
            supportingText = error?.let { { Text(it) } },
            modifier = Modifier.fillMaxWidth().semantics { contentDescription = name }.testTag("mexerica-my-storage-$tag"),
        )
        when {
            help == null -> Unit
            !collapsible -> Text(stringResource(help), style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant)
            else -> {
                TextButton(onClick = { helpOpen = !helpOpen }, contentPadding = PaddingValues(horizontal = 0.dp),
                    modifier = Modifier.heightIn(min = 48.dp).semantics { if (helpOpen) collapse { helpOpen = false; true } else expand { helpOpen = true; true } }
                        .testTag("mexerica-my-storage-$tag-where")) {
                    Text(stringResource(R.string.mexerica_my_storage_where))
                    Icon(if (helpOpen) Icons.Outlined.ExpandLess else Icons.Outlined.ExpandMore, null, Modifier.padding(start = 4.dp).size(18.dp))
                }
                AnimatedVisibility(helpOpen) {
                    Text(stringResource(help), style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.testTag("mexerica-my-storage-$tag-help"))
                }
            }
        }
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
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
            StorageService.of(connection.service)?.let { StorageLogo(it, 40.dp) }
            Text(stringResource(R.string.mexerica_my_storage_connected, connection.bucket, serviceLabel), style = MaterialTheme.typography.titleSmall,
                modifier = Modifier.weight(1f))
        }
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

/** A service as a card: its mark on a white tile, its name, who it is good for, and a radio. */
@Composable
private fun ServiceCard(offered: OfferedService, selected: Boolean, busy: Boolean, onSelect: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    Surface(
        shape = RoundedCornerShape(12.dp),
        color = if (selected) colors.primary.copy(alpha = 0.06f) else colors.surface,
        border = BorderStroke(if (selected) 2.dp else 1.dp, if (selected) colors.primary else colors.outlineVariant),
        modifier = Modifier.fillMaxWidth()
            .selectable(selected = selected, enabled = !busy, role = Role.RadioButton) { if (!selected) onSelect() }
            .testTag("mexerica-my-storage-service-${offered.service.id}"),
    ) {
        Row(Modifier.padding(12.dp).heightIn(min = 48.dp), horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically) {
            StorageLogo(offered.service, 40.dp)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(offered.label, style = MaterialTheme.typography.titleSmall)
                    if (offered.testing) Surface(color = colors.secondaryContainer, shape = MaterialTheme.shapes.small) {
                        Text(stringResource(R.string.mexerica_my_storage_testing), Modifier.padding(horizontal = 8.dp, vertical = 2.dp),
                            style = MaterialTheme.typography.labelSmall, color = colors.onSecondaryContainer)
                    }
                }
                Text(stringResource(pitchOf(offered.service)), style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant)
            }
            RadioButton(selected = selected, onClick = null, enabled = !busy)
        }
    }
}

/** A service's mark on a white tile with a border, the same in light and dark. */
@Composable
internal fun StorageLogo(service: StorageService, size: Dp) {
    val shape = RoundedCornerShape(size / 4)
    Box(Modifier.size(size).clip(shape).background(Color.White).border(1.dp, Color(0x1F000000), shape),
        contentAlignment = Alignment.Center) {
        AsyncImage(model = StorageGuides.logo(service), imageLoader = ai.nuphos.android.ui.components.agentImageLoader(),
            contentDescription = null, modifier = Modifier.size(size * 0.65f))
    }
}

/** The three short steps to connect the chosen service, and the link to its guide in the browser. */
@Composable
private fun ConnectSteps(service: StorageService, serviceLabel: String) {
    val uri = LocalUriHandler.current
    val locale = LocalConfiguration.current.locales[0]
    val colors = MaterialTheme.colorScheme
    Column(Modifier.fillMaxWidth().padding(top = 12.dp).testTag("mexerica-my-storage-steps"), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(stringResource(R.string.mexerica_my_storage_how_to_connect, serviceLabel), style = MaterialTheme.typography.titleSmall,
            modifier = Modifier.semantics { heading() })
        stepsOf(service).forEachIndexed { index, step ->
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Top) {
                Box(Modifier.size(24.dp).clip(CircleShape).background(colors.surfaceVariant), contentAlignment = Alignment.Center) {
                    Text("${index + 1}", style = MaterialTheme.typography.labelMedium, color = colors.onSurfaceVariant)
                }
                Text(stringResource(step), style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f).padding(top = 2.dp))
            }
        }
        TextButton(onClick = { uri.openUri(StorageGuides.url(service, locale)) },
            contentPadding = PaddingValues(horizontal = 0.dp),
            modifier = Modifier.heightIn(min = 48.dp).testTag("mexerica-my-storage-guide")) {
            Text(stringResource(R.string.mexerica_my_storage_get_keys))
            Icon(Icons.AutoMirrored.Outlined.OpenInNew, null, Modifier.padding(start = 6.dp).size(16.dp))
        }
    }
}

private fun pitchOf(service: StorageService) = when (service) {
    StorageService.R2 -> R.string.mexerica_my_storage_pitch_r2
    StorageService.AWS -> R.string.mexerica_my_storage_pitch_aws
    StorageService.B2 -> R.string.mexerica_my_storage_pitch_b2
    StorageService.BUNNY -> R.string.mexerica_my_storage_pitch_bunny
    StorageService.MAMUTE -> R.string.mexerica_my_storage_pitch_mamute
}

private fun stepsOf(service: StorageService) = when (service) {
    StorageService.R2 -> listOf(R.string.mexerica_my_storage_step_r2_1, R.string.mexerica_my_storage_step_r2_2, R.string.mexerica_my_storage_step_r2_3)
    StorageService.AWS -> listOf(R.string.mexerica_my_storage_step_aws_1, R.string.mexerica_my_storage_step_aws_2, R.string.mexerica_my_storage_step_aws_3)
    StorageService.B2 -> listOf(R.string.mexerica_my_storage_step_b2_1, R.string.mexerica_my_storage_step_b2_2, R.string.mexerica_my_storage_step_b2_3)
    StorageService.BUNNY -> listOf(R.string.mexerica_my_storage_step_bunny_1, R.string.mexerica_my_storage_step_bunny_2, R.string.mexerica_my_storage_step_bunny_3)
    StorageService.MAMUTE -> listOf(R.string.mexerica_my_storage_step_mamute_1, R.string.mexerica_my_storage_step_mamute_2, R.string.mexerica_my_storage_step_mamute_3)
}

private class Help(val bucket: Int, val place: Int, val keys: Int)

private fun helpOf(service: StorageService) = when (service) {
    StorageService.R2 -> Help(R.string.mexerica_my_storage_help_r2_bucket, R.string.mexerica_my_storage_help_r2_address, R.string.mexerica_my_storage_help_r2_keys)
    StorageService.AWS -> Help(R.string.mexerica_my_storage_help_aws_bucket, R.string.mexerica_my_storage_help_aws_region, R.string.mexerica_my_storage_help_aws_keys)
    StorageService.B2 -> Help(R.string.mexerica_my_storage_help_b2_bucket, R.string.mexerica_my_storage_help_b2_address, R.string.mexerica_my_storage_help_b2_keys)
    StorageService.BUNNY -> Help(R.string.mexerica_my_storage_help_bunny_bucket, R.string.mexerica_my_storage_help_bunny_address, R.string.mexerica_my_storage_help_bunny_keys)
    StorageService.MAMUTE -> Help(R.string.mexerica_my_storage_help_mamute_bucket, R.string.mexerica_my_storage_help_mamute_address, R.string.mexerica_my_storage_help_mamute_keys)
}
