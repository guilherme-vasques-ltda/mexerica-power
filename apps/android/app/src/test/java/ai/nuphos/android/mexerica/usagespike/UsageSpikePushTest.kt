package ai.nuphos.android.mexerica.usagespike

import ai.nuphos.android.notifications.LocalNotificationTarget
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class UsageSpikePushTest {
    private val sent = mapOf(
        "kind" to UsageSpikePush.KIND, "accountId" to "ana", "teamId" to "team", "conversationId" to "chat",
        "title" to "Hoje você já usou 3,7 vezes o seu normal", "body" to "É uma estimativa, não uma cobrança.",
    )

    @Test fun opensTheConversationItNames() {
        assertEquals(LocalNotificationTarget.from("ana", "team", "chat"), UsageSpikePush.parse(sent)?.target)
        assertNull(UsageSpikePush.parse(sent - "conversationId")?.target)
        assertEquals(sent["title"], UsageSpikePush.parse(sent - "conversationId")?.title)
    }

    @Test fun readsOnlyItsOwnKindWithATitle() {
        assertNull(UsageSpikePush.parse(sent + ("kind" to "chat")))
        assertNull(UsageSpikePush.parse(sent + ("title" to "")))
        assertNull(UsageSpikePush.parse(sent - "body"))
        assertNull(UsageSpikePush.parse(sent + ("body" to "x".repeat(1001))))
    }
}
