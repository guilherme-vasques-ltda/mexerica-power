package ai.nuphos.android.mexerica.chatui

import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.ChatPart
import java.io.File
import java.time.ZoneOffset
import java.util.Locale
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class UiBlockTest {
    private val fixture = JsonValue.parse(File("../../../packages/chat-ui/fixtures/info-card-contract.json").readText())!!
    private val cases = fixture["cases"]!!.arrayValue!!
    private fun case(name: String) = cases.first { it["name"]?.stringValue == name }["block"]!!

    @Test
    fun theSharedCasesDecodeAsTheCatalogDoes() {
        for (case in cases) {
            val name = case["name"]!!.stringValue!!
            assertEquals(name, case["infoCard"]!!.boolValue!!, UiBlock.infoCard(case["block"]) != null)
        }
    }

    @Test
    fun aFullCardKeepsEveryField() {
        val card = UiBlock.infoCard(case("full card"))!!
        assertEquals("Pedidos da semana", card.title)
        assertEquals("Loja Exemplo", card.subtitle)
        assertEquals(4, card.stats.size)
        assertEquals("dias", card.stats[2].unit)
        assertEquals("2026-12-01", card.asOf)
        assertEquals(
            listOf(InfoCard.Tone.Good, InfoCard.Tone.Bad, InfoCard.Tone.Good, InfoCard.Tone.Neutral),
            card.stats.map { it.delta!!.tone },
        )
    }

    @Test
    fun aBlockThisAppDoesNotDrawShowsItsFallback() {
        val callout = JsonValue.parse("""{"v":1,"type":"callout","props":{"tone":"tip","body":"Dica"},"fallback":"> [!TIP]\n> Dica"}""")
        assertEquals(UiBlock.Fallback("> [!TIP]\n> Dica"), UiBlock.resolve(callout))
        val invalid = JsonValue.parse("""{"v":1,"type":"info-card","props":{"title":"x","stats":[]},"fallback":"Sem pedidos"}""")
        assertEquals(UiBlock.Fallback("Sem pedidos"), UiBlock.resolve(invalid))
        assertNull(UiBlock.resolve(case("no stats")))
        assertNull(UiBlock.fromFence("{not json"))
        assertTrue(UiBlock.fromFence("""{"v":1,"type":"info-card","props":{"title":"x","stats":[{"label":"a","value":1}]}}""") is UiBlock.Card)
    }

    @Test
    fun onlyAFinishedRenderUiCallIsABlock() {
        val output = JsonValue.Obj(case("minimal card").objectValue!! + ("label" to JsonValue.Str("Mostrar")))
        fun part(name: String, state: ChatPart.Tool.State) =
            ChatPart.Tool(toolCallId = "c1", toolName = name, isDynamic = false, state = state, output = output)
        assertTrue(UiBlock.fromTool(part("render_ui", ChatPart.Tool.State.OutputAvailable)) is UiBlock.Card)
        assertTrue(UiBlock.fromTool(part("mcp__tools__render_ui", ChatPart.Tool.State.OutputAvailable)) is UiBlock.Card)
        assertNull(UiBlock.fromTool(part("render_ui", ChatPart.Tool.State.OutputError)))
        assertNull(UiBlock.fromTool(part("render_ui", ChatPart.Tool.State.InputAvailable)))
        assertNull(UiBlock.fromTool(part("render_chart", ChatPart.Tool.State.OutputAvailable)))
    }

    @Test
    fun textIsTrimmedAsTheCatalogDoes() {
        assertEquals("Pedidos da semana", UiBlock.infoCard(case("padded title is trimmed"))!!.title)
        assertEquals("2026-12-01T09:30:00-03:00", UiBlock.infoCard(case("asOf timestamp with offset"))!!.asOf)
    }

    @Test
    fun aFenceOverTheBlockLimitIsNotABlock() {
        val card = """{"v":1,"type":"info-card","props":{"title":"x","stats":[{"label":"a","value":1}]}}"""
        assertTrue(UiBlock.fromFence(" ".repeat(UiBlock.MAX_BLOCK_BYTES - card.length) + card) is UiBlock.Card)
        assertNull(UiBlock.fromFence(" ".repeat(UiBlock.MAX_BLOCK_BYTES - card.length + 1) + card))
    }

    @Test
    fun pastTenCardsAMessageShowsFallbacks() {
        fun card(n: Int) = """{"v":1,"type":"info-card","props":{"title":"Card $n","stats":[{"label":"a","value":$n}]},"fallback":"Card $n"}"""
        val fences = (1..9).joinToString("\n\n") { "```mexerica-ui\n${card(it)}\n```" }
        val output = JsonValue.parse(card(10))!!.objectValue!!
        val tool = { id: String, n: Int ->
            ChatPart.Tool(id, "render_ui", false, ChatPart.Tool.State.OutputAvailable, output = JsonValue.Obj(JsonValue.parse(card(n))!!.objectValue!!))
        }
        val parts = listOf(ChatPart.Text(text = fences), tool("c10", 10), ChatPart.Text(text = "```mexerica-ui\n${card(11)}\n```"), tool("c12", 12))
        val capped = UiBlock.capped(parts)
        assertEquals(parts.take(2), capped.take(2))
        assertEquals("Card 11", (capped[2] as ChatPart.Text).text)
        assertEquals(UiBlock.Fallback("Card 12"), UiBlock.fromTool(capped[3] as ChatPart.Tool))
        assertEquals(output, (capped[1] as ChatPart.Tool).output!!.objectValue)
    }

    @Test
    fun numbersAndDatesFollowTheAppLanguage() {
        val brazil = Locale.forLanguageTag("pt-BR")
        assertEquals("1.240", formatStatValue(JsonValue.Number(1240.0), brazil))
        assertEquals("1,240.5", formatStatValue(JsonValue.Number(1240.5), Locale.US))
        assertEquals("R$ 3,2 mi", formatStatValue(JsonValue.Str("R$ 3,2 mi"), Locale.US))
        assertEquals("Dec 1, 2026", formatAsOf("2026-12-01", Locale.US, ZoneOffset.UTC))
        assertEquals("not a date", formatAsOf("not a date", Locale.US))
    }

    @Test
    fun theAppAnnouncesTheBlocksItDraws() {
        assertEquals(listOf("info-card@1", "message-draft@1", "status-list@1"), MexericaUiCatalog.announced)
    }
}
