package ai.nuphos.android.mexerica.replyfailure

import ai.nuphos.android.R
import ai.nuphos.android.model.ChannelItem
import ai.nuphos.android.model.ComposerSubmission
import ai.nuphos.android.session.AiAccess
import ai.nuphos.android.session.ChannelSession
import ai.nuphos.android.ui.LocalAgentStore
import ai.nuphos.android.ui.LocalAuthSession
import ai.nuphos.android.ui.theme.IosText
import ai.nuphos.android.ui.theme.LocalMuted
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CoroutineScope

/** Under the message nobody answered: why the Bot could not, and Try again for a text message of the person's own. */
@Composable
fun ReplyFailedLine(session: ChannelSession, item: ChannelItem.ReplyFailed, viewerId: String?, scope: CoroutineScope, allowed: () -> Boolean) {
    val auth = LocalAuthSession.current
    val store = LocalAgentStore.current
    val post = item.post?.takeIf { it.isMine(viewerId) }
    Column(Modifier.fillMaxWidth().testTag("channel-reply-failed"), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(stringResource(ReplyFailure.text(item.reason)), style = IosText.caption, color = LocalMuted.current)
        if (post != null && !session.readOnly) Text(stringResource(R.string.try_again), style = IosText.caption, color = MaterialTheme.colorScheme.primary,
            modifier = Modifier.clickable {
                val user = auth.user
                val generation = auth.generation
                val consent = AiAccess.revision
                if (allowed()) session.send(ComposerSubmission(post.text), user?.id, user?.name, user?.avatar, scope, allowed = {
                    auth.generation == generation && AiAccess.revision == consent && store.selectedTeam?.id == session.teamId &&
                        auth.aiAllowed && !session.readOnly
                })
            }.testTag("channel-reply-failed-retry"))
    }
}
