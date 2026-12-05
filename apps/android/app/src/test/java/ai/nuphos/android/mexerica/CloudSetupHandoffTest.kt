package ai.nuphos.android.mexerica

import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.ChatMessage
import ai.nuphos.android.model.ChatPart
import ai.nuphos.android.model.ChatRow
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The Desktop hands the model a cloud-setup instruction in a `data-model-context` part; the phone must show the line only and keep the part. */
class CloudSetupHandoffTest {
    private val visible = "Connect my Huawei Cloud account to Mexerica."
    private val context = requireNotNull(
        JsonValue.parse(
            """{"type":"data-model-context","data":{"text":"Use local_exec on device-1 at /usr/local/bin/hcloud for team-1, then call create_connector."}}""",
        ),
    )
    private val message = ChatMessage(
        id = "m1",
        role = ChatMessage.Role.User,
        parts = listOf(ChatPart.Text(text = visible), ChatPart.from(context)),
    )

    @Test fun thePartIsKeptVerbatimAndSentBack() {
        assertTrue(message.parts[1] is ChatPart.Data)
        assertEquals(context, message.forWire.parts[1].json)
        assertEquals(visible, message.text)
    }

    @Test fun theChatShowsTheVisibleLineAndNothingFromThePart() {
        val rows = ChatRow.rows(listOf(message))

        assertEquals(listOf(visible), rows.filterIsInstance<ChatRow.User>().map { it.text })
        val everything = rows.joinToString("\n") { it.toString() }
        for (secret in listOf("team-1", "device-1", "/usr/local/bin/hcloud", "local_exec", "create_connector")) {
            assertFalse(secret, everything.contains(secret))
        }
    }
}
