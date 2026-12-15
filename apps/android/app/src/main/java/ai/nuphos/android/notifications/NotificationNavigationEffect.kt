// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.notifications

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue

@Composable
internal fun NotificationNavigationEffect(pending: PendingLocalNotification, account: String?, memberTeams: Set<String>?,
    aiAllowed: Boolean, navigate: (LocalNotificationTarget) -> Unit) {
    val target by pending.value.collectAsState()
    LaunchedEffect(target, account, memberTeams, aiAllowed) {
        pending.take(account, memberTeams, aiAllowed)?.let(navigate)
    }
}
