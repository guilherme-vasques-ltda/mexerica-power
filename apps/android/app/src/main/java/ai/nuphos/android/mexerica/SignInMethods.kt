package ai.nuphos.android.mexerica

import ai.nuphos.android.MainActivity
import ai.nuphos.android.R
import ai.nuphos.android.data.NativeLogin
import ai.nuphos.android.ui.LocalAuthSession
import ai.nuphos.android.ui.profile.TwoFactorResume
import ai.nuphos.android.ui.profile.TwoFactorSheet
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.activity.compose.LocalActivity
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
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
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Account → Authentication (MEP-398), as Desktop's `AuthenticationSection`: every way to sign in,
 * then two-factor authentication as a block of the same page.
 */
@Composable
fun AuthenticationPage(email: String, onDismiss: () -> Unit) {
    TwoFactorSheet(onDismiss, title = stringResource(R.string.mexerica_auth_title), header = { SignInMethodsSection(email, onDismiss) })
}

/** A server without account links shows nothing here, so the page is two-factor alone, as before. */
@Composable
private fun SignInMethodsSection(email: String, onLeave: () -> Unit) {
    val auth = LocalAuthSession.current
    val token = auth.token ?: return
    val context = LocalContext.current
    val resources = LocalResources.current
    val activity = LocalActivity.current
    val scope = rememberCoroutineScope()
    val api = remember(token) { SignInMethodsApi(token) }
    var methods by remember(token) { mutableStateOf<SignInMethods?>(null) }
    var busy by remember { mutableStateOf(false) }
    var waiting by remember { mutableStateOf<SignInMethod?>(null) }
    var removing by remember { mutableStateOf<SignInMethod?>(null) }
    var signInAgain by remember { mutableStateOf(false) }
    var notice by remember { mutableStateOf<String?>(null) }
    val attempt = remember { arrayOfNulls<NativeLogin>(1) }
    val canceled = remember { booleanArrayOf(false) }
    DisposableEffect(Unit) { onDispose { attempt[0]?.close() } }

    suspend fun refresh() {
        methods = try { api.list() } catch (e: CancellationException) { throw e } catch (_: Exception) { null }
    }
    LaunchedEffect(token) { refresh() }

    fun run(done: Int, failed: Int, work: suspend () -> Unit) {
        busy = true
        notice = null
        canceled[0] = false
        scope.launch {
            try {
                work()
                Toast.makeText(context, done, Toast.LENGTH_SHORT).show()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                when {
                    SignInMethodsContract.needsFreshSignIn(e) -> signInAgain = true
                    SignInMethodsContract.isLastMethod(e) -> notice = resources.getString(R.string.mexerica_auth_last_method)
                    !canceled[0] -> notice = resources.getString(failed)
                }
            } finally {
                busy = false
                waiting = null
                refresh()
            }
        }
    }

    suspend fun connect(method: SignInMethod) {
        val host = activity ?: throw ActivityNotFoundException()
        NativeLogin().use { login ->
            attempt[0] = login
            try {
                val handle = withContext(Dispatchers.IO) { login.registerHandle().first }
                val url = api.start(method.provider, handle)
                waiting = method
                val tabs = CustomTabsIntent.Builder().setShowTitle(true).setShareState(CustomTabsIntent.SHARE_STATE_OFF).build()
                tabs.intent.addFlags(Intent.FLAG_ACTIVITY_NO_HISTORY)
                tabs.launchUrl(host, Uri.parse(url))
                val code = withContext(Dispatchers.IO) { login.awaitDelivery() }
                if (!host.isFinishing && !host.isDestroyed) runCatching {
                    host.startActivity(Intent(host, MainActivity::class.java)
                        .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP))
                }
                login.prove(code) { handle, verifier, delivered -> api.complete(method.provider, handle, verifier, delivered) }
            } finally {
                if (attempt[0] === login) attempt[0] = null
            }
        }
    }

    val offered = methods ?: return
    Column(Modifier.fillMaxWidth().testTag("authentication-methods"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(stringResource(R.string.mexerica_auth_intro), style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant)
        if (signInAgain) Card {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(stringResource(R.string.mexerica_auth_sign_in_again), style = MaterialTheme.typography.titleSmall)
                Text(stringResource(R.string.profile_two_factor_sign_in_again_body), style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant)
                Button(onClick = { TwoFactorResume.request(context); onLeave(); auth.signOut() }, modifier = Modifier.padding(top = 6.dp)) {
                    Text(stringResource(R.string.profile_sign_out_and_sign_in_again))
                }
            }
        }
        MethodRow(stringResource(R.string.mexerica_auth_email_code), stringResource(R.string.mexerica_auth_email_detail, email))
        offered.methods.forEach { method ->
            MethodRow(method.name, stringResource(if (method.linked) R.string.mexerica_auth_connected else R.string.mexerica_auth_not_connected)) {
                if (!method.linked) Button(onClick = {
                    run(R.string.mexerica_auth_connect_done, R.string.mexerica_auth_connect_failed) { connect(method) }
                }, enabled = !busy, modifier = Modifier.testTag("authentication-connect-${method.provider}")) {
                    Text(stringResource(R.string.mexerica_auth_connect))
                } else if (offered.removable(method)) OutlinedButton(onClick = { removing = method }, enabled = !busy,
                    modifier = Modifier.testTag("authentication-remove-${method.provider}")) {
                    Text(stringResource(R.string.mexerica_auth_remove))
                }
            }
        }
        waiting?.let { method ->
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                Text(stringResource(R.string.mexerica_auth_waiting, method.name), Modifier.weight(1f),
                    style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                TextButton(onClick = { canceled[0] = true; attempt[0]?.close() }) { Text(stringResource(R.string.cancel)) }
            }
        }
        notice?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        HorizontalDivider(Modifier.padding(top = 12.dp, bottom = 4.dp))
        Text(stringResource(R.string.profile_two_factor), style = MaterialTheme.typography.titleMedium)
    }
    removing?.let { method ->
        AlertDialog(
            onDismissRequest = { removing = null },
            title = { Text(stringResource(R.string.mexerica_auth_remove_title, method.name)) },
            text = { Text(stringResource(R.string.mexerica_auth_remove_body, method.name)) },
            confirmButton = {
                TextButton(onClick = {
                    removing = null
                    run(R.string.mexerica_auth_remove_done, R.string.mexerica_auth_remove_failed) { api.remove(method.provider) }
                }) { Text(stringResource(R.string.mexerica_auth_remove), color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = { TextButton(onClick = { removing = null }) { Text(stringResource(R.string.cancel)) } },
        )
    }
}

@Composable
private fun MethodRow(name: String, detail: String, action: @Composable () -> Unit = {}) {
    Card(Modifier.fillMaxWidth()) {
        Row(Modifier.padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Column(Modifier.weight(1f)) {
                Text(name, style = MaterialTheme.typography.bodyLarge)
                Text(detail, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            action()
        }
    }
}
