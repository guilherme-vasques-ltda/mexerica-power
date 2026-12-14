package ai.nuphos.android.mexerica.vaultrestart

import ai.nuphos.android.R
import ai.nuphos.android.data.NuphosApi
import ai.nuphos.android.data.VaultDevice
import ai.nuphos.android.mexerica.vaultrestart.VaultRestartFlow.Stage
import ai.nuphos.android.ui.profile.PushedPage
import ai.nuphos.android.vault.VaultKeys
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** [VaultRestartFlow.reconcile] when a page opens: a failure leaves the held key for the next time. */
suspend fun reconcileOnOpen(routes: VaultRestartRoutes, keys: RestartKeys): Boolean =
    try { VaultRestartFlow.reconcile(routes, keys) } catch (e: CancellationException) { throw e } catch (_: Exception) { false }

/** Whether the Vault page offers starting again: the server announces it and this phone is not in the Vault. */
fun restartOffered(announced: Boolean, mine: VaultDevice?) = announced && mine?.enrolled != true

/** The line on the Vault page, in the state where this phone is not in the Vault (MEP-731). */
@Composable
fun VaultRestartEntry(enabled: Boolean, onOpen: () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(stringResource(R.string.vault_restart_entry_body), style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant)
        TextButton(onClick = onOpen, enabled = enabled) { Text(stringResource(R.string.vault_restart_title)) }
    }
}

/**
 * Starting the Vault again on this phone (MEP-731): what it means, the proof, the new key and what happened.
 * [onClose] gets true once the Vault was started again, so the Vault page reads this phone's new key.
 */
@Composable
fun VaultRestartPage(flow: VaultRestartFlow, secure: Boolean, onClose: (done: Boolean) -> Unit) {
    val context = LocalContext.current
    val resources = LocalResources.current
    val scope = rememberCoroutineScope()
    var stage by remember(flow) { mutableStateOf(flow.stage) }
    var busy by remember(flow) { mutableStateOf(false) }
    var error by remember(flow) { mutableStateOf<String?>(null) }
    var inBrowser by remember(flow) { mutableStateOf(false) }

    LaunchedEffect(flow) {
        val found = try { flow.reconcile() } catch (e: CancellationException) { throw e } catch (_: Exception) { false }
        if (found) onClose(true)
    }

    fun run(block: suspend () -> Unit) {
        busy = true; error = null
        scope.launch {
            try { block() }
            catch (e: CancellationException) { throw e }
            catch (e: NuphosApi.Failure.Unauthorized) { error = e.message }
            catch (e: Exception) { error = (e as? NuphosApi.Failure)?.message ?: resources.getString(R.string.vault_failed) }
            finally { stage = flow.stage; busy = false }
        }
    }

    // Back from the browser: ask which steps are left.
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    DisposableEffect(lifecycle, flow) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME && inBrowser) { inBrowser = false; run { flow.returnedFromBrowser() } }
        }
        lifecycle.addObserver(observer)
        onDispose { lifecycle.removeObserver(observer) }
    }

    fun unlockThen(block: () -> Unit) = run {
        if (!VaultKeys.authenticate(context, resources.getString(R.string.vault_unlock))) return@run
        block()
    }

    PushedPage(stringResource(R.string.vault_restart_title), { onClose(stage is Stage.Done) }) {
        Column(
            Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 24.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            when (val current = stage) {
                Stage.Warning -> Warning(flow, secure, busy) { flow.accept(); stage = flow.stage }
                Stage.Method -> Methods(busy) { method -> run { flow.choose(method) } }
                is Stage.Proving -> Proving(current, busy,
                    onAnswer = { password, mfa, email -> run { flow.answer(password, mfa, email) } },
                    onSend = { run { flow.sendEmailCode() } },
                    onBrowser = { url ->
                        try { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE)); inBrowser = true }
                        catch (_: ActivityNotFoundException) { error = resources.getString(R.string.vault_failed) }
                    },
                    onBack = { run { flow.returnedFromBrowser() } },
                    onOther = { flow.chooseAgain(); stage = flow.stage; error = null })
                is Stage.Ready -> {
                    Text(stringResource(R.string.vault_restart_finish_body), style = MaterialTheme.typography.bodyMedium)
                    Button(onClick = { run { if (VaultKeys.authenticate(context, resources.getString(R.string.vault_unlock))) flow.finish() } },
                        enabled = secure && !busy) { Text(stringResource(R.string.vault_restart_title)) }
                }
                is Stage.Keeping -> {
                    Text(stringResource(R.string.vault_restart_keep_failed), style = MaterialTheme.typography.bodyMedium)
                    Button(onClick = { unlockThen { flow.keep() } }, enabled = !busy) { Text(stringResource(R.string.vault_restart_keep_retry)) }
                }
                is Stage.Done -> {
                    Text(stringResource(R.string.vault_restart_done_title), style = MaterialTheme.typography.titleMedium)
                    Text(restartSummary(current), style = MaterialTheme.typography.bodyMedium)
                    Button(onClick = { onClose(true) }) { Text(stringResource(R.string.vault_restart_done)) }
                }
            }
            error?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error) }
            Spacer(Modifier.height(8.dp))
        }
    }
}

/** What happened, in the person's words: the generation and how many other sessions ended; the account stays. */
@Composable
private fun restartSummary(done: Stage.Done): String = listOf(
    stringResource(R.string.vault_restart_done_generation, done.generation),
    if (done.sessionsEnded == 0) stringResource(R.string.vault_restart_done_sessions_none)
    else stringResource(R.string.vault_restart_done_sessions, done.sessionsEnded),
    stringResource(R.string.vault_restart_done_note),
).joinToString("\n\n")

@Composable
private fun Warning(flow: VaultRestartFlow, secure: Boolean, busy: Boolean, onAccept: () -> Unit) {
    var accepted by remember(flow) { mutableStateOf(false) }
    var endSessions by remember(flow) { mutableStateOf(flow.endOtherSessions) }
    Text(stringResource(R.string.vault_restart_warning_intro), style = MaterialTheme.typography.bodyMedium)
    listOf(R.string.vault_restart_warning_sealed, R.string.vault_restart_warning_devices, R.string.vault_restart_warning_sessions,
        R.string.vault_restart_warning_nothing_back).forEach {
        Text("•  " + stringResource(it), style = MaterialTheme.typography.bodyMedium)
    }
    Checked(endSessions, stringResource(R.string.vault_restart_end_sessions)) { endSessions = it; flow.endOtherSessions = it }
    Checked(accepted, stringResource(R.string.vault_restart_accept)) { accepted = it }
    if (!secure) Text(stringResource(R.string.vault_needs_lock), color = MaterialTheme.colorScheme.error)
    Button(onClick = onAccept, enabled = accepted && secure && !busy) { Text(stringResource(R.string.vault_restart_continue)) }
}

@Composable
private fun Checked(checked: Boolean, label: String, onChange: (Boolean) -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Checkbox(checked, onChange)
        Text(label, Modifier.padding(start = 4.dp), style = MaterialTheme.typography.bodyMedium)
    }
}

@Composable
private fun Methods(busy: Boolean, onChoose: (String) -> Unit) {
    Text(stringResource(R.string.vault_restart_method_title), style = MaterialTheme.typography.titleSmall)
    Text(stringResource(R.string.vault_restart_method_body), style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant)
    VaultRestartFlow.METHODS.forEach { method ->
        OutlinedButton(onClick = { onChoose(method) }, enabled = !busy, modifier = Modifier.fillMaxWidth()) {
            Text(stringResource(when (method) {
                "password" -> R.string.vault_restart_method_password
                "google" -> R.string.vault_restart_method_google
                "apple" -> R.string.vault_restart_method_apple
                else -> R.string.vault_restart_method_oidc
            }))
        }
    }
}

@Composable
private fun Proving(
    proving: Stage.Proving,
    busy: Boolean,
    onAnswer: (password: String?, mfa: String?, email: String?) -> Unit,
    onSend: () -> Unit,
    onBrowser: (String) -> Unit,
    onBack: () -> Unit,
    onOther: () -> Unit,
) {
    var typed by remember(proving.challengeId, proving.step) { mutableStateOf("") }
    when (proving.step) {
        VaultRestartFlow.PASSWORD -> {
            OutlinedTextField(typed, { typed = it }, singleLine = true, label = { Text(stringResource(R.string.vault_restart_password_label)) },
                visualTransformation = PasswordVisualTransformation(), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password))
            Button(onClick = { onAnswer(typed, null, null) }, enabled = typed.isNotEmpty() && !busy) { Text(stringResource(R.string.vault_restart_confirm)) }
        }
        VaultRestartFlow.SOCIAL -> {
            Text(stringResource(R.string.vault_restart_social_body), style = MaterialTheme.typography.bodyMedium)
            proving.browserUrl?.let { url -> Button(onClick = { onBrowser(url) }, enabled = !busy) { Text(stringResource(R.string.vault_restart_social_open)) } }
            TextButton(onClick = onBack, enabled = !busy) { Text(stringResource(R.string.vault_restart_social_back)) }
        }
        VaultRestartFlow.EMAIL_CODE -> {
            Text(stringResource(if (proving.emailSent) R.string.vault_restart_email_sent else R.string.vault_restart_email_body),
                style = MaterialTheme.typography.bodyMedium)
            OutlinedButton(onClick = onSend, enabled = !busy) { Text(stringResource(R.string.vault_restart_email_send)) }
            OutlinedTextField(typed, { typed = it.trim() }, singleLine = true, label = { Text(stringResource(R.string.vault_restart_email_label)) },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Ascii))
            Button(onClick = { onAnswer(null, null, typed) }, enabled = typed.isNotEmpty() && !busy) { Text(stringResource(R.string.vault_restart_confirm)) }
        }
        else -> {
            OutlinedTextField(typed, { typed = it.trim() }, singleLine = true, label = { Text(stringResource(R.string.vault_restart_mfa_label)) },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number))
            Button(onClick = { onAnswer(null, typed, null) }, enabled = typed.isNotEmpty() && !busy) { Text(stringResource(R.string.vault_restart_confirm)) }
        }
    }
    TextButton(onClick = onOther, enabled = !busy) { Text(stringResource(R.string.vault_restart_other_method)) }
}
