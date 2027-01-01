package ai.nuphos.android.notifications

import ai.nuphos.android.mexerica.notifications.ConversationAlerts
import org.junit.Assert.*
import org.junit.Test

class ConversationAlertsTest {
    private val target = LocalNotificationTarget("account", "team", "chat")

    @Test fun onlyAnExactMentionForThisConversationHasItsOwnTag() {
        for (key in listOf(null, "", "chat", "mention:", "mention:other", "mention:chat:1", "mention:chat ")) {
            assertEquals("nuphos-local", ConversationAlerts.tag(target, key))
        }
        assertEquals(ConversationAlerts.MENTION, ConversationAlerts.tag(target, "mention:chat"))
    }

    @Test fun ordinaryPostsReplaceOnlyEachOtherAndDismissalClearsBothForTheRightTarget() {
        val posted = mutableMapOf<Pair<String, Int>, String>()
        fun post(to: LocalNotificationTarget, key: String?, body: String) {
            posted[ConversationAlerts.tag(to, key) to to.hashCode()] = body
        }
        post(target, null, "first")
        post(target, "mention:chat", "direct")
        post(target, null, "second")
        post(target, "mention:chat", "latest")
        post(target.copy(teamId = "another"), "mention:chat", "other team")
        assertEquals(setOf("second", "latest", "other team"), posted.values.toSet())
        ConversationAlerts.tags.forEach { posted.remove(it to target.hashCode()) }
        assertEquals(listOf("other team"), posted.values.toList())
    }
}
