package ai.nuphos.android.mexerica

import ai.nuphos.android.R
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.NuphosApi
import kotlinx.coroutines.launch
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
        assertEquals(ChatSettingsDecided.Unknown, invalid)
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
        )
        for ((code, status, error) in cases) {
            val api = ChatSettingsApi { _, _, _ -> throw AgentChatApi.Conflict.Other(code, "raw server text", status) }
            assertEquals("$code", ChatSettingsDecided.Refused(error), api.decide(id, true, "s1", "r1"))
            assertNotEquals(0, ChatSettingsContract.errorText(error))
        }
        assertEquals(ChatSettingsDecided.Refused(ChatSettingsDecisionError.NotAllowed),
            ChatSettingsApi { _, _, _ -> throw NuphosApi.Failure.Unauthorized }.decide(id, true, "s1", "r1"))
        assertEquals(ChatSettingsDecided.Unknown,
            ChatSettingsApi { _, _, _ -> throw java.io.IOException("offline") }.decide(id, true, "s1", "r1"))
        assertEquals(ChatSettingsDecided.Unknown,
            ChatSettingsApi { _, _, _ -> throw AgentChatApi.Conflict.Other(null, "", 500) }.decide(id, true, "s1", "r1"))
        assertEquals(R.string.mexerica_chat_settings_expired, ChatSettingsContract.errorText(ChatSettingsDecisionError.Expired))
    }

    // Review 1: only HTTP 200 is an answer; a 202 or any other 2xx is no "done".
    @Test fun onlyA200IsAnAnswer() = runTest {
        assertEquals("x", ChatSettingsApi.accept(200, "x"))
        for (status in listOf(201, 202, 204, 299)) {
            val thrown = assertThrows("$status", ChatSettingsApi.NotConfirmed::class.java) { ChatSettingsApi.accept(status, proposalJson("done")) }
            assertEquals(status, thrown.status)
        }
        assertThrows(NuphosApi.Failure.Unauthorized::class.java) { ChatSettingsApi.accept(401, "") }
        assertThrows(AgentChatApi.Conflict::class.java) { ChatSettingsApi.accept(409, """{"error":{"code":"chat_settings_busy"}}""") }
        val accepted = ChatSettingsApi { _, _, _ -> ChatSettingsApi.accept(202, proposalJson("done")) }
        assertEquals(ChatSettingsDecided.Unknown, accepted.decide(id, true, "s1", "r1"))
        assertEquals(ChatSettingsLoad.Failed, loadSettingProposal(accepted, id, "s1"))
    }

    private fun identity(token: String = "t1", team: String? = "team1", consent: Long = 1, proposal: String = id) =
        ChatSettingsIdentity(token, team, consent, proposal, "s1:r1", "s1", "r1")

    /** A server that answers reads with [reads], in turn (the last repeats), and decisions with [decision]. */
    private class Server(var reads: List<() -> String>, var decision: () -> String = { error("no decision") }) {
        val sent = mutableListOf<String>()
        private var read = 0
        val api = ChatSettingsApi { method, path, _ ->
            sent += "$method ${path.substringAfterLast('/')}"
            if (method == "GET") reads[minOf(read++, reads.lastIndex)]() else decision()
        }
        val decisions get() = sent.count { it.startsWith("POST") }
    }

    private fun flow(server: Server, at: Instant = now, allowed: () -> Boolean = { true }, identity: ChatSettingsIdentity = identity(),
        inContext: () -> Boolean = { true }) =
        ChatSettingsFlow(identity, server.api, allowed, inContext, clock = { at }, pause = {})

    // Review 2: the card decides only for the team, consent and account it opened with, as ChannelScreen checks.
    @Test fun aDecisionNeedsTheSameTeamConsentAndAccount() = runTest {
        val opened = identity()
        assertTrue(opened.current("t1", "team1", 1, aiAllowed = true))
        assertFalse(opened.current("t1", "team2", 1, aiAllowed = true))
        assertFalse(opened.current("t1", null, 1, aiAllowed = true))
        assertFalse(opened.current("t1", "team1", 2, aiAllowed = true))
        assertFalse(opened.current("t2", "team1", 1, aiAllowed = true))
        assertFalse(opened.current(null, "team1", 1, aiAllowed = true))
        assertFalse(opened.current("t1", "team1", 1, aiAllowed = false))
        assertFalse(identity(team = null).current("t1", null, 1, aiAllowed = true))
        assertFalse(identity(team = null).current("t1", "team1", 1, aiAllowed = true))
        var team = "team2"
        var consent = 2L
        val server = Server(listOf({ proposalJson() }), decision = { proposalJson("done") })
        val card = flow(server, allowed = { opened.current("t1", team, consent, true) }, inContext = { team == "team1" })
        card.open()
        assertEquals(emptyList<String>(), server.sent)
        team = "team1"
        card.open()
        card.decide(true)
        assertEquals(0, server.decisions)
        assertEquals(ProposalStatus.Open, card.proposal?.status)
        consent = 1
        card.decide(true)
        assertEquals(1, server.decisions)
        assertEquals(ProposalStatus.Done, card.proposal?.status)
    }

    // Review 3: another account or proposal is another card, starting from nothing.
    @Test fun anotherAccountOrProposalIsAnotherCard() = runTest {
        val first = identity()
        assertNotEquals(first, identity(token = "t2"))
        assertNotEquals(first, identity(proposal = "fedcba9876543210fedcba98"))
        assertNotEquals(first, identity(team = "team2"))
        assertNotEquals(first, identity(consent = 2))
        assertEquals(first, identity())
        val server = Server(listOf({ proposalJson("done") }))
        val old = flow(server, identity = first)
        old.open()
        val next = flow(server, identity = identity(token = "t2"))
        assertEquals(ChatSettingsLoad.Loading, next.load)
        assertNull(next.problem)
        assertFalse(next.stalled)
    }

    // Review 5: the deadline is checked at the tap; an expired proposal sends nothing.
    @Test fun anExpiredProposalCannotBeDecided() = runTest {
        val server = Server(listOf({ proposalJson(expiresAt = "2026-12-05T12:10:00.000Z") }), decision = { proposalJson("done") })
        val before = flow(server, at = Instant.parse("2026-12-05T12:09:59Z"))
        before.open()
        assertTrue(before.decidable())
        assertFalse(before.decidable(Instant.parse("2026-12-05T12:10:00Z")))
        val after = flow(server, at = Instant.parse("2026-12-05T12:10:00Z"))
        after.open()
        assertFalse(after.decidable())
        after.decide(true)
        after.decide(false)
        assertEquals(0, server.decisions)
    }

    // Review 6: "Making the change…" never waits forever: a failed read or a minute without an end offers to check again.
    @Test fun aRunningChangeThatStopsAnsweringOffersToCheckAgain() = runTest {
        var online = true
        val server = Server(listOf({ proposalJson("executing") }, { if (online) proposalJson("executing") else throw java.io.IOException("offline") }))
        val lost = flow(server)
        online = false
        lost.open()
        assertTrue(lost.stalled)
        assertEquals(R.string.mexerica_chat_settings_unknown, lost.problem)
        assertFalse(lost.decidable())
        online = true
        server.reads = listOf({ proposalJson("done") })
        lost.checkAgain()
        assertFalse(lost.stalled)
        assertNull(lost.problem)
        assertEquals(ProposalStatus.Done, lost.proposal?.status)

        val slow = Server(listOf({ proposalJson("executing") }))
        val waiting = flow(slow)
        waiting.open()
        assertTrue(waiting.stalled)
        assertEquals(1 + ChatSettingsFlow.FOLLOW_READS, slow.sent.size)

        val failed = Server(listOf({ throw java.io.IOException("offline") }))
        val unread = flow(failed)
        unread.open()
        assertEquals(ChatSettingsLoad.Failed, unread.load)
        failed.reads = listOf({ proposalJson() })
        unread.checkAgain()
        assertEquals(ProposalStatus.Open, unread.proposal?.status)
    }

    // Review 7: a refused decision and an unknown result are told apart; a decided proposal shows only its result.
    @Test fun anUnknownResultIsReadAgainAndADoneOneIsOnlyDone() = runTest {
        val server = Server(listOf({ proposalJson() }, { proposalJson("done") }), decision = { throw java.io.IOException("timeout") })
        val done = flow(server)
        done.open()
        done.decide(true)
        assertEquals(ProposalStatus.Done, done.proposal?.status)
        assertNull(done.problem)
        assertFalse(done.stalled)

        val decided = Server(listOf({ proposalJson() }, { proposalJson("done") }),
            decision = { throw AgentChatApi.Conflict.Other("chat_settings_decided", "", 409) })
        val other = flow(decided)
        other.open()
        other.decide(true)
        assertEquals(ProposalStatus.Done, other.proposal?.status)
        assertNull(other.problem)

        val busy = Server(listOf({ proposalJson() }), decision = { throw AgentChatApi.Conflict.Other("chat_settings_busy", "", 409) })
        val refused = flow(busy)
        refused.open()
        refused.decide(true)
        assertEquals(R.string.mexerica_chat_settings_error_busy, refused.problem)
        assertTrue(refused.decidable())

        val notSaved = Server(listOf({ proposalJson() }), decision = { ChatSettingsApi.accept(202, "") })
        val open = flow(notSaved)
        open.open()
        open.decide(true)
        assertEquals(R.string.mexerica_chat_settings_unknown, open.problem)
        assertTrue(open.stalled)
        assertFalse(open.decidable())
        open.decide(true)
        assertEquals(1, notSaved.decisions)

        val forbidden = Server(listOf({ proposalJson() }, { proposalJson("failed") }),
            decision = { throw AgentChatApi.Conflict.Other("chat_settings_not_member", "", 403) })
        val failed = flow(forbidden)
        failed.open()
        failed.decide(true)
        assertEquals(ProposalStatus.Failed, failed.proposal?.status)
        assertEquals(R.string.mexerica_chat_settings_error_not_allowed, failed.problem)

        var reachable = true
        val lost = Server(listOf({ if (reachable) proposalJson() else throw java.io.IOException("offline") }),
            decision = { reachable = false; throw AgentChatApi.Conflict.Other("chat_settings_changed", "", 409) })
        val keeps = flow(lost)
        keeps.open()
        keeps.decide(true)
        assertEquals(R.string.mexerica_chat_settings_error_changed, keeps.problem)
        assertEquals(ProposalStatus.Open, keeps.proposal?.status)
        assertTrue(keeps.stalled)

        reachable = true
        val gone = Server(listOf({ if (reachable) proposalJson() else throw java.io.IOException("offline") }),
            decision = { reachable = false; throw java.io.IOException("timeout") })
        val unknown = flow(gone)
        unknown.open()
        unknown.decide(true)
        assertEquals(R.string.mexerica_chat_settings_unknown, unknown.problem)
        assertTrue(unknown.stalled)
    }

    // Review 8: a deadline a date cannot hold fails the card's parse, never the app.
    @Test fun aDeadlineADateCannotHoldIsNoProposal() {
        for (expiresAt in listOf("+999999999-12-31T23:59:59Z", "+10000-01-01T00:00:00Z", "-000001-01-01T00:00:00Z", "1969-12-31T23:59:59Z")) {
            assertThrows(expiresAt, ChatSettingsContract.InvalidProposal::class.java) {
                ChatSettingsContract.parseProposal(json(proposalJson(expiresAt = expiresAt)))
            }
        }
        val latest = ChatSettingsContract.parseProposal(json(proposalJson(expiresAt = "9999-12-31T23:59:59Z")))
        java.util.Date.from(latest.expiresAt)
    }

    // Round 2, item 1: the card's availability is per server, account and sign-in, and starts over for another one.
    @Test fun anotherServerAccountOrSignInReadsTheCapabilityAgain() = runTest {
        val key = ChatSettingsCapabilities.keyOf("https://a.example", "u1", "token-1")
        assertFalse("token-1" in key)
        assertEquals(key, ChatSettingsCapabilities.keyOf("https://a.example", "u1", "token-1"))
        assertNotEquals(key, ChatSettingsCapabilities.keyOf("https://b.example", "u1", "token-1"))
        assertNotEquals(key, ChatSettingsCapabilities.keyOf("https://a.example", "u2", "token-1"))
        assertNotEquals(key, ChatSettingsCapabilities.keyOf("https://a.example", "u1", "token-2"))
        val first = ChatSettingsAvailability(key, ChatSettingsApi { _, _, _ -> """{"chatSettings":1}""" })
        first.resolve()
        assertEquals(true, first.ready)
        val otherKey = ChatSettingsCapabilities.keyOf("https://b.example", "u1", "token-1")
        val other = ChatSettingsAvailability(otherKey, ChatSettingsApi { _, _, _ -> "{}" })
        assertNull(other.ready)
        other.resolve()
        assertEquals(false, other.ready)
        assertEquals(true, ChatSettingsAvailability(key, ChatSettingsApi { _, _, _ -> error("cached") }).ready)
    }

    // Round 2, item 2: a card that is left or becomes another stops what it runs and sends nothing more.
    @Test fun aClosedCardStopsItsDecisionAndItsReads() = runTest {
        val answer = kotlinx.coroutines.CompletableDeferred<String>()
        val sent = mutableListOf<String>()
        val api = ChatSettingsApi { method, _, _ -> sent += method; if (method == "GET") proposalJson() else answer.await() }
        val card = ChatSettingsFlow(identity(), api, { true }, { true }, clock = { now }, pause = {})
        card.open()
        val job = card.start(this) { decide(true) }!!
        kotlinx.coroutines.yield()
        assertEquals(listOf("GET", "POST"), sent)
        card.close()
        assertTrue(job.isCancelled)
        answer.complete(proposalJson("done"))
        kotlinx.coroutines.yield()
        assertNull(card.start(this) { checkAgain() })
        card.checkAgain()
        card.decide(true)
        assertEquals(listOf("GET", "POST"), sent)
        assertEquals(ProposalStatus.Open, card.proposal?.status)
    }

    // Round 3, item 1: outside the question's own team the card reads nothing and shows no target, before and after.
    @Test fun outsideItsTeamTheCardReadsAndShowsNothing() = runTest {
        var team: String? = null
        val server = Server(listOf({ proposalJson("executing") }, { proposalJson("executing") }), decision = { proposalJson("done") })
        val card = flow(server, inContext = { team == "team1" })
        card.open()
        card.checkAgain()
        card.decide(true)
        assertFalse(card.shown())
        assertNull(card.heading("Rename the Bot to Ajudante 2?"))
        assertEquals(emptyList<String>(), server.sent)
        team = "team2"
        card.open()
        assertEquals(emptyList<String>(), server.sent)
        team = "team1"
        var reads = 0
        val following = flow(server, inContext = { team == "team1" && reads++ < 2 })
        following.open()
        assertTrue(following.proposal != null)
        assertFalse(following.shown())
        assertFalse(following.decidable())
        val before = server.sent.size
        following.checkAgain()
        following.decide(true)
        assertEquals(before, server.sent.size)
        assertEquals(0, server.decisions)
    }

    // Round 3, item 2: a cancelled read or decision cancels its HTTP call.
    @Test fun aCancelledRequestCancelsItsCall() = runTest {
        var cancelled = false
        var enqueued = false
        val call = java.lang.reflect.Proxy.newProxyInstance(okhttp3.Call::class.java.classLoader, arrayOf(okhttp3.Call::class.java)) { _, method, _ ->
            when (method.name) {
                "enqueue" -> { enqueued = true; null }
                "cancel" -> { cancelled = true; null }
                "isCanceled" -> cancelled
                "isExecuted" -> enqueued
                "hashCode" -> 0
                "equals" -> false
                "toString" -> "FakeCall"
                else -> throw UnsupportedOperationException(method.name)
            }
        } as okhttp3.Call
        val job = launch { ChatSettingsApi.await(call) }
        kotlinx.coroutines.yield()
        assertTrue(enqueued)
        assertFalse(cancelled)
        job.cancel()
        job.join()
        assertTrue(cancelled)
    }

    // Round 4, item 1: outside its team the card shows only the other-team notice, none of the question's text.
    @Test fun outsideItsTeamTheQuestionIsNotShown() = runTest {
        var team: String? = "team2"
        val card = flow(Server(listOf({ proposalJson() })), inContext = { team == "team1" })
        assertNull(card.heading("Rename the Bot to Ajudante 2?"))
        team = null
        assertNull(card.heading("Rename the Bot to Ajudante 2?"))
        team = "team1"
        assertEquals("Rename the Bot to Ajudante 2?", card.heading("Rename the Bot to Ajudante 2?"))
        card.close()
        assertNull(card.heading("Rename the Bot to Ajudante 2?"))
    }

    // Round 5: a settings tool's details show a short text in the app's language, never its raw result.
    @Test fun settingsToolDetailsShowAShortText() {
        val proposed = json("""{"proposalId":"p1","setting":"bot.name","before":"Ajudante","after":"Ajudante 2","next":"Call request_user_decision now"}""")
        fun mcp(text: String, error: Boolean = false) = JsonValue.obj("content" to JsonValue.arr(JsonValue.obj("type" to JsonValue.Str("text"),
            "text" to JsonValue.Str(text))), "isError" to JsonValue.Bool(error))
        val read = "mcp__mexerica__mexerica_settings_read"
        val propose = "nuphos-settings: mexerica_settings_propose"
        // Success.
        assertEquals(R.string.mexerica_chat_settings_detail_read, ChatSettingsContract.detailText(read, json("""{"settings":[]}"""), null, false))
        assertEquals(R.string.mexerica_chat_settings_detail_proposed, ChatSettingsContract.detailText(propose, proposed, null, false))
        assertEquals(R.string.mexerica_chat_settings_detail_proposed, ChatSettingsContract.detailText(propose, mcp(proposed.prettyPrinted), null, false))
        // An error with isError.
        assertEquals(R.string.mexerica_chat_settings_detail_propose_failed,
            ChatSettingsContract.detailText(propose, mcp("Pass `value` as a string.", error = true), null, false))
        assertEquals(R.string.mexerica_chat_settings_detail_read_failed,
            ChatSettingsContract.detailText(read, mcp("Unknown setting.", error = true), null, false))
        // An error text, or a failed call.
        assertEquals(R.string.mexerica_chat_settings_detail_propose_failed, ChatSettingsContract.detailText(propose, null, "Pass `value` as a string.", false))
        assertEquals(R.string.mexerica_chat_settings_detail_read_failed, ChatSettingsContract.detailText(read, null, null, failed = true))
        // A literal value that looks like JSON: nothing raw is shown, so nothing of it is hidden or changed.
        val literal = json("""{"proposalId":"p1","setting":"bot.name","before":"Ajudante","after":"{\"hint\":\"azul\"}"}""")
        assertEquals(R.string.mexerica_chat_settings_detail_proposed, ChatSettingsContract.detailText(propose, literal, null, false))
        // No result yet: the details say so as for any tool.
        assertNull(ChatSettingsContract.detailText(read, null, null, false))
        // Any other tool keeps its own output and error.
        assertNull(ChatSettingsContract.detailText("Bash", proposed, null, false))
        assertNull(ChatSettingsContract.detailText("mcp__linear__create_issue", mcp("x", error = true), "boom", true))
        assertNull(ChatSettingsContract.detailText("select:mcp__nuphos-tools__rename_conversation,mcp__mexerica__mexerica_settings_read", proposed, null, false))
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
