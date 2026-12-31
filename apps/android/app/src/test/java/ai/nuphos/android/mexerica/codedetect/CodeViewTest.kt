package ai.nuphos.android.mexerica.codedetect

import ai.nuphos.android.mexerica.codedetect.DataNode.Group
import ai.nuphos.android.mexerica.codedetect.DataNode.Items
import ai.nuphos.android.mexerica.codedetect.DataNode.Value
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** What a block shows besides its code keeps every value as written. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], application = android.app.Application::class)
class CodeViewTest {
    private fun bare(text: String) = Value(text, bare = true)

    @Test fun jsonKeepsNumbersOrderAndRepeatedNames() {
        val source = """{"id":12345678901234567890,"a":1.50,"a":"x\n\u00e9\"","v":[],"n":null}"""
        assertEquals(
            Group(listOf("id" to bare("12345678901234567890"), "a" to bare("1.50"), "a" to Value("x\né\""), "v" to Items(emptyList()), "n" to bare("null"))),
            parseJson(source),
        )
        assertEquals(Items(listOf(Group(listOf("a" to bare("1"))), Group(listOf("a" to bare("2"))))), parseJson("{\"a\":1}\n{\"a\":2}"))
        assertNull(codeView("json", "{\"a\":1} e mais"))
    }

    @Test fun yamlKeepsValuesAndLeavesLinksAsCode() {
        assertEquals(
            Group(listOf("versao" to bare("1.10"), "ligado" to bare("yes"), "itens" to Items(listOf(bare("012"), Value("b"))), "vazio" to bare(""))),
            parseYaml("versao: 1.10\nligado: yes\nitens:\n  - 012\n  - \"b\"\nvazio:\n"),
        )
        for (source in listOf("a: &x [1]\nb: *x", "a: [1", "só texto", "[".repeat(100_000), "[" + ",".repeat(200_000)))
            assertNull(source.take(20), parseYaml(source))
    }

    @Test fun xmlIsNamesAndValues() {
        assertEquals(
            Group(listOf("pedido" to Group(listOf("id" to Value("7"), "itens" to Items(listOf(Value("Café"), Value("Pão & leite")), of = "item"))))),
            parseXml("<?xml version=\"1.0\"?>\n<pedido id=\"7\"><itens><item>Café</item><item>Pão &amp; leite</item></itens></pedido>"),
        )
        for (source in listOf("<!DOCTYPE a [<!ENTITY b \"c\">]><a>&b;</a>", "<a><b></a>", "<a>", "<a>&nada;</a>", "<a>".repeat(200) + "</a>".repeat(200)))
            assertNull(source.take(20), parseXml(source))
    }

    @Test fun tablesKeepTheirCells() {
        assertEquals(listOf(listOf("nome", "cidade"), listOf("Bia", "Rio, RJ"), listOf("Zé \"Z\"", "")), parseTable("nome,cidade\r\nBia,\"Rio, RJ\"\r\n\"Zé \"\"Z\"\"\",\n"))
        assertEquals(listOf(listOf("a", "b"), listOf("1,5", "2")), parseTable("a;b\n1,5;2"))
        val table = asTable((parseJson("[{\"a\":1,\"b\":2},{\"b\":3,\"a\":4}]") as Items).items)!!
        assertEquals(listOf("a", "b") to listOf(listOf(bare("1"), bare("2")), listOf(bare("4"), bare("3"))), table.columns to table.rows)
        assertNull(asTable((parseJson("[{\"a\":1},{\"b\":3},{\"c\":3}]") as Items).items))
    }

    @Test fun onlyWhatHelpsHasAView() {
        for (language in listOf("html", "svg", "sql", "bash", "kotlin", null)) assertNull(codeView(language, "<svg></svg>"))
        assertNotNull(codeView("markdown", "# Oi"))
        assertNull(codeView("csv", "uma coluna"))
    }

    @Test(timeout = 20_000) fun aLargeBlockIsRead() {
        val rows = "[" + (0 until 20_000).joinToString(",") { "{\"id\":$it,\"nome\":\"Pessoa $it\"}" } + "]"
        assertEquals(20_000, parseJson(rows)!!.size)
        assertTrue(parseTable("a,b\n" + "1,2\n".repeat(100_000)).size == 100_001)
    }
}
