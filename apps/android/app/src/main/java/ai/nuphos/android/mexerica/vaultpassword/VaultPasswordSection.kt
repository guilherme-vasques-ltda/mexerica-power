package ai.nuphos.android.mexerica.vaultpassword

import ai.nuphos.android.R
import ai.nuphos.android.data.NuphosApi
import ai.nuphos.android.data.VaultDevice
import android.content.res.Resources
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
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
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** The words for a failure: the app's own for a refusal, the server's translated text, else a general line. */
internal fun vaultPasswordError(e: Exception, resources: Resources, fallback: Int): String = when {
    e is VaultPassword.Refused -> when (e.reason) {
        VaultPassword.Reason.NOT_IN_VAULT -> resources.getString(R.string.vault_password_error_not_in_vault)
        VaultPassword.Reason.MISMATCH -> resources.getString(R.string.vault_password_error_mismatch)
        VaultPassword.Reason.TOO_SHORT -> resources.getString(R.string.vault_password_error_too_short, VaultPasswordCrypto.MIN_PASSWORD_LENGTH)
        VaultPassword.Reason.INCOMPLETE_KEY -> resources.getString(R.string.vault_password_error_incomplete)
        VaultPassword.Reason.TYPE_CURRENT_FIRST -> resources.getString(R.string.vault_password_error_type_current)
        VaultPassword.Reason.NO_PASSWORD -> resources.getString(R.string.vault_password_error_no_password)
        VaultPassword.Reason.WRONG_PASSWORD -> resources.getString(R.string.vault_password_error_wrong)
        VaultPassword.Reason.ITEMS_LEFT -> resources.getString(R.string.vault_error_password_items_left)
        VaultPassword.Reason.LOCKED -> resources.getString(R.string.vault_password_error_locked)
    }
    e is NuphosApi.Failure -> e.message ?: resources.getString(fallback)
    else -> resources.getString(fallback)
}

/**
 * The Vault password on the Vault page (MEP-1017), shown only when the server announces it; otherwise
 * [fallback], today's approval by another device, is all there is. A phone waiting to join types the password
 * and is in, with approval under "Other ways". A phone in the Vault creates the password, types it once, or
 * changes it. Each time the page reads the device list again ([listed]) it syncs, at most once a minute,
 * when the keys open without asking for the lock screen; [folded], it does that and draws nothing. [onWaiting]
 * says whether this phone, already in the Vault, still has the password to type.
 */
@Composable
fun VaultPasswordSection(
    service: VaultPassword,
    mine: VaultDevice,
    listed: Any?,
    enabled: Boolean,
    onJoined: () -> Unit,
    folded: Boolean = false,
    onWaiting: (Boolean) -> Unit = {},
    fallback: @Composable () -> Unit,
) {
    var status by remember(service) { mutableStateOf<VaultPasswordStatus?>(null) }
    var reload by remember(service) { mutableIntStateOf(0) }
    LaunchedEffect(service, listed, reload) {
        status = try { service.status() } catch (e: CancellationException) { throw e } catch (_: Exception) { null }
        service.syncIfDue()
    }
    val current = status
    if (!mine.enrolled) {
        if (current?.available == true && current.set) JoinCard(service, enabled, onJoined, fallback)
        else {
            fallback()
            if (current?.available == true) Hint(stringResource(R.string.vault_password_none_yet))
        }
        return
    }
    val toType = current?.available == true && current.set && !(current.unlockedHere || current.keptHere)
    LaunchedEffect(toType) { onWaiting(toType) }
    if (current?.available != true || folded) return
    var editing by remember(service) { mutableStateOf(false) }
    var saved by remember(service) { mutableStateOf<Int?>(null) }
    val done: () -> Unit = {
        saved = if (current.set) R.string.vault_password_changed_done else R.string.vault_password_created
        editing = false; reload += 1
    }
    when {
        editing -> Card {
            Text(stringResource(if (current.set) R.string.vault_password_change_title else R.string.vault_password_create_title),
                style = MaterialTheme.typography.titleSmall)
            VaultPasswordForm(service, changing = current.set, onDone = done, onCancel = { editing = false })
        }
        !current.set -> Card {
            Text(stringResource(R.string.vault_password_create_title), style = MaterialTheme.typography.titleSmall)
            Hint(stringResource(R.string.vault_password_create_body))
            Button(onClick = { editing = true }, enabled = enabled) { Text(stringResource(R.string.vault_password_create)) }
        }
        toType -> Card {
            Text(stringResource(R.string.vault_password_type_once), style = MaterialTheme.typography.titleSmall)
            Hint(stringResource(R.string.vault_password_type_once_body))
            PasswordInput(service, enabled, stringResource(R.string.vault_password_confirm)) { reload++ }
        }
        else -> Card {
            Text(stringResource(R.string.vault_password_on), style = MaterialTheme.typography.titleSmall)
            saved?.let { Text(stringResource(it), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.primary) }
            Hint(stringResource(R.string.vault_password_on_body))
            OutlinedButton(onClick = { saved = null; editing = true }, enabled = enabled) { Text(stringResource(R.string.vault_password_change)) }
        }
    }
}

@Composable
private fun JoinCard(service: VaultPassword, enabled: Boolean, onJoined: () -> Unit, fallback: @Composable () -> Unit) {
    var others by remember { mutableStateOf(false) }
    Card {
        Text(stringResource(R.string.vault_password_join_body), style = MaterialTheme.typography.bodyMedium)
        PasswordInput(service, enabled, stringResource(R.string.vault_password_open), onJoined)
        TextButton(onClick = { others = !others }) { Text(stringResource(R.string.vault_password_other_ways)) }
        if (others) fallback()
    }
}

/** Types the password on this phone: it joins the Vault, or confirms the password is the person's own. */
@Composable
private fun PasswordInput(service: VaultPassword, enabled: Boolean, label: String, onDone: () -> Unit) {
    val scope = rememberCoroutineScope()
    val resources = LocalResources.current
    var secret by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var accepted by remember { mutableStateOf(false) }
    OutlinedTextField(
        secret, { secret = it; error = null }, singleLine = true, modifier = Modifier.fillMaxWidth(),
        label = { Text(stringResource(R.string.vault_password_label)) },
        visualTransformation = PasswordVisualTransformation(),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
        isError = error != null,
        supportingText = error?.let { { Text(it) } },
    )
    Button(
        onClick = {
            busy = true; error = null
            scope.launch {
                try {
                    service.unlock(secret)
                    secret = ""; accepted = true
                    onDone()
                } catch (e: CancellationException) { throw e
                } catch (e: Exception) { error = vaultPasswordError(e, resources, R.string.vault_password_could_not_open)
                } finally { busy = false }
            }
        },
        enabled = enabled && !busy && secret.isNotEmpty(),
    ) { Text(if (busy) stringResource(R.string.vault_password_checking) else label) }
    if (accepted) Hint(stringResource(R.string.vault_password_accepted))
}

/** Creating or changing the password: the person's own first, with a meter and an example; a generated key, stronger, is the other way. */
@Composable
private fun VaultPasswordForm(service: VaultPassword, changing: Boolean, onDone: () -> Unit, onCancel: () -> Unit) {
    val scope = rememberCoroutineScope()
    val resources = LocalResources.current
    var kind by remember { mutableStateOf(VaultPasswordCrypto.PASSWORD) }
    var password by remember { mutableStateOf("") }
    var again by remember { mutableStateOf("") }
    var generated by remember { mutableStateOf("") }
    var saved by remember { mutableStateOf(false) }
    var fresh by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val ready = if (kind == VaultPasswordCrypto.PASSWORD) PasswordStrength.strongEnough(password) && password == again
        else generated.isNotEmpty() && saved

    Hint(stringResource(R.string.vault_password_warning))
    if (kind == VaultPasswordCrypto.PASSWORD) {
        OutlinedTextField(
            password, { password = it; error = null }, singleLine = true, modifier = Modifier.fillMaxWidth(),
            label = { Text(stringResource(R.string.vault_password_label)) },
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
        )
        Meter(password)
        Hint(stringResource(R.string.vault_password_hint, VaultPasswordCrypto.MIN_PASSWORD_LENGTH, stringResource(R.string.vault_password_example)))
        OutlinedTextField(
            again, { again = it; error = null }, singleLine = true, modifier = Modifier.fillMaxWidth(),
            label = { Text(stringResource(R.string.vault_password_again)) },
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
            isError = again.isNotEmpty() && again != password,
        )
        TextButton(onClick = { generated = service.newRecoveryKey(); saved = false; kind = VaultPasswordCrypto.GENERATED }) {
            Text(stringResource(R.string.vault_password_use_generated))
        }
    } else {
        Text(stringResource(R.string.vault_password_generated_body), style = MaterialTheme.typography.bodyMedium)
        SelectionContainer { Text(generated, style = MaterialTheme.typography.titleMedium, fontFamily = FontFamily.Monospace) }
        CheckRow(saved, { saved = it }, stringResource(R.string.vault_password_saved_key))
        TextButton(onClick = { kind = VaultPasswordCrypto.PASSWORD }) { Text(stringResource(R.string.vault_password_own_instead)) }
    }
    if (changing) CheckRow(fresh, { fresh = it }, stringResource(R.string.vault_password_seen))
    error?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium) }
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Button(
            onClick = {
                busy = true; error = null
                scope.launch {
                    try {
                        service.create(kind, if (kind == VaultPasswordCrypto.PASSWORD) password else generated, fresh)
                        password = ""; again = ""; generated = ""
                        onDone()
                    } catch (e: CancellationException) { throw e
                    } catch (e: Exception) { error = vaultPasswordError(e, resources, R.string.vault_password_could_not_save)
                    } finally { busy = false }
                }
            },
            enabled = ready && !busy,
        ) {
            Text(when {
                busy -> stringResource(R.string.vault_password_saving)
                changing -> stringResource(R.string.vault_password_change)
                else -> stringResource(R.string.vault_password_create)
            })
        }
        OutlinedButton(onClick = onCancel, enabled = !busy) { Text(stringResource(R.string.cancel)) }
    }
}

private val STRENGTH = listOf(
    R.string.vault_password_strength_0, R.string.vault_password_strength_1, R.string.vault_password_strength_2,
    R.string.vault_password_strength_3, R.string.vault_password_strength_4,
)

@Composable
private fun Meter(password: String) {
    val score = PasswordStrength.of(password)
    val color = when (score) {
        0, 1 -> MaterialTheme.colorScheme.error
        2 -> MaterialTheme.colorScheme.tertiary
        else -> MaterialTheme.colorScheme.primary
    }
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            for (step in 1..4) Box(
                Modifier.weight(1f).height(4.dp)
                    .background(if (score >= step) color else MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(2.dp)),
            )
        }
        Text(stringResource(STRENGTH[score]), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
private fun CheckRow(checked: Boolean, onChange: (Boolean) -> Unit, label: String) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Checkbox(checked, onChange)
        Text(label, style = MaterialTheme.typography.bodyMedium)
    }
}

@Composable
private fun Hint(text: String) {
    Text(text, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
}

@Composable
private fun Card(content: @Composable () -> Unit) {
    Surface(shape = RoundedCornerShape(16.dp), color = MaterialTheme.colorScheme.surfaceContainerLow) {
        Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) { content() }
    }
}
