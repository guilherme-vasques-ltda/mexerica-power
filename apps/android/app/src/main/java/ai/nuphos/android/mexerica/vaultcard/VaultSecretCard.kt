package ai.nuphos.android.mexerica.vaultcard

import ai.nuphos.android.R
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.VaultApi
import ai.nuphos.android.mexerica.privateroom.PrivateRoomApi
import ai.nuphos.android.mexerica.vaulttrust.PrefsTrustStore
import ai.nuphos.android.mexerica.vaulttrust.VaultTrust
import ai.nuphos.android.model.ChatPart
import ai.nuphos.android.session.ChatSession
import ai.nuphos.android.ui.LocalAuthSession
import ai.nuphos.android.ui.theme.LocalDarkTheme
import ai.nuphos.android.ui.theme.WarningDark
import ai.nuphos.android.ui.theme.WarningLight
import ai.nuphos.android.vault.VaultKeys
import android.text.InputType
import android.view.inputmethod.EditorInfo
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.LockOpen
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.InterceptPlatformTextInput
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.platform.PlatformTextInputInterceptor
import androidx.compose.ui.platform.PlatformTextInputMethodRequest
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** What the card knows of the Vault: names and device keys only, never a value. */
internal sealed interface VaultView {
    data object Loading : VaultView
    /** [unconfirmed] names the device to confirm on this phone first, when [target] would go to no one. */
    data class Ready(val target: VaultSecretModel.Target?, val unconfirmed: String? = null) : VaultView
    data class Failed(val message: String) : VaultView
}

/**
 * Desktop's `VaultSecretCard` (MEP-529): the secret is sealed on this phone for the computer the Bot runs on
 * (or the devices an item of that name is already shared with) and saved to the person's Vault. The server
 * gets only ciphertext; the chat gets only the name. It seals only for devices confirmed on this phone (MEP-658). The value is
 * held in plain `remember` state, so it is never saved with the screen's state.
 */
@Composable
internal fun VaultSecretCard(part: ChatPart.Tool, reply: String?, session: ChatSession) {
    val request = part.secretRequest ?: return
    val name = request.name
    val token = LocalAuthSession.current.token
    val resources = LocalResources.current
    val scope = rememberCoroutineScope()
    var value by remember { mutableStateOf("") }
    var revealed by remember { mutableStateOf(false) }
    var saving by remember { mutableStateOf(false) }
    var sent by remember { mutableStateOf(false) }
    var dismissing by remember { mutableStateOf(false) }
    var dismissed by remember { mutableStateOf(false) }
    var failure by remember { mutableStateOf<String?>(null) }
    var view by remember(token, name) { mutableStateOf<VaultView>(VaultView.Loading) }

    fun message(e: Exception) = e.message ?: resources.getString(R.string.composer_unknown_error)
    val context = LocalContext.current
    val userId = LocalAuthSession.current.user?.id
    suspend fun readView(token: String, queue: Boolean = false): VaultView.Ready {
        val raw = VaultSecretModel.target(PrivateRoomApi(token).vaultDevices(), VaultApi(token).items(), name, session.runtimeId)
            ?: return VaultView.Ready(null)
        val me = userId?.let { VaultKeys(context, it).device() }
        val trust = VaultTrust(PrefsTrustStore(context, userId ?: ""))
        val usable = VaultSecretModel.confirmed(raw, me, trust, name, queue)
        return VaultView.Ready(usable, if (usable == null) raw.devices.first().name else null)
    }

    val open = !sent && !dismissed && reply == null
    LaunchedEffect(token, name, session.runtimeId, open) {
        if (token == null || !open) return@LaunchedEffect
        view = try { readView(token) } catch (e: CancellationException) { throw e } catch (e: Exception) { VaultView.Failed(message(e)) }
    }

    if (sent || reply?.startsWith(ChatPart.Tool.SecretRequest.savedReply(name)) == true)
        return VaultLine(Icons.Outlined.Lock, "$name · " + stringResource(R.string.mexerica_vault_card_saved))
    if (dismissed) return VaultLine(null, stringResource(R.string.mexerica_vault_card_dismissed))
    if (reply != null) return VaultLine(Icons.Outlined.LockOpen, stringResource(R.string.mexerica_vault_card_closed))

    val target = (view as? VaultView.Ready)?.target
    val blocked = when {
        !session.isOwner -> stringResource(R.string.composer_secret_owner_only)
        session.isStreaming -> stringResource(R.string.composer_secret_busy)
        else -> null
    }
    val interactive = token != null && blocked == null && !saving && !dismissing
    val canSave = interactive && target != null && value.isNotEmpty()

    fun save() {
        if (!canSave || token == null) return
        val secret = value
        saving = true
        failure = null
        scope.launch {
            try {
                // Read again at save time, as Desktop does: the item may have changed since the card opened.
                val read = readView(token, queue = true).also { view = it }
                val fresh = read.target ?: throw IllegalStateException(
                    read.unconfirmed?.let { resources.getString(R.string.mexerica_vault_card_confirm_first, it) }
                        ?: resources.getString(R.string.mexerica_vault_card_no_target))
                val (ciphertext, keys) = withContext(Dispatchers.Default) { VaultSecretModel.seal(name, secret, fresh) }
                VaultApi(token).put(name, ciphertext, keys, fresh.updatedAt)
                value = ""
                runCatching { AgentChatApi.resolveDecision(token, session.teamId, session.sessionId, part.decisionRequestId) }
                session.send(VaultSecretModel.savedReply(name))
                sent = true
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                failure = resources.getString(R.string.mexerica_vault_card_failed, message(e))
            } finally {
                saving = false
            }
        }
    }

    fun dismiss() {
        if (!interactive || token == null) return
        dismissing = true
        failure = null
        scope.launch {
            try {
                AgentChatApi.dismissDecision(token, session.teamId, session.sessionId, part.decisionRequestId, null)
                dismissed = true
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                failure = message(e)
            } finally {
                dismissing = false
            }
        }
    }

    VaultSecretCardBody(
        toolCallId = part.toolCallId,
        name = name,
        reason = request.reason,
        conversation = session.title.takeIf { it.isNotBlank() },
        view = view,
        value = value,
        onValue = { value = it },
        revealed = revealed,
        onReveal = { revealed = !revealed },
        interactive = interactive,
        canSave = canSave,
        saving = saving,
        blocked = blocked,
        failure = failure,
        onSave = ::save,
        onCancel = ::dismiss,
    )
}

@Composable
internal fun VaultSecretCardBody(
    toolCallId: String,
    name: String,
    reason: String,
    conversation: String?,
    view: VaultView,
    value: String,
    onValue: (String) -> Unit,
    revealed: Boolean,
    onReveal: () -> Unit,
    interactive: Boolean,
    canSave: Boolean,
    saving: Boolean,
    blocked: String?,
    failure: String?,
    onSave: () -> Unit,
    onCancel: () -> Unit,
) {
    val warning = if (LocalDarkTheme.current) WarningDark else WarningLight
    val secondary = MaterialTheme.colorScheme.onSurfaceVariant
    val target = (view as? VaultView.Ready)?.target
    Surface(
        shape = MaterialTheme.shapes.large,
        color = MaterialTheme.colorScheme.surfaceContainerLow,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = Modifier.fillMaxWidth().testTag("vault-secret-card:$toolCallId"),
    ) {
        Column {
            Row(Modifier.padding(horizontal = 14.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Box(Modifier.size(8.dp).background(warning, CircleShape))
                Text(stringResource(R.string.mexerica_vault_card_title), style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
            }
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                val small = MaterialTheme.typography.bodySmall
                conversation?.let { Text(stringResource(R.string.mexerica_vault_card_requested_in, it), style = small, color = secondary) }
                Text(stringResource(R.string.mexerica_vault_card_saves), style = small, color = secondary)
                when {
                    target?.replaces == true -> Text(stringResource(R.string.mexerica_vault_card_who_existing), style = small, color = secondary)
                    target != null -> Text(stringResource(R.string.mexerica_vault_card_who_new, target.devices.first().name), style = small, color = secondary)
                }
                if (reason.isNotEmpty()) Text("# $reason", style = small, fontFamily = FontFamily.Monospace, color = secondary,
                    modifier = Modifier.padding(top = 4.dp))
                Row(Modifier.padding(top = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("$name =", style = MaterialTheme.typography.bodyMedium, fontFamily = FontFamily.Monospace)
                    NoKeyboardLearning {
                        OutlinedTextField(
                            value = value,
                            onValueChange = onValue,
                            enabled = interactive,
                            singleLine = true,
                            placeholder = { Text(stringResource(R.string.mexerica_vault_card_placeholder)) },
                            textStyle = MaterialTheme.typography.bodyMedium.copy(fontFamily = FontFamily.Monospace),
                            visualTransformation = if (revealed) VisualTransformation.None else PasswordVisualTransformation(),
                            keyboardOptions = KeyboardOptions(
                                capitalization = KeyboardCapitalization.None,
                                autoCorrectEnabled = false,
                                keyboardType = KeyboardType.Password,
                                imeAction = ImeAction.Done,
                            ),
                            keyboardActions = KeyboardActions(onDone = { onSave() }),
                            trailingIcon = {
                                IconButton(onClick = onReveal, modifier = Modifier.testTag("vault-secret-reveal:$toolCallId")) {
                                    Icon(if (revealed) Icons.Outlined.VisibilityOff else Icons.Outlined.Visibility,
                                        stringResource(if (revealed) R.string.mexerica_vault_card_hide else R.string.mexerica_vault_card_reveal))
                                }
                            },
                            modifier = Modifier.weight(1f).testTag("vault-secret-value:$toolCallId"),
                        )
                    }
                }
                if (target?.replaces == true) Text(stringResource(R.string.mexerica_vault_card_exists), style = small, color = warning)
                when {
                    view is VaultView.Ready && target == null && view.unconfirmed != null ->
                        Text(stringResource(R.string.mexerica_vault_card_confirm_first, view.unconfirmed), style = small, color = warning)
                    view is VaultView.Ready && target == null ->
                        Text(stringResource(R.string.mexerica_vault_card_no_target), style = small, color = MaterialTheme.colorScheme.error)
                    view is VaultView.Failed ->
                        Text(stringResource(R.string.mexerica_vault_card_failed, view.message), style = small, color = MaterialTheme.colorScheme.error)
                }
                failure?.let { Text(it, style = small, color = MaterialTheme.colorScheme.error) }
                blocked?.let { Text(it, style = small, color = secondary) }
            }
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            Row(Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(stringResource(R.string.mexerica_vault_card_footer), style = MaterialTheme.typography.labelSmall, color = secondary,
                    modifier = Modifier.weight(1f))
                OutlinedButton(onClick = onCancel, enabled = interactive) { Text(stringResource(R.string.mexerica_vault_card_cancel)) }
                Button(onClick = onSave, enabled = canSave, modifier = Modifier.testTag("vault-secret-save:$toolCallId")) {
                    Text(stringResource(when {
                        saving -> R.string.mexerica_vault_card_saving
                        target?.replaces == true -> R.string.mexerica_vault_card_replace
                        else -> R.string.mexerica_vault_card_save
                    }))
                }
            }
        }
    }
}

/** The answered card: one line, no field. */
@Composable
private fun VaultLine(icon: ImageVector?, text: String) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        icon?.let { Icon(it, null, Modifier.size(14.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant) }
        Text(text, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@OptIn(ExperimentalComposeUiApi::class)
@Composable
private fun NoKeyboardLearning(content: @Composable () -> Unit) {
    val interceptor = remember {
        PlatformTextInputInterceptor { request, next ->
            next.startInputMethod(object : PlatformTextInputMethodRequest by request {
                override fun createInputConnection(outAttributes: EditorInfo) =
                    request.createInputConnection(outAttributes).also {
                        outAttributes.imeOptions = outAttributes.imeOptions or EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING
                        outAttributes.inputType = outAttributes.inputType or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
                    }
            })
        }
    }
    InterceptPlatformTextInput(interceptor, content)
}
