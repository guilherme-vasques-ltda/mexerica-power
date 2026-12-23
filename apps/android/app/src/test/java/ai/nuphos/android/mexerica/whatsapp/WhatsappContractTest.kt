package ai.nuphos.android.mexerica.whatsapp

import ai.nuphos.android.R
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Contract (MEP-52, MEP-174): the app with a server that has WhatsApp, and with one a version behind. */
class WhatsappContractTest {
    private val capabilities = """{"version":1,"official":false,"riskNoticeVersion":1,"pairing":["qr","code"],
        "wake":["on-demand","each-message","interval"],"power":["view","reply-direct","reply-groups"],"sendModes":["ask","auto"],
        "intervalMinutes":{"min":15,"max":1440},"defaults":{"wake":"on-demand","intervalMinutes":60,"power":"view","sendMode":"ask"},
        "disconnect":{"result":true,"local":true},"inbox":{"retentionDays":[7,30,90],"defaultRetentionDays":30}}"""
    private val number = """{"state":"connected","maskedNumber":"+55 •• ••••-••50","pairedAt":"2026-12-05T12:00:00.000Z",
        "settings":{"wake":"interval","intervalMinutes":60,"power":"view","sendMode":"ask","retentionDays":30},"riskAccepted":true"""
    private val offer = """{"transcription":{"version":1,"media":["audio","video"],"contacts":["marked","all"],
        "defaults":{"audio":false,"video":false,"contacts":"marked"}}}"""
    private val transcription = """{"transcription":{"audio":true,"video":false,"contacts":"marked"},"ready":true}"""

    private fun refused(status: Int, code: String? = null): Nothing = throw AgentChatApi.Conflict.Other(code, "", status)

    /** A fake server: [routes] maps "METHOD path" to its answer; a missing route is a 404, as an older server. */
    private class Server(val routes: MutableMap<String, () -> String>) {
        val calls = mutableListOf<String>()
        val api = WhatsappApi { method, path, query, body ->
            val key = "$method $path" + query.joinToString("") { "?${it.first}=${it.second}" }
            calls += key + (body?.let { " $it" } ?: "")
            (routes[key] ?: throw AgentChatApi.Conflict.Other("route_not_found", "", 404))()
        }
    }

    private val bot = "mexerica-whatsapp/t1/bots/b1"

    @Test fun olderServerShowsNothing() = runTest {
        val server = Server(mutableMapOf())
        val model = WhatsappModel(server.api, "t1", "b1")
        model.load()
        assertFalse(model.offered)
        assertNull(model.number)
        assertEquals(listOf("GET mexerica-whatsapp/capabilities"), server.calls)
    }

    @Test fun offOrRefusedOrOtherShapesShowNothing() = runTest {
        for (answer in listOf("", "null", "{}", "[]", """{"version":2,"riskNoticeVersion":1,"pairing":["code"]}""",
            """{"version":1,"riskNoticeVersion":1,"pairing":["qr"]}""", """{"version":1,"pairing":["code"]}""")) {
            assertNull(answer, WhatsappApi { _, _, _, _ -> answer }.capabilities())
        }
        assertNull(WhatsappApi { _, _, _, _ -> refused(403, "session_required") }.capabilities())
        assertNull(WhatsappApi { _, _, _, _ -> refused(404, "not_found") }.capabilities())
    }

    @Test fun serverWithWhatsappAndTranscription() = runTest {
        val server = Server(mutableMapOf(
            "GET mexerica-whatsapp/capabilities" to { capabilities },
            "GET $bot" to { "$number}" },
            "GET agent/mexerica-transcription/capabilities" to { offer },
            "GET $bot/transcription" to { transcription },
        ))
        val model = WhatsappModel(server.api, "t1", "b1")
        model.load()
        assertTrue(model.offered)
        val caps = model.capabilities!!
        assertEquals(listOf(7, 30, 90), caps.retentionDays)
        assertTrue(caps.localDisconnect)
        assertTrue(WhatsappContract.canShowNotice(caps))
        assertEquals("connected", model.number!!.state)
        assertEquals(30, model.number!!.settings.retentionDays)
        assertNull("no turnRefusal on a server without it", model.number!!.turnRefusal)
        assertEquals(Transcription(audio = true, video = false, contacts = "marked", ready = true, pending = false), model.transcription)
    }

    @Test fun retentionReadsAsPickedUnlessTheServerSaysOtherwise() {
        val chosen = { body: String -> WhatsappContract.parseNumber(JsonValue.parse(body))!!.settings.retentionChosen }
        assertTrue("an older server applies what it sends", chosen("$number}"))
        assertFalse(chosen("$number}".replace(""""retentionDays":30""", """"retentionDays":30,"retentionChosen":false""")))
        assertFalse(WhatsappContract.parseCapabilities(JsonValue.parse(capabilities))!!.host)
        assertTrue(WhatsappContract.parseCapabilities(JsonValue.parse(capabilities.dropLast(1) + ""","host":true}"""))!!.host)
    }

    @Test fun serverWithoutTranscriptionHidesTheSwitches() = runTest {
        val cases = listOf<Map<String, () -> String>>(
            emptyMap(),
            mapOf("GET agent/mexerica-transcription/capabilities" to { "{}" }),
            mapOf("GET agent/mexerica-transcription/capabilities" to { offer }),
            mapOf("GET agent/mexerica-transcription/capabilities" to { offer }, "GET $bot/transcription" to { refused(404, "not_found") }),
        )
        for (extra in cases) {
            val server = Server((mapOf("GET mexerica-whatsapp/capabilities" to { capabilities }, "GET $bot" to { "$number}" }) + extra).toMutableMap())
            val model = WhatsappModel(server.api, "t1", "b1")
            model.load()
            assertTrue(model.offered)
            assertNull(extra.keys.toString(), model.transcription)
        }
        assertFalse(WhatsappContract.transcriptionOffered(JsonValue.parse("""{"transcription":{"version":2}}""")))
    }

    @Test fun turnRefusalIsReadWhenPresent() {
        val with = WhatsappContract.parseNumber(JsonValue.parse("""$number,"turnRefusal":{"reason":"runtime_outdated","at":"2026-12-05T12:00:00.000Z"}}"""))!!
        assertEquals(TurnRefusal("runtime_outdated", "2026-12-05T12:00:00.000Z"), with.turnRefusal)
        assertNull(WhatsappContract.parseNumber(JsonValue.parse("""$number,"turnRefusal":null}"""))!!.turnRefusal)
        assertNull(WhatsappContract.parseNumber(JsonValue.parse("""$number,"turnRefusal":{"at":"x"}}"""))!!.turnRefusal)
    }

    @Test fun everyRefusalHasItsOwnText() {
        val texts = WhatsappContract.REFUSALS.map(WhatsappText::refusal)
        assertEquals(texts.size, texts.toSet().size)
        assertFalse(R.string.mexerica_whatsapp_refusal_other in texts)
        assertEquals(R.string.mexerica_whatsapp_refusal_other, WhatsappText.refusal("something_new"))
        assertNotEquals(R.string.mexerica_whatsapp_state_unknown, WhatsappText.state("needs-reconnect"))
    }

    @Test fun transcriptionSaveMayWaitForTheBridge() = runTest {
        val api = WhatsappApi { method, path, _, body ->
            assertEquals("PUT $bot/transcription", "$method $path")
            assertEquals("""{"video":true}""", ai.nuphos.android.data.Http.json.encodeToString(JsonValue.serializer(), body!!))
            """{"transcription":{"audio":false,"video":true,"contacts":"all"},"ready":true,"pending":true}"""
        }
        assertEquals(Transcription(audio = false, video = true, contacts = "all", ready = true, pending = true),
            api.setTranscription("t1", "b1", "video" to JsonValue.Bool(true)))
    }

    @Test fun pairingAsksTheCodeAfterOpeningTheWindow() = runTest {
        val off = """{"state":"off","maskedNumber":null,"pairedAt":null,"settings":{},"riskAccepted":true}"""
        val pairing = off.replace("\"off\"", "\"pairing\"")
        val server = Server(mutableMapOf(
            "GET mexerica-whatsapp/capabilities" to { capabilities },
            "GET $bot" to { off },
            "POST $bot/pair" to { pairing },
            "POST $bot/pair/code" to { """{"code":"ABCD1234"}""" },
        ))
        val model = WhatsappModel(server.api, "t1", "b1")
        model.load()
        model.pair("5511912345678")
        assertEquals("ABCD-1234", model.code)
        assertEquals("pairing", model.number!!.state)
        assertTrue(server.calls.last().startsWith("POST $bot/pair/code"))
    }

    @Test fun disconnectWithoutTheBridgeTurnsTheNumberOffHere() = runTest {
        val server = Server(mutableMapOf(
            "GET mexerica-whatsapp/capabilities" to { capabilities },
            "GET $bot" to { "$number}" },
            "DELETE $bot" to { refused(503, "whatsapp_unavailable") },
            "DELETE $bot?local=true" to { """{"state":"off","result":"forgotten"}""" },
        ))
        val model = WhatsappModel(server.api, "t1", "b1")
        model.load()
        model.disconnect()
        assertEquals("forgotten", model.disconnected)
        assertNull(model.problem)
    }

    @Test fun contentLeftOnTheBotComputerIsToldApart() {
        fun result(body: String) = WhatsappContract.disconnectResult(JsonValue.parse(body))
        assertEquals(WhatsappContract.CONTENT_LEFT, result("""{"result":"stopped","contentLeft":true}"""))
        assertEquals("stopped", result("""{"result":"stopped"}"""))
        assertNull(result("{}"))
    }

    @Test fun refusedActionsShowTheirOwnProblem() = runTest {
        val server = Server(mutableMapOf(
            "GET mexerica-whatsapp/capabilities" to { capabilities },
            "GET $bot" to { "$number}" },
            "POST $bot/pair" to { refused(409, "already_linked") },
        ))
        val model = WhatsappModel(server.api, "t1", "b1")
        model.load()
        model.pair("5511912345678")
        assertEquals(WhatsappProblem.AlreadyLinked, model.problem)
        assertNull(model.code)
    }

    @Test fun contactsListPagesAndMarks() = runTest {
        val first = """{"contacts":[{"id":"c1","name":"Ana","maskedNumber":"+55 •• ••••-••21","group":false,"marked":false,"unread":0,
            "lastAt":"2026-12-05T12:00:00.000Z"}],"next":"abc"}"""
        val server = Server(mutableMapOf(
            "GET $bot/contacts" to { first },
            "GET $bot/contacts?cursor=abc" to { """{"contacts":[{"id":"c2","name":null,"maskedNumber":null,"marked":true}],"next":null}""" },
            "PATCH $bot/contacts/c1" to { """{"id":"c1","name":"Ana","maskedNumber":"+55 •• ••••-••21","marked":true}""" },
        ))
        assertTrue(WhatsappContract.parseCapabilities(JsonValue.parse(capabilities))!!.inbox)
        val contacts = WhatsappContacts(server.api, "t1", "b1")
        contacts.load()
        assertEquals("abc", contacts.next)
        contacts.more()
        assertEquals(listOf(WhatsappContact("c1", "Ana", "+55 •• ••••-••21", false), WhatsappContact("c2", null, null, true)), contacts.list)
        assertNull(contacts.next)
        contacts.mark("c1", true)
        assertTrue(contacts.list!!.first().marked)
        assertEquals("""PATCH $bot/contacts/c1 ${JsonValue.obj("marked" to JsonValue.Bool(true))}""", server.calls.last())
        assertFalse(contacts.failed)
    }

    @Test fun serverWithoutContactsRoutesHidesTheList() = runTest {
        val caps = capabilities.replace(""","inbox":{"retentionDays":[7,30,90],"defaultRetentionDays":30}""", "")
        assertFalse(WhatsappContract.parseCapabilities(JsonValue.parse(caps))!!.inbox)
        val contacts = WhatsappContacts(Server(mutableMapOf()).api, "t1", "b1")
        contacts.load()
        assertNull(contacts.list)
        assertFalse(contacts.failed)
        val empty = WhatsappContacts(Server(mutableMapOf("GET $bot/contacts" to { """{"contacts":[],"next":null}""" })).api, "t1", "b1")
        empty.load()
        assertEquals(emptyList<WhatsappContact>(), empty.list)
    }

    @Test fun phoneAndCodeRules() {
        assertEquals("5511912345678", WhatsappContract.phoneDigits("+55 (11) 91234-5678"))
        assertNull(WhatsappContract.phoneDigits("1234"))
        assertNull(WhatsappContract.phoneDigits("1234567890123456"))
        assertEquals("ABCD-EFGH", WhatsappContract.formatCode("ABCDEFGH"))
        val caps = WhatsappContract.parseCapabilities(JsonValue.parse(capabilities))!!
        assertEquals(listOf(15, 30, 45, 60, 180, 360, 720, 1440), WhatsappContract.intervals(caps, 45))
        assertFalse(WhatsappContract.canShowNotice(caps.copy(riskNoticeVersion = 2)))
    }
}
