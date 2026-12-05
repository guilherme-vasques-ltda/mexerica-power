package ai.nuphos.android.mexerica

import ai.nuphos.android.R
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.NuphosApi
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Assert.*
import org.junit.Test
import java.time.Instant

class ChatSettingsTest {
    private val id = "0123456789abcdef01234567"
    private val now = Instant.parse("2026-12-05T12:00:00Z")

    private fun json(text: String) = JsonValue.parse(text)!!
    private fun proposalJson(status: String = "open", expiresAt: String = "2026-12-05T12:10:00.000Z", extra: String = "", sessionId: String = "s1") =
        """{"id":"$id","sessionId":"$sessionId","setting":"bot.name","label":"Nome do Bot","target":"Ajudante","before":"Ajudante","after":"Ajudante 2","status":"$status","expiresAt":"$expiresAt"$extra}"""

    @After fun clean() = ChatSettingsCapabilities.clear()

    // Contract: the card's shape, exactly as the server writes it.
    @Test fun parsesTheCard() {
        assertEquals(id, ChatSettingsContract.parseCard("preference", json("""{"proposalId":"$id"}""")))
    }

    @Test fun anyOtherShapeIsThePlainQuestion() {
        val refused = listOf(
            "integration" to """{"proposalId":"$id"}""",
            null to """{"proposalId":"$id"}""",
            "preference" to """{"proposalId":"$id","extra":1}""",
            "preference" to """{"proposalId":"${id.uppercase()}"}""",
            "preference" to """{"proposalId":"${id}0"}""",
            "preference" to """{"proposalId":"0123"}""",
            "preference" to """{"proposalId":1}""",
            "preference" to """{"proposalId":null}""",
            "preference" to """{"id":"$id"}""",
            "preference" to "{}",
            "preference" to "[]",
            "preference" to "\"$id\"",
            "preference" to "null",
        )
        for ((category, card) in refused) assertNull("$category $card", ChatSettingsContract.parseCard(category, json(card)))
        assertNull(ChatSettingsContract.parseCard("preference", null))
    }

    // Contract (MEP-52): a server without the card, or with any other answer, keeps the plain question.
    @Test fun olderServerKeepsThePlainQuestion() = runTest {
        val answers = listOf("{}", "[]", "null", """{"chatSettings":0}""", """{"chatSettings":"1"}""", """{"chatSettings":1.5}""",
            """{"chatSettings":-1}""", """{"chatSettings":true}""", "not json", "")
        for (answer in answers) {
            assertEquals(answer, 0, ChatSettingsApi { _, _, _ -> answer }.capabilities())
            ChatSettingsCapabilities.clear()
            assertFalse(answer, ChatSettingsCapabilities.ready(ChatSettingsApi { _, _, _ -> answer }, "k"))
        }
        for ((code, status) in listOf("route_not_found" to 404, "chat_settings_disabled" to 404, "not_found" to 404, "session_required" to 403, null to 500)) {
            ChatSettingsCapabilities.clear()
            val api = ChatSettingsApi { _, _, _ -> throw AgentChatApi.Conflict.Other(code, "", status) }
            assertEquals(0, api.capabilities())
            assertFalse(ChatSettingsCapabilities.ready(api, "k"))
        }
    }

    @Test fun announcedServerDrawsTheCardAndKeepsItFiveMinutes() = runTest {
        var asked = 0
        val api = ChatSettingsApi { method, path, _ ->
            assertEquals("GET mexerica-settings/capabilities", "$method $path")
            asked++
            """{"chatSettings":1}"""
        }
        assertEquals(1, ChatSettingsCapabilities.read(api, "k", now = 0))
        assertEquals(1, ChatSettingsCapabilities.read(api, "k", now = 4 * 60_000))
        assertEquals(1, asked)
        ChatSettingsCapabilities.read(api, "k", now = 6 * 60_000)
        assertEquals(2, asked)
        assertTrue(ChatSettingsContract.ready(2))
    }

    @Test fun aNetworkFailureIsPlainButNotKept() = runTest {
        var online = false
        val api = ChatSettingsApi { _, _, _ -> if (!online) throw java.io.IOException("offline") else """{"chatSettings":1}""" }
        assertFalse(ChatSettingsCapabilities.ready(api, "k"))
        assertNull(ChatSettingsCapabilities.cached("k"))
        online = true
        assertTrue(ChatSettingsCapabilities.ready(api, "k"))
    }

    // Contract: the proposal, read strictly.
    @Test fun parsesAProposal() {
        val proposal = ChatSettingsContract.parseProposal(json(proposalJson(extra = ""","decidedAt":"2026-12-05T12:01:00.000Z","result":{"status":200}""")))
        assertEquals(SettingProposal(id, "s1", "bot.name", "Nome do Bot", "Ajudante", "Ajudante", "Ajudante 2", ProposalStatus.Open,
            Instant.parse("2026-12-05T12:10:00Z")), proposal)
        for (status in ProposalStatus.entries) assertEquals(status, ChatSettingsContract.parseProposal(json(proposalJson(status.wire))).status)
        val long = JsonValue.Obj(json(proposalJson()).objectValue!! + ("after" to JsonValue.Str("x".repeat(8000))))
        assertEquals("x".repeat(8000), ChatSettingsContract.parseProposal(long).after)
    }

    @Test fun anInvalidProposalFails() {
        val good = json(proposalJson()).objectValue!!
        val broken = listOf(
            "id" to JsonValue.Str("0123"), "id" to JsonValue.Str(id.uppercase()), "id" to JsonValue.Number(1.0),
            "sessionId" to JsonValue.Str("s".repeat(201)), "setting" to JsonValue.Str("s".repeat(101)),
            "label" to JsonValue.Str("l".repeat(201)), "target" to JsonValue.Str("t".repeat(201)),
            "before" to JsonValue.Str("b".repeat(8001)), "after" to JsonValue.Str("a".repeat(8001)),
            "after" to JsonValue.Null, "status" to JsonValue.Str("pending"), "status" to JsonValue.Null,
            "expiresAt" to JsonValue.Str("amanhã"), "expiresAt" to JsonValue.Str("2026-12-05T12:10:00.000Z".padEnd(41, 'Z')),
        )
        for ((key, value) in broken) {
            assertThrows("$key $value", ChatSettingsContract.InvalidProposal::class.java) {
                ChatSettingsContract.parseProposal(JsonValue.Obj(good + (key to value)))
            }
        }
        for (key in good.keys) assertThrows(key, ChatSettingsContract.InvalidProposal::class.java) {
            ChatSettingsContract.parseProposal(JsonValue.Obj(good - key))
        }
        assertThrows(ChatSettingsContract.InvalidProposal::class.java) { ChatSettingsContract.parseProposal(json("[]")) }
        assertThrows(ChatSettingsContract.InvalidProposal::class.java) { ChatSettingsContract.parseProposal(null) }
    }

    @Test fun anInvalidOrForeignProposalLoadsAsAFailure() = runTest {
        val sent = mutableListOf<String>()
        fun api(answer: String) = ChatSettingsApi { method, path, _ -> sent += "$method $path"; answer }
        assertEquals(ChatSettingsLoad.Failed, loadSettingProposal(api("""{"id":"$id"}"""), id, "s1"))
        assertEquals(ChatSettingsLoad.Failed, loadSettingProposal(api(proposalJson(sessionId = "other")), id, "s1"))
        assertEquals(ChatSettingsLoad.Failed, loadSettingProposal(api(proposalJson()), "fedcba9876543210fedcba98", "s1"))
        assertEquals(ChatSettingsLoad.Failed, loadSettingProposal(ChatSettingsApi { _, _, _ -> throw AgentChatApi.Conflict.Other("not_found", "", 404) }, id, "s1"))
        assertTrue(loadSettingProposal(api(proposalJson()), id, "s1") is ChatSettingsLoad.Ready)
        assertEquals("GET mexerica-settings/proposals/$id", sent.first())
    }

    // The card's states.
    @Test fun onlyAnOpenProposalInTimeCanBeDecided() {
        fun view(status: String, expires: String = "2026-12-05T12:10:00Z") =
            ChatSettingsContract.view(ChatSettingsContract.parseProposal(json(proposalJson(status, expires))), now)
        assertEquals(ChatSettingsView(ProposalStatus.Open, true, null), view("open"))
        assertEquals(ChatSettingsView(ProposalStatus.Expired, false, R.string.mexerica_chat_settings_expired), view("open", "2026-12-05T12:00:00Z"))
        assertEquals(ChatSettingsView(ProposalStatus.Expired, false, R.string.mexerica_chat_settings_expired), view("open", "2026-12-05T11:00:00+00:00"))
        assertEquals(ChatSettingsView(ProposalStatus.Executing, false, R.string.mexerica_chat_settings_executing), view("executing"))
        assertEquals(ChatSettingsView(ProposalStatus.Done, false, R.string.mexerica_chat_settings_done), view("done"))
        assertEquals(ChatSettingsView(ProposalStatus.Failed, false, R.string.mexerica_chat_settings_failed), view("failed"))
        assertEquals(ChatSettingsView(ProposalStatus.Refused, false, R.string.mexerica_chat_settings_refused), view("refused"))
        assertEquals(ChatSettingsView(ProposalStatus.Expired, false, R.string.mexerica_chat_settings_expired), view("expired"))
        assertEquals(ChatSettingsView(ProposalStatus.Done, false, R.string.mexerica_chat_settings_done), view("done", "2026-12-05T11:00:00Z"))
    }

    @Test fun theItemIsNamedInTheAppsLanguage() {
        assertEquals(R.string.mexerica_chat_settings_bot_name, ChatSettingsContract.settingLabel("bot.name"))
        assertEquals(R.string.mexerica_chat_settings_bot_avatar, ChatSettingsContract.settingLabel("bot.avatar"))
        assertEquals(R.string.mexerica_chat_settings_bot_model_config, ChatSettingsContract.settingLabel("bot.model_config"))
        assertNull(ChatSettingsContract.settingLabel("team.name"))
    }

    @Test fun settingsToolsNeverShowTheirRawName() {
        for (name in listOf("mexerica_settings_read", "mcp__mexerica__mexerica_settings_read", "mcp__x__y__mexerica_settings_read"))
            assertEquals(name, R.string.mexerica_chat_settings_tool_read, ChatSettingsContract.toolLabel(name))
        for (name in listOf("mexerica_settings_propose", "mcp__mexerica-settings__mexerica_settings_propose"))
            assertEquals(name, R.string.mexerica_chat_settings_tool_propose, ChatSettingsContract.toolLabel(name))
        for (name in listOf("bash", "mexerica_settings_write", "mcp__other__read")) assertNull(name, ChatSettingsContract.toolLabel(name))
    }

    // Deciding: the body, and every refusal the server gives.
    @Test fun decidesWithTheConversationAndTheRequest() = runTest {
        val sent = mutableListOf<String>()
        val api = ChatSettingsApi { method, path, body ->
            sent += "$method $path ${body?.compact}"
            proposalJson(if (path.endsWith("/approve")) "done" else "refused", extra = ""","result":{"status":200},"answered":true""")
        }
        val approved = api.decide(id, true, "s1", "r1") as ChatSettingsDecided.Saved
        assertEquals(ProposalStatus.Done, approved.proposal.status)
        val refused = api.decide(id, false, "s1", "r1") as ChatSettingsDecided.Saved
        assertEquals(ProposalStatus.Refused, refused.proposal.status)
        assertEquals(listOf(
            """POST mexerica-settings/proposals/$id/approve {"sessionId":"s1","requestId":"r1"}""",
            """POST mexerica-settings/proposals/$id/refuse {"sessionId":"s1","requestId":"r1"}""",
        ), sent)
    }

    @Test fun aFailedChangeIsNeverDone() = runTest {
        val api = ChatSettingsApi { _, _, _ -> proposalJson("failed", extra = ""","result":{"status":403,"code":"forbidden"}""") }
        val saved = api.decide(id, true, "s1", "r1") as ChatSettingsDecided.Saved
        assertEquals(R.string.mexerica_chat_settings_failed, ChatSettingsContract.view(saved.proposal, now).outcome)
        val invalid = ChatSettingsApi { _, _, _ -> """{"status":"done"}""" }.decide(id, true, "s1", "r1")
        assertEquals(ChatSettingsDecided.Refused(ChatSettingsDecisionError.Failed), invalid)
    }

    @Test fun everyRefusalIsTold() = runTest {
        val cases = listOf(
            Triple("session_required", 403, ChatSettingsDecisionError.NotAllowed),
            Triple("chat_settings_not_member", 403, ChatSettingsDecisionError.NotAllowed),
            Triple("not_found", 404, ChatSettingsDecisionError.NotFound),
            Triple("chat_settings_disabled", 404, ChatSettingsDecisionError.NotFound),
            Triple("chat_settings_decided", 409, ChatSettingsDecisionError.Decided),
            Triple("chat_settings_busy", 409, ChatSettingsDecisionError.Busy),
            Triple("chat_settings_not_open", 409, ChatSettingsDecisionError.NotOpen),
            Triple("chat_settings_changed", 409, ChatSettingsDecisionError.Changed),
            Triple("chat_settings_expired", 410, ChatSettingsDecisionError.Expired),
            Triple("validation_error", 400, ChatSettingsDecisionError.Failed),
            Triple(null, 500, ChatSettingsDecisionError.Failed),
        )
        for ((code, status, error) in cases) {
            val api = ChatSettingsApi { _, _, _ -> throw AgentChatApi.Conflict.Other(code, "raw server text", status) }
            assertEquals("$code", ChatSettingsDecided.Refused(error), api.decide(id, true, "s1", "r1"))
            assertNotEquals(0, ChatSettingsContract.errorText(error))
        }
        assertEquals(ChatSettingsDecided.Refused(ChatSettingsDecisionError.NotAllowed),
            ChatSettingsApi { _, _, _ -> throw NuphosApi.Failure.Unauthorized }.decide(id, true, "s1", "r1"))
        assertEquals(ChatSettingsDecided.Refused(ChatSettingsDecisionError.Failed),
            ChatSettingsApi { _, _, _ -> throw java.io.IOException("offline") }.decide(id, true, "s1", "r1"))
        assertEquals(R.string.mexerica_chat_settings_expired, ChatSettingsContract.errorText(ChatSettingsDecisionError.Expired))
    }

    // Every text the card shows exists in every language the app has.
    @Test fun everyTextIsTranslated() {
        val res = java.io.File(System.getProperty("nuphos.strings")!!).parentFile
        val names = Regex("""<string name="(\w+)"""")
        fun keys(dir: String) = names.findAll(res.resolve("$dir/strings_mexerica_chat_settings.xml").readText()).map { it.groupValues[1] }.toSet()
        val english = keys("values")
        val used = R.string::class.java.fields.map { it.name }.filter { it.startsWith("mexerica_chat_settings_") }.toSet()
        assertEquals(used, english)
        for (dir in listOf("values-pt-rBR", "values-es", "values-fr", "values-in", "values-ja", "values-ko", "values-th", "values-zh-rCN", "values-zh-rTW"))
            assertEquals(dir, english, keys(dir))
    }
}
