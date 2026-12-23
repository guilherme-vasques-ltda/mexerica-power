package ai.nuphos.android.mexerica.chatui

import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.ChatPart
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The text to copy and the list of situations (MEP-1742). */
class ReplyCardsTest {
    private val fixture = JsonValue.parse(File("../../../packages/chat-ui/fixtures/reply-cards-contract.json").readText())!!
    private val cases = fixture["cases"]!!.arrayValue!!
    private fun case(name: String) = cases.first { it["name"]?.stringValue == name }

    @Test
    fun theSharedCasesDecodeAsTheCatalogDoes() {
        for (case in cases) {
            val drawn = when (UiBlock.resolve(case["block"])) {
                is UiBlock.Draft -> "message-draft"
                is UiBlock.Statuses -> "status-list"
                else -> null
            }
            assertEquals(case["name"]!!.stringValue, case["drawn"]?.stringValue, drawn)
        }
    }

    @Test
    fun aDraftKeepsItsTextAsWritten() {
        val draft = MessageDraft.from(case("full draft")["block"])!!
        assertEquals("ana@exemplo.com", draft.to)
        assertEquals("Reunião de quinta", draft.subject)
        assertEquals("Oi, Ana!\n\nPodemos conversar na quinta, às 10h?\n\nAbraço,\nBruno", draft.body)
        assertEquals("Oi!", MessageDraft.from(case("draft text is trimmed")["block"])!!.body)
        assertTrue(MessageDraft.from(case("markup stays text")["block"])!!.body.startsWith("[clique](https://exemplo.com)"))
    }

    @Test
    fun aListShowsProblemsFirst() {
        val mixed = case("mixed list")
        val list = StatusList.from(mixed["block"])!!
        assertEquals(mixed["order"]!!.arrayValue!!.map { it.stringValue }, list.items.map { it.label })
        assertEquals(
            listOf(StatusList.Status.Failed to 2, StatusList.Status.Waiting to 1, StatusList.Status.Done to 2),
            list.counts,
        )
    }

    @Test
    fun pastTenCardsAMessageShowsTheFallback() {
        val parts = (1..11).map { n ->
            val block = """{"v":1,"type":"message-draft","props":{"body":"Texto $n"},"fallback":"Texto $n"}"""
            ChatPart.Tool("c$n", "render_ui", false, ChatPart.Tool.State.OutputAvailable, output = JsonValue.parse(block))
        }
        val capped = UiBlock.capped(parts).map { UiBlock.fromTool(it as ChatPart.Tool) }
        assertTrue(capped.take(10).all { it is UiBlock.Draft })
        assertEquals(UiBlock.Fallback("Texto 11"), capped.last())
    }
}
