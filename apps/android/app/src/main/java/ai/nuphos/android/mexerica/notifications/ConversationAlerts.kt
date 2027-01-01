package ai.nuphos.android.mexerica.notifications

import ai.nuphos.android.notifications.LocalNotificationTarget

/** Android replaces a posted notification by (tag, id). Keep the existing target and tap route. */
object ConversationAlerts {
    const val NORMAL = "nuphos-local"
    const val MENTION = "nuphos-local-mention"
    val tags = setOf(NORMAL, MENTION)

    fun tag(target: LocalNotificationTarget, collapseId: String?): String =
        if (collapseId == "mention:${target.sessionId}") MENTION else NORMAL
}
