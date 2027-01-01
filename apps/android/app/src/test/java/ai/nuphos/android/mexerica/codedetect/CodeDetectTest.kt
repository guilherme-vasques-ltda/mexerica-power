package ai.nuphos.android.mexerica.codedetect

import java.io.File
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The rule every app shares, by the examples in packages/code-detect. */
class CodeDetectTest {
    private class Example(val name: String, val text: String, val parts: List<Pair<String?, String>>)

    private val cases = Json.parseToJsonElement(File("../../../packages/code-detect/src/cases.json").readText()).jsonObject
    private val code = (cases.getValue("code").jsonArray + cases.getValue("table").jsonArray).map { it.jsonObject }.map { example ->
        Example(
            example.getValue("name").jsonPrimitive.content,
            example.getValue("text").jsonPrimitive.content,
            example.getValue("parts").jsonArray.map { it.jsonObject }.map { part ->
                part["language"]?.jsonPrimitive?.content to (part["shown"] ?: part.getValue("text")).jsonPrimitive.content
            },
        )
    }
    private val plain = (cases.getValue("plain").jsonArray + cases.getValue("plainTable").jsonArray).map { it.jsonPrimitive.content }

    private fun joined(text: String, streaming: Boolean = false) = detectCode(text, streaming).joinToString("") { it.text }

    @Test fun findsEveryExampleOfCode() {
        assertTrue(code.size > 20)
        for (example in code) {
            val parts = detectCode(example.text).map { it.language to (it.language?.let { language -> formatCode(language, it.text) } ?: it.text) }
            assertEquals(example.name, example.parts, parts)
        }
    }

    @Test fun ordinaryMessagesStayText() {
        assertTrue(plain.isNotEmpty())
        for (text in plain) {
            assertEquals(text, listOf(MessagePart(text)), detectCode(text))
            assertEquals(text, fenceDetectedCode(text))
        }
    }

    @Test fun thePartsJoinedAreTheMessageAndFormattingMovesOnlySpace() {
        val space = Regex("\\s")
        for (text in code.map { it.text } + plain) {
            assertEquals(text, joined(text))
            for (part in detectCode(text)) {
                val shown = formatCode(part.language ?: continue, part.text)
                assertEquals(part.text.replace(space, ""), shown.replace(space, ""))
            }
        }
    }

    @Test fun whileAReplyIsWrittenCodeFoundStaysFound() {
        val reply = code.joinToString("\n\nE também:\n\n") { it.text }
        var before = emptyList<String>()
        for (end in 1..reply.length) {
            val text = reply.substring(0, end)
            val found = detectCode(text, streaming = true).filter { it.language != null }.map { it.text }
            assertEquals(text, joined(text, streaming = true))
            before.forEachIndexed { i, source -> assertTrue("$source changed at $end", found.getOrNull(i)?.startsWith(source) == true) }
            before = found
        }
        assertTrue(before.size > 20)
    }

    @Test fun punctuationLeftAloneAfterABlockIsNotShown() {
        assertEquals("Veja\n\n```detected-json\n{\"a\":1,\"b\":2}\n```\n\ne agora?", fenceDetectedCode("Veja {\"a\":1,\"b\":2}, e agora?"))
        assertTrue(fenceDetectedCode("{\"a\":1,\"b\":2}?").endsWith("```\n\n?"))
    }

    @Test fun aFenceIsLongerThanAnyInsideTheCode() {
        val text = "{\"a\":\"```\",\"b\":1}"
        assertEquals("````detected-json\n$text\n````", fenceDetectedCode(text))
    }

    @Test(timeout = 60_000) fun timeGrowsWithTheSizeOfTheMessage() {
        val size = 400_000
        val rows = "{\"rows\":[" + (0 until 8_000).joinToString(",") { "{\"id\":$it,\"texto\":\"linha $it\"}" } + "]}"
        val pieces = listOf(
            "[", "{\"a\":", "[[] ", "` {", "<div>\n", "<!--\n", "npm run\n", "npm i \"a\\", "a:\n  b\n", "select a\n", "x = 1\n", "const a\n\n", "a,b,c\n", "a\t",
        )
        for (text in listOf("/editar $rows", rows.dropLast(1)) + pieces.map { it.repeat(size / it.length) }) {
            val start = System.nanoTime()
            assertEquals(text.length, joined(text).length)
            val took = (System.nanoTime() - start) / 1_000_000
            assertTrue("${text.take(20)} took $took ms", took < 3_000)
        }
    }
}
