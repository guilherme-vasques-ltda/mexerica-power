package ai.nuphos.android.mexerica

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.TeamMember
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** MEP-96: team connections and share requests on Android, by the contract Desktop's `team-contract.ts` and the server share (MEP-52). */
class TeamScreenTest {
    private data class Call(val method: String, val path: String, val body: JsonValue?)

    private fun json(text: String) = JsonValue.parse(text)!!
    private fun caps(extra: String = "") =
        ChatConnectContract.parseCapabilities(json("""{"composioCatalog":true,"composioConnections":true$extra}"""))
    private val oldServer = caps()
    private val team = caps(""","composioTeamConnections":1,"composioShareRequests":1""")
    private val newServer = caps(""","composioTeamConnections":1,"composioShareRequests":1,"composioTeamOwnership":1,"composioTeamReconnect":1""")
    private val id = "0123456789abcdef01234567"
    private val member = "aaaaaaaaaaaaaaaaaaaaaaaa"

    private fun row(extra: String = "", status: String = "active") =
        """{"id":"$id","toolkit":"gmail","serviceName":"Gmail","identity":"a@b.c","status":"$status","displayName":"Gmail 1","name":null,"number":1$extra}"""
    private val adminFields = ""","memberAllowList":["$member"],"listRevision":3,"authorizedBy":"$member""""
    private fun list(vararg rows: String) = """{"version":1,"connections":[${rows.joinToString(",")}]}"""
    private val request = """{"connectionId":"$id","requestedBy":"$member","createdAt":"2026-12-01T00:00:00Z","toolkit":"gmail","serviceName":"Gmail",
        "identity":"a@b.c","preview":{"name":"Work","number":2,"displayName":"Work","nameAvailable":false,"revision":7}}"""

    private fun http(calls: MutableList<Call>, answer: suspend (Call) -> String): suspend (String, String, List<Pair<String, String>>, JsonValue?) -> String =
        { method, path, _, body -> Call(method, path, body).also(calls::add).let { answer(it) } }

    private fun model(calls: MutableList<Call>, isAdmin: Boolean = true, answer: suspend (Call) -> String) =
        TeamModel(TeamApi(http(calls, answer)), ChatConnectApi(http(calls, answer)), "t1", isAdmin) { listOf(TeamMember(member, name = "Ana")) }

    @Test fun capabilitiesAreReadOnlyWhenAnnouncedAsVersionOne() {
        assertEquals(TeamScreens(false, false), TeamContract.screens(oldServer))
        assertEquals(TeamScreens(false, false), TeamContract.screens(caps(""","composioTeamConnections":true,"composioShareRequests":1""")))
        assertEquals(TeamScreens(true, false), TeamContract.screens(caps(""","composioTeamConnections":1""")))
        assertEquals(TeamScreens(true, true), TeamContract.screens(team))
        assertFalse(team.teamOwnership)
        assertFalse(team.teamReconnect)
        assertTrue(newServer.teamOwnership && newServer.teamReconnect)
        assertFalse(ChatConnectContract.parseCapabilities(json("""{"composioCatalog":true,"composioTeamConnections":1,"composioTeamOwnership":1}""")).teamOwnership)
        assertEquals(TeamScreens(false, false), TeamContract.screens(null))
    }

    // Server one version behind: nothing is drawn and no team route is asked.
    @Test fun anOlderServerShowsNothingAndAsksForNothing() = runTest {
        val calls = mutableListOf<Call>()
        val model = model(calls) { error("asked ${it.path}") }
        model.load(oldServer)
        assertFalse(model.visible)
        assertTrue(calls.isEmpty())
    }

    @Test fun aServerWithTheSwitchOffHidesTheSection() = runTest {
        for (code in listOf("composio_team_connections_disabled", "route_not_found", "not_found")) {
            val model = model(mutableListOf()) { throw AgentChatApi.Conflict.Other(code, "", 404) }
            model.load(team)
            assertFalse(code, model.visible)
        }
    }

    @Test fun anUnknownListVersionReadsAsNone() {
        assertNull(TeamContract.parseConnections(json("""{"version":2,"connections":[${row()}]}""")))
        assertNull(TeamContract.parseRequests(json("""{"version":2,"requests":[]}""")))
    }

    // Client one version behind a newer server: fields it does not know are ignored; a row from an older server lacks the new ones.
    @Test fun rowsParseWithAndWithoutTheNewFields() {
        val old = TeamContract.parseConnections(json(list(row(adminFields))))!!.single()
        assertFalse(old.viewerIsOwner)
        assertFalse(old.fromShare)
        assertEquals(TeamAdmin(listOf(member), 3, member), old.admin)
        val new = TeamContract.parseConnections(json(list(row(""","viewerIsOwner":true,"fromShare":true,"somethingLater":{"x":1}"""))))!!.single()
        assertTrue(new.viewerIsOwner && new.fromShare)
        assertNull(new.admin)
        val stopped = TeamContract.parseConnection(json(row(""","orphanedAt":"2026-12-01T00:00:00Z"$adminFields""")))!!
        assertTrue(stopped.stopped)
    }

    @Test fun makePrivateFollowsTheOwnershipAnnouncement() {
        val plain = TeamContract.parseConnection(json(row()))!!
        val owned = TeamContract.parseConnection(json(row(""","viewerIsOwner":true,"fromShare":true""")))!!
        val ownedNotShared = TeamContract.parseConnection(json(row(""","viewerIsOwner":true,"fromShare":false""")))!!
        assertTrue(TeamContract.canMakePrivate(plain, team))
        assertFalse(TeamContract.canMakePrivate(plain, newServer))
        assertFalse(TeamContract.canMakePrivate(ownedNotShared, newServer))
        assertTrue(TeamContract.canMakePrivate(owned, newServer))
        assertFalse(TeamContract.canMakePrivate(owned, caps(""","composioTeamConnections":1""")))
        assertFalse(TeamContract.canMakePrivate(owned.copy(stopped = true), newServer))
    }

    @Test fun reconnectReplacesTheSameConnectionOnlyWhereAnnounced() = runTest {
        val stopped = TeamContract.parseConnection(json(row(""","orphanedAt":"2026-12-01T00:00:00Z"$adminFields""")))!!
        assertTrue(TeamContract.canReconnect(stopped, isAdmin = true))
        assertFalse(TeamContract.canReconnect(stopped, isAdmin = false))
        assertFalse(TeamContract.canReconnect(TeamContract.parseConnection(json(row(adminFields)))!!, isAdmin = true))
        assertTrue(TeamContract.canReconnect(TeamContract.parseConnection(json(row(adminFields, status = "needs_reconnect")))!!, isAdmin = true))
        assertNull(TeamContract.reconnectTarget(stopped, team))
        assertEquals(id, TeamContract.reconnectTarget(stopped, newServer))

        val calls = mutableListOf<Call>()
        val api = ChatConnectApi(http(calls) { """{"state":"s1","authorizeUrl":"https://connect.composio.dev/link/x"}""" })
        api.start("t1", "gmail", TeamContract.reconnectTarget(stopped, team), team = true)
        api.start("t1", "gmail", TeamContract.reconnectTarget(stopped, newServer), team = true)
        assertEquals(listOf("teams/t1/composio-connections/team/start", "teams/t1/composio-connections/team/start"), calls.map { it.path })
        assertNull(calls[0].body!!["reconnect"])
        assertEquals(id, calls[1].body!!["reconnect"]?.stringValue)
    }

    @Test fun aTeamSignInCompletesOnTheTeamRoute() = runTest {
        val calls = mutableListOf<Call>()
        val api = ChatConnectApi(http(calls) { row(adminFields) })
        api.complete("t1", "s1", "c1", asNew = false, team = true)
        api.complete("t1", "s1", "c1", asNew = false)
        assertEquals(listOf("teams/t1/composio-connections/team/complete", "teams/t1/composio-connections/complete"), calls.map { it.path })
    }

    @Test fun anAdministratorReadsTheListTeamNamesRequestsAndMembers() = runTest {
        val calls = mutableListOf<Call>()
        val model = model(calls) { call ->
            when (call.path) {
                "teams/t1/composio-connections/team" -> list(row(adminFields))
                "teams/t1/composio-connections/team/requests" -> """{"version":1,"requests":[$request]}"""
                "teams/t1/connection-names/composio-gmail" -> """{"version":1,"connections":[{"id":"$id","displayName":"Mail","name":"Mail","revision":4,"editable":true}]}"""
                else -> error(call.path)
            }
        }
        model.load(team)
        assertTrue(model.visible)
        assertEquals("Mail", model.label(model.connections!!.single()))
        assertEquals("Ana", model.memberName(member))
        assertEquals(1, model.requests.size)
        assertTrue(TeamContract.canRename(model.connections!!.single(), true, model.named[id]))
        assertTrue(calls.all { it.method == "GET" })
    }

    // MEP-242: only an answer clears the pending requests; a failed read keeps them and says so.
    @Test fun aFailedReadOfTheRequestsKeepsThemAndSaysSo() = runTest {
        var requests: String? = """{"version":1,"requests":[$request]}"""
        val model = model(mutableListOf()) { call ->
            when {
                call.path.endsWith("/requests") -> requests ?: throw AgentChatApi.Conflict.Other("internal_error", "", 500)
                call.path == "teams/t1/composio-connections/team" -> list()
                else -> """{"version":1,"connections":[]}"""
            }
        }
        requests = null
        model.load(team)
        assertTrue(model.requestsFailed && model.requests.isEmpty())
        requests = """{"version":1,"requests":[$request]}"""
        model.load(team)
        assertFalse(model.requestsFailed)
        requests = null
        model.load(team)
        assertTrue(model.requestsFailed)
        assertEquals(1, model.requests.size)
        model.refreshRequests()
        assertTrue(model.requestsFailed)
        assertEquals(1, model.requests.size)
        requests = """{"version":1,"requests":[]}"""
        model.refreshRequests()
        assertFalse(model.requestsFailed)
        assertTrue(model.requests.isEmpty())
    }

    // MEP-243: the members are read on every load, so joins and removals show.
    @Test fun membersAreReadAgainOnEveryLoad() = runTest {
        val bia = "bbbbbbbbbbbbbbbbbbbbbbbb"
        var people: List<TeamMember>? = listOf(TeamMember(member, name = "Ana"))
        val api = TeamApi(http(mutableListOf()) { if (it.path.endsWith("/requests")) """{"version":1,"requests":[]}""" else list() })
        val model = TeamModel(api, ChatConnectApi(http(mutableListOf()) { list() }), "t1", true) { people ?: error("offline") }
        model.load(team)
        assertEquals("Ana", model.memberName(member))
        people = listOf(TeamMember(member, name = "Ana"), TeamMember(bia, name = "Bia"))
        model.load()
        assertEquals("Bia", model.memberName(bia))
        people = null
        model.load()
        assertEquals("Bia", model.memberName(bia))
        people = listOf(TeamMember(bia, name = "Bia"))
        model.load()
        assertNull(model.memberName(member))
        assertEquals("Bia", model.memberName(bia))
    }

    @Test fun aMemberWithoutTeamConnectionsSeesNothingAndNoRequestsAreRead() = runTest {
        val calls = mutableListOf<Call>()
        val model = model(calls, isAdmin = false) { list() }
        model.load(team)
        assertFalse(model.visible)
        assertEquals(listOf("teams/t1/composio-connections/team"), calls.map { it.path })
    }

    @Test fun aListChangedMeanwhileIsToldAndReadAgain() = runTest {
        val calls = mutableListOf<Call>()
        val model = model(calls) { call ->
            when {
                call.method == "PATCH" -> throw AgentChatApi.Conflict.Other("composio_team_list_changed", "", 409)
                call.path.endsWith("/requests") -> """{"version":1,"requests":[]}"""
                call.path == "teams/t1/composio-connections/team" -> list(row(adminFields))
                else -> """{"version":1,"connections":[]}"""
            }
        }
        model.load(team)
        val before = calls.size
        val error = model.setMembers(model.connections!!.single(), listOf(member))
        assertEquals(TeamError.ListChanged, error)
        val patch = calls[before]
        assertEquals("teams/t1/composio-connections/team/$id/members", patch.path)
        assertEquals(3.0, patch.body!!["listRevision"]?.numberValue)
        assertTrue(calls.drop(before + 1).any { it.method == "GET" && it.path == "teams/t1/composio-connections/team" })
        assertFalse(model.busy)
    }

    @Test fun shareRequestsParseAndApproveWaitsForAFreeName() {
        val parsed = TeamContract.parseRequests(json("""{"version":1,"requests":[$request,{"connectionId":"x"}]}"""))!!
        val one = parsed.single()
        assertEquals(SharePreview("Work", 2, "Work", false, 7), one.preview)
        assertTrue(TeamContract.approveBlocked(one, "Work"))
        assertTrue(TeamContract.approveBlocked(one, "  "))
        assertFalse(TeamContract.approveBlocked(one, "Work 2"))
        assertNull(TeamContract.chosenName(one, " Work "))
        assertEquals("Personal", TeamContract.chosenName(one, " Personal "))
        val free = one.copy(preview = one.preview.copy(nameAvailable = true))
        assertFalse(TeamContract.approveBlocked(free, "Work"))
    }

    @Test fun approveSendsTheRevisionAndOnlyAChangedName() = runTest {
        val calls = mutableListOf<Call>()
        val model = model(calls) { call -> if (call.method == "POST") "" else list() }
        val req = TeamContract.parseRequest(json(request))!!.let { it.copy(preview = it.preview.copy(nameAvailable = true)) }
        assertNull(model.approve(req, "Work"))
        assertNull(model.approve(req, "Other"))
        val posts = calls.filter { it.method == "POST" }
        assertEquals("teams/t1/composio-connections/team/requests/$id/approve", posts[0].path)
        assertEquals(7.0, posts[0].body!!["revision"]?.numberValue)
        assertNull(posts[0].body!!["name"])
        assertEquals("Other", posts[1].body!!["name"]?.stringValue)
        assertEquals(TeamError.NameUnavailable, model.approve(req.copy(preview = req.preview.copy(nameAvailable = false)), "Work"))
        assertEquals(2, calls.count { it.method == "POST" })
    }

    @Test fun shareDeclineAndMakePrivateUseTheirRoutes() = runTest {
        val calls = mutableListOf<Call>()
        val model = model(calls, isAdmin = false) { call -> if (call.method == "GET") list() else "" }
        model.load(team)
        assertNull(model.requestShare(id))
        assertNull(model.decline(TeamContract.parseRequest(json(request))!!))
        assertNull(model.makePrivate(TeamContract.parseConnection(json(row()))!!))
        val writes = calls.filter { it.method != "GET" }
        assertEquals(listOf("POST teams/t1/composio-connections/team/requests", "DELETE teams/t1/composio-connections/team/requests/$id",
            "POST teams/t1/composio-connections/team/requests/$id/unshare"), writes.map { it.method + " " + it.path })
        assertEquals(id, writes[0].body!!["id"]?.stringValue)
    }

    // An older server refuses "Make private" for a member who did not share it: the screen tells why.
    @Test fun refusalsMapToTheirReasons() {
        assertEquals(TeamError.Gone, TeamContract.error("connection_not_found"))
        assertEquals(TeamError.Gone, TeamContract.error("composio_connection_not_found"))
        assertEquals(TeamError.ListChanged, TeamContract.error("composio_team_list_changed"))
        assertEquals(TeamError.NameUnavailable, TeamContract.error("connection_name_unavailable"))
        assertEquals(TeamError.Unavailable, TeamContract.error("composio_share_requests_disabled"))
        assertEquals(TeamError.Failed, TeamContract.error("something_new"))
        assertEquals(TeamError.Failed, TeamContract.error(null))
    }

    @Test fun aTeamRenameUsesTheTeamSpace() = runTest {
        val calls = mutableListOf<Call>()
        val model = model(calls) { call ->
            when {
                call.method == "PATCH" -> ""
                call.path.startsWith("teams/t1/connection-names/") -> """{"version":1,"connections":[{"id":"$id","displayName":"Mail","name":"Mail","revision":4,"editable":true}]}"""
                call.path.endsWith("/requests") -> """{"version":1,"requests":[]}"""
                else -> list(row(adminFields))
            }
        }
        model.load(team)
        assertEquals(CatalogRename.Done, model.rename(model.connections!!.single(), " Work "))
        val patch = calls.single { it.method == "PATCH" }
        assertEquals("teams/t1/connection-names/composio-gmail", patch.path)
        assertEquals("Work", patch.body!!["name"]?.stringValue)
        assertEquals(4.0, patch.body["revision"]?.numberValue)
    }
}
