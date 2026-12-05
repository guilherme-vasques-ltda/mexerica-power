package ai.nuphos.android.mexerica

import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.ChatMessage
import ai.nuphos.android.model.ChatPart
import ai.nuphos.android.model.ChatRow
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The Desktop hides a cloud-setup instruction in an extra message part; the phone must show the line only and keep the part. */
class CloudSetupHandoffTest {
    private val visible = "Connect my Huawei Cloud account to Mexerica."
    private val handoff = requireNotNull(JsonValue.parse(
        """{"type":"cloud-setup-handoff","provider":"huawei","teamId":"team-1","probe":{"installed":true,"command":"hcloud","path":"/usr/local/bin/hcloud"},"device":{"deviceId":"device-1","label":"My laptop"}}""",
    ))
    private val message = ChatMessage(
        id = "m1",
        role = ChatMessage.Role.User,
        parts = listOf(ChatPart.Text(text = visible), ChatPart.from(handoff)),
    )

    @Test fun theUnknownPartIsKeptVerbatimAndSentBack() {
        assertTrue(message.parts[1] is ChatPart.Other)
        assertEquals(handoff, message.forWire.parts[1].let { (it as ChatPart.Other).value })
        assertEquals(visible, message.text)
    }

    @Test fun theChatShowsTheVisibleLineAndNothingFromThePart() {
        val shown = ChatRow.rows(listOf(message)).filterIsInstance<ChatRow.User>()

        assertEquals(listOf(visible), shown.map { it.text })
        val everything = ChatRow.rows(listOf(message)).joinToString("\n") { it.toString() }
        for (secret in listOf("team-1", "device-1", "/usr/local/bin/hcloud", "hcloud", "local_exec", "create_connector")) {
            assertFalse(secret, everything.contains(secret))
        }
    }
}
