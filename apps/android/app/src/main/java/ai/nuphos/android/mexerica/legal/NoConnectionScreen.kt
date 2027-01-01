// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.mexerica.legal

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.offline.OfflineSends
import ai.nuphos.android.model.NuphosUser
import ai.nuphos.android.session.AuthSession
import ai.nuphos.android.ui.LocalAuthSession
import ai.nuphos.android.ui.profile.ProfileSheet
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import coil3.compose.AsyncImage
import kotlinx.coroutines.delay

private const val ASK_AGAIN_MS = 15_000L

/**
 * The app could not ask the server whether the Terms were accepted. Says what is missing, as Desktop
 * does, and opens the app by itself once the server answers.
 */
@Composable
fun NoConnectionScreen(user: NuphosUser, online: Boolean = OfflineSends.hub?.online ?: true) {
    val auth = LocalAuthSession.current
    var showAccount by remember(auth.generation) { mutableStateOf(false) }

    AsksForConnection(auth, online)
    Column(
        Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .safeDrawingPadding()
            .verticalScroll(rememberScrollState())
            .padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(14.dp, Alignment.CenterVertically),
    ) {
        AsyncImage("file:///android_asset/figurinhas/berga/pensando.webp", contentDescription = null, modifier = Modifier.size(84.dp))
        Text(
            stringResource(if (online) R.string.mexerica_no_connection_server else R.string.mexerica_no_connection_offline),
            style = MaterialTheme.typography.titleLarge,
            fontWeight = FontWeight.SemiBold,
            textAlign = TextAlign.Center,
            modifier = Modifier.semantics { heading() },
        )
        Text(
            stringResource(if (online) R.string.mexerica_no_connection_check else R.string.mexerica_no_connection_opens),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
        )
        OutlinedButton(onClick = auth::reconnect, enabled = !auth.reconnecting) {
            if (auth.reconnecting) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
            else Text(stringResource(R.string.mexerica_legal_try_again))
        }
        TextButton(onClick = { showAccount = true }) { Text(stringResource(R.string.profile_consent_manage_account)) }
    }
    if (showAccount) ProfileSheet(user) { showAccount = false }
}

/** Asks the server again when the network returns and every few seconds, until it answers. */
@Composable
fun AsksForConnection(auth: AuthSession, online: Boolean = OfflineSends.hub?.online ?: true) {
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    var wasOffline by remember { mutableStateOf(false) }

    LaunchedEffect(online) {
        if (online && wasOffline) auth.reconnect()
        wasOffline = !online
    }
    LaunchedEffect(auth, lifecycle) {
        lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            while (true) {
                delay(ASK_AGAIN_MS)
                auth.reconnect()
            }
        }
    }
}
