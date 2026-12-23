package ai.nuphos.android.mexerica.home

import ai.nuphos.android.R
import ai.nuphos.android.model.AgentConversation
import ai.nuphos.android.session.ConversationNesting
import ai.nuphos.android.session.HistoryStatus
import ai.nuphos.android.ui.chats.hasUnreadPosts
import ai.nuphos.android.ui.components.PageEmptyState
import androidx.annotation.DrawableRes
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp

/** The "Unread" view of the Bots and Tasks lists (MEP-1743): the rows that carry the unread dot, and nothing else. */
object UnreadFilter {
    fun bots(rows: List<AgentConversation>): List<AgentConversation> = rows.filter { it.isChannel && it.hasUnreadPosts() }

    fun tasks(rows: List<AgentConversation>): List<AgentConversation> = rows.filter(HistoryStatus::unread)

    /** One row for each Task, in the list's order: a folded parent or project never hides one. */
    fun flat(rows: List<AgentConversation>, accountId: String?): ConversationNesting.Result =
        ConversationNesting.Result(rows.flatMap { ConversationNesting.nest(listOf(it), accountId = accountId, groupSections = false).rows })
}

/** "All | Unread" over a list. */
@Composable
fun UnreadFilterBar(unread: Boolean, onChange: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp).testTag("unread-filter"),
        horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Chip(stringResource(R.string.mexerica_home_filter_all), !unread) { onChange(false) }
        Chip(stringResource(R.string.mexerica_home_filter_unread), unread) { onChange(true) }
    }
}

@Composable
fun NothingUnread(@DrawableRes icon: Int) = PageEmptyState(icon = icon, title = stringResource(R.string.mexerica_home_unread_empty),
    message = stringResource(R.string.mexerica_home_unread_empty_body), tag = "unread.empty")
