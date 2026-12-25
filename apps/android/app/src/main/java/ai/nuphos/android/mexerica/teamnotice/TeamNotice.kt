package ai.nuphos.android.mexerica.teamnotice

import ai.nuphos.android.R
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.ui.theme.NuphosRadius
import android.content.Context
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.CancellationException
import java.time.Instant

/** The one short notice an administrator shows to everyone in the team (MEP-1794). It is written on Desktop. */
data class TeamNotice(val text: String, val until: Instant, val revision: String) {
    companion object {
        /** Null when there is none, it is over, or this version does not know the answer. */
        fun parse(answer: String, now: Instant = Instant.now()): TeamNotice? {
            val body = runCatching { JsonValue.parse(answer) }.getOrNull() ?: return null
            if (body["version"]?.numberValue != 1.0) return null
            val notice = body["notice"] ?: return null
            val text = notice["text"]?.stringValue?.takeIf { it.isNotBlank() } ?: return null
            val revision = notice["revision"]?.stringValue ?: return null
            val until = notice["until"]?.stringValue?.let { runCatching { Instant.parse(it) }.getOrNull() } ?: return null
            return TeamNotice(text, until, revision).takeIf { until > now }
        }
    }
}

/** The team's notice until this device closes it; another one has another revision, and shows again. */
class TeamNoticeModel(
    private val read: suspend () -> String,
    private val closed: () -> String?,
    private val close: (String) -> Unit,
) {
    var notice by mutableStateOf<TeamNotice?>(null)
        private set

    /** An older server refuses, and nothing shows; a failure keeps what is on screen. */
    suspend fun load() {
        val answer = try {
            read()
        } catch (e: CancellationException) { throw e } catch (_: Exception) { return }
        notice = TeamNotice.parse(answer)?.takeIf { it.revision != closed() }
    }

    fun dismiss() {
        notice?.let { close(it.revision) }
        notice = null
    }
}

/** On Home, for the selected team. Read again each time the app comes back to the front. */
@Composable
internal fun TeamNoticeBanner(token: String?, teamId: String?) {
    if (token.isNullOrEmpty() || teamId == null) return
    val prefs = LocalContext.current.applicationContext.getSharedPreferences("mexerica_team_notice", Context.MODE_PRIVATE)
    val model = remember(token, teamId) {
        TeamNoticeModel({ AgentChatApi.send("GET", "teams/$teamId/notice", token) }, { prefs.getString(teamId, null) },
            { prefs.edit().putString(teamId, it).apply() })
    }
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(model, lifecycle) { lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) { model.load() } }
    TeamNoticeCard(model)
}

@Composable
internal fun TeamNoticeCard(model: TeamNoticeModel) {
    val notice = model.notice ?: return
    Surface(
        color = MaterialTheme.colorScheme.surfaceContainerHigh,
        contentColor = MaterialTheme.colorScheme.onSurface,
        shape = NuphosRadius.card,
        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp).testTag("team-notice"),
    ) {
        Row(Modifier.padding(start = 16.dp, end = 4.dp, top = 4.dp, bottom = 4.dp)) {
            androidx.compose.foundation.layout.Column(
                Modifier.weight(1f).padding(vertical = 8.dp).semantics { liveRegion = LiveRegionMode.Polite },
            ) {
                Text(stringResource(R.string.mexerica_team_notice_title), style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(notice.text, style = MaterialTheme.typography.bodyMedium.merge(TextStyle(textDirection = TextDirection.Content)))
            }
            IconButton(model::dismiss, Modifier.size(48.dp).testTag("team-notice-dismiss")) {
                Icon(Icons.Default.Close, stringResource(R.string.chats_question_dismiss), Modifier.size(18.dp))
            }
        }
    }
}
