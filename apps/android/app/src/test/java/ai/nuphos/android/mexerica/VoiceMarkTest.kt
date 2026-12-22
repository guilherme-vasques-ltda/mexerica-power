package ai.nuphos.android.mexerica

import ai.nuphos.android.R
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.mexerica.voice.VoiceMark
import ai.nuphos.android.mexerica.voice.VoiceNotRun
import ai.nuphos.android.mexerica.voice.VoiceSuspension
import ai.nuphos.android.mexerica.voice.readVoiceSuspension
import ai.nuphos.android.model.ChatMessage
import ai.nuphos.android.model.ChatMessageSerializer
import ai.nuphos.android.model.ChatPart
import ai.nuphos.android.model.ChatRow
import ai.nuphos.android.model.Words
import ai.nuphos.android.session.UIStreamReducer
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test
import java.io.File
import java.io.IOException

/**
 * The contract with the server for what a live call leaves in a conversation, read both ways: a
 * server that sends the fields, and one that does not (or sends what this app does not know).
 */
class VoiceMarkTest {
    private fun json(text: String) = JsonValue.parse(text)!!
    private fun user(id: String, metadata: String?) = ChatMessage(id = id, role = ChatMessage.Role.User,
        parts = listOf(ChatPart.Text(text = "open the report", state = ChatPart.StreamState.Done)), metadata = metadata?.let(::json))
    private fun interrupted(extra: String = "") = ChatPart.Other(json(
        """{"type":"turn-interrupted","id":"i1","reason":"cancelled","message":"Not run."$extra}"""))
    private fun reply(part: ChatPart) = listOf(user("u1", null), ChatMessage(id = "a1", role = ChatMessage.Role.Assistant, parts = listOf(part)))
    private fun hint(part: ChatPart) = ChatRow.rows(reply(part)).filterIsInstance<ChatRow.Hint>().single { it.id == "interrupted.a1.i1" }

    @Test fun aSaidRequestAndHandedOnWorkGetTheirOwnLabels() {
        assertEquals(VoiceMark.Spoken, VoiceMark.parse(json("""{"voice":{"provider":"openai","proven":true}}""")))
        assertEquals(VoiceMark.Spoken, VoiceMark.parse(json("""{"voice":{"provider":"some-future-provider","proven":false}}""")))
        assertEquals(VoiceMark.Delegated, VoiceMark.parse(json("""{"voice":{"provider":"delegated","proven":false}}""")))
        assertEquals(VoiceMark.Delegated, VoiceMark.parse(json("""{"voice":{"provider":"delegated","proven":true,"later":1}}""")))
        assertEquals("Sent by voice", Words(VoiceMark.Spoken.label))
        assertEquals("Source: call", Words(VoiceMark.Delegated.label))
    }

    @Test fun anOlderServerOrABrokenMarkShowsNoLabel() {
        listOf(null, "{}", """{"source":"user","version":1}""", """{"voice":null}""", """{"voice":"openai"}""", """{"voice":[]}""",
            """{"voice":{}}""", """{"voice":{"provider":"openai"}}""", """{"voice":{"proven":true}}""",
            """{"voice":{"provider":7,"proven":true}}""", """{"voice":{"provider":"openai","proven":"yes"}}""",
            """{"voice":{"provider":"delegated","proven":null}}""", """[1]""", "\"voice\"",
        ).forEach { assertNull(it, VoiceMark.parse(it?.let(::json))) }
    }

    @Test fun aRowFindsTheMarkOfItsOwnMessageOnly() {
        val steering = ChatPart.Data(name = "steering", data = json(
            """{"id":"s1","text":"also the totals","metadata":{"voice":{"provider":"gemini","proven":true}}}"""))
        val plain = ChatPart.Data(name = "steering", data = json("""{"id":"s2","text":"typed"}"""))
        val messages = listOf(
            user("u1", """{"voice":{"provider":"openai","proven":true}}"""),
            ChatMessage(id = "a1", role = ChatMessage.Role.Assistant, parts = listOf(steering, plain), metadata = json("""{"voice":{"provider":"openai","proven":true}}""")),
            user("u2", null),
            user("u3", """{"voice":{"provider":"delegated","proven":false}}"""),
        )
        assertEquals(VoiceMark.Spoken, VoiceMark.of("user.u1", "u1", messages))
        assertNull(VoiceMark.of("user.u2", "u2", messages))
        assertEquals(VoiceMark.Delegated, VoiceMark.of("user.u3", "u3", messages))
        assertEquals(VoiceMark.Spoken, VoiceMark.of("steering.s1", "a1", messages))
        assertNull(VoiceMark.of("steering.s2", "a1", messages))
        assertNull("an assistant message is never labelled", VoiceMark.of("text.a1.0", "a1", messages))
        assertNull(VoiceMark.of("user.gone", "gone", messages))
    }

    @Test fun theAppKeepsAMarkAsItCameAndNeverWritesOne() {
        val stored = """{"id":"u1","role":"user","parts":[{"type":"text","text":"hi"}],"metadata":{"voice":{"provider":"openai","proven":true},"later":{"a":1}}}"""
        val message = ChatMessageSerializer.from(json(stored))
        val back = json(ai.nuphos.android.data.Http.json.encodeToString(ChatMessageSerializer, message))
        assertEquals(json(stored)["metadata"], back["metadata"])
        assertNull("a message typed here carries no mark", ChatMessage.user("typed").metadata)
        val main = File(checkNotNull(System.getProperty("nuphos.strings"))).parentFile!!.parentFile!!.resolve("java")
        val knowers = main.walkTopDown().filter { it.extension == "kt" && it.readText().contains("\"proven\"") }.map { it.name }.toList()
        assertEquals("only the reader knows the mark's fields, so nothing builds one", listOf("VoiceMark.kt"), knowers)
    }

    private fun suspension(fields: String) = VoiceSuspension.parse(json("""{"enabled":true,"bypass":false,"suspended":{$fields}}"""))

    @Test fun theSwitchPromisesAWayBackOnlyWhenTheServerNamesIt() {
        val now = suspension(""""by":"voice","waiting":false,"resume":"type"""")!!
        val later = suspension(""""by":"voice","waiting":true,"resume":"type","later":"x"""")!!
        assertEquals(VoiceSuspension(waiting = false, resume = VoiceSuspension.Resume.Type), now)
        assertEquals(VoiceSuspension(waiting = true, resume = VoiceSuspension.Resume.Type), later)
        assertEquals("Full Access is suspended by a voice request. Type a new request to resume.", Words(now.notice))
        assertEquals("Full Access is suspended by a voice request. When the job finishes, type a new request to resume.", Words(later.notice))
        // `waiting` left out is false.
        assertEquals(now, suspension(""""by":"voice","resume":"type""""))
    }

    @Test fun withoutAKnownWayBackTheLineIsNeutral() {
        val neutral = "Full Access is suspended by a voice request."
        listOf(""""by":"voice","waiting":false""", """"by":"voice","waiting":true""", """"by":"voice"""",
            """"by":"voice","waiting":false,"resume":"call"""", """"by":"voice","waiting":true,"resume":"TYPE"""",
            """"by":"voice","waiting":false,"resume":null""", """"by":"voice","waiting":false,"resume":true""",
            """"by":"voice","waiting":false,"resume":["type"]""", """"by":"voice","waiting":"no","resume":"type"""",
            """"by":"voice","waiting":null,"resume":"type"""", """"by":"voice","waiting":1,"resume":"type"""",
        ).forEach {
            val read = suspension(it)
            assertNull(it, read!!.resume)
            assertEquals(it, R.string.mexerica_voice_suspended, read.notice)
            assertEquals(it, neutral, Words(read.notice))
        }
        assertEquals(VoiceSuspension(waiting = true), suspension(""""by":"voice","waiting":true"""))
        assertEquals(VoiceSuspension(waiting = false), suspension(""""by":"voice""""))
    }

    @Test fun anOlderServerOrAnUnknownSuspensionShowsNothingBesideTheSwitch() {
        listOf(null, """{"enabled":true,"bypass":true}""", """{"enabled":true,"bypass":false}""", """{"enabled":true,"bypass":false,"suspended":null}""",
            """{"bypass":true,"suspended":true}""", """{"bypass":true,"suspended":"voice"}""", """{"bypass":true,"suspended":{}}""",
            """{"bypass":true,"suspended":{"by":"policy","waiting":false,"resume":"type"}}""", """{"bypass":true,"suspended":{"by":7,"resume":"type"}}""",
            """{"bypass":true,"suspended":{"waiting":true,"resume":"type"}}""",
            """{"bypass":true,"suspended":[{"by":"voice","waiting":true}]}""", "[]",
        ).forEach { assertNull(it, VoiceSuspension.parse(it?.let(::json))) }
    }

    @Test fun readingTheSwitchAsksOnlyForThisConversationAndAFailureShowsNothing() = runBlocking {
        val asked = mutableListOf<Pair<String, String>>()
        val read = readVoiceSuspension("token", "s1") { token, id -> asked += token to id; """{"enabled":true,"bypass":false,"suspended":{"by":"voice","waiting":true,"resume":"type"}}""" }
        assertEquals(VoiceSuspension(waiting = true, resume = VoiceSuspension.Resume.Type), read)
        assertEquals(listOf("token" to "s1"), asked)
        assertNull(readVoiceSuspension("token", "s1") { _, _ -> """{"enabled":true,"bypass":true}""" })
        assertNull(readVoiceSuspension("token", "s1") { _, _ -> "<html>not json</html>" })
        assertNull(readVoiceSuspension("token", "s1") { _, _ -> throw IOException("offline") })
    }

    @Test fun aSaidRequestThatDidNotRunSaysSoInPlaceOfTheUsualLine() {
        val row = hint(interrupted(""","code":"voice_engine_closed""""))
        assertEquals("This voice request was not run. Type the request in the app.", row.text)
        assertFalse(row.isError)
        val failed = ChatPart.Other(json("""{"type":"turn-interrupted","id":"i1","reason":"error","message":"Runtime lost","code":"voice_engine_closed"}"""))
        assertEquals("This voice request was not run. Type the request in the app.", hint(failed).text)
    }

    @Test fun anOlderServerOrAnUnknownCodeKeepsTheUsualLine() {
        assertEquals(Words(R.string.failed_turn_stopped), hint(interrupted()).text)
        listOf(""","code":"something_new"""", ""","code":null""", ""","code":7""", ""","code":{"voice_engine_closed":true}""", ""","code":"VOICE_ENGINE_CLOSED"""").forEach {
            assertEquals(it, Words(R.string.failed_turn_stopped), hint(interrupted(it)).text)
            assertNull(it, VoiceNotRun.text(interrupted(it).value))
        }
        val failed = ChatPart.Other(json("""{"type":"turn-interrupted","id":"i1","reason":"error","message":"Runtime lost","code":"something_new"}"""))
        val row = hint(failed)
        assertEquals("Runtime lost", row.text)
        assertEquals(true, row.isError)
    }

    @Test fun theCodeSurvivesTheLiveStreamAndASavedTranscript() {
        val reducer = UIStreamReducer(ChatMessage(id = "a1", role = ChatMessage.Role.Assistant, parts = emptyList()))
        reducer.apply(json("""{"type":"turn-interrupted","id":"i1","reason":"cancelled","message":"Not run.","code":"voice_engine_closed"}"""))
        assertEquals("This voice request was not run. Type the request in the app.", hint(reducer.message.parts.single()).text)
        val saved = ChatPart.from(reducer.message.parts.single().json)
        assertEquals("This voice request was not run. Type the request in the app.", hint(saved).text)
    }

    @Test fun everyLanguageOfTheAppHasTheseTexts() {
        val res = File(checkNotNull(System.getProperty("nuphos.strings"))).parentFile!!
        val name = Regex("""<string name="(\w+)"""")
        fun names(dir: File) = name.findAll(dir.resolve("strings_mexerica_voice_mark.xml").takeIf { it.exists() }?.readText().orEmpty()).map { it.groupValues[1] }.toSet()
        val expected = names(res.resolve("values"))
        assertEquals(6, expected.size)
        val languages = res.listFiles { dir -> dir.name.startsWith("values-") && dir.resolve("strings.xml").exists() }!!
        assertEquals(setOf("es", "fr", "in", "ja", "ko", "pt", "pt-rBR", "th", "zh-rCN", "zh-rTW", "b+gn", "bn", "de", "es-rAR", "hi", "it", "pl", "pt-rPT", "ru", "uk", "ur"), languages.map { it.name.removePrefix("values-") }.toSet())
        languages.forEach { assertEquals(it.name, expected, names(it)) }
        val portuguese = res.resolve("values-pt-rBR/strings_mexerica_voice_mark.xml").readText()
        listOf("Enviado por voz", "Origem: ligação", "Acesso total suspenso por um pedido de voz.", "Acesso total suspenso por um pedido de voz. Digite um novo pedido para retomar.",
            "Acesso total suspenso por um pedido de voz. Quando o trabalho terminar, digite um novo pedido para retomar.",
            "Este pedido de voz não foi executado. Digite o pedido no app.").forEach { assertEquals(it, true, portuguese.contains(">$it<")) }
    }
}
