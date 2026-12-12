package ai.nuphos.android.mexerica.projects

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.AgentConversation
import ai.nuphos.android.session.ConversationNesting
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ProjectsTest {
    private val id = "00000000-0000-4000-8000-000000000001"
    private val project = """{"id":"$id","name":"Loja","folder":"Mexerica/loja","repos":[{"fullName":"acme/loja","branch":"main"},{"x":1}],
        "instructions":"Use pnpm.","visibility":"members","memberIds":["bia"],"createdBy":"ana","canEdit":true,"revision":3,"later":true}"""
    private val calls = mutableListOf<Triple<String, String, JsonValue?>>()
    private fun api(respond: (String, String) -> String) = ProjectsApi("team1") { method, path, body ->
        calls += Triple(method, path, body)
        respond(method, path)
    }

    @Test fun anOldServerHasNoProjects() = runTest {
        assertFalse(api { _, _ -> throw AgentChatApi.Conflict.Other("not_found", "Not found", 404) }.supported())
        assertEquals("teams/team1/mexerica-projects/capabilities", calls.single().second)
        assertTrue(api { _, _ -> """{"projects":1,"botProjects":1}""" }.supported())
    }

    @Test fun aProjectReadsBackAndABadRowIsDropped() = runTest {
        val read = api { _, _ -> """{"projects":[$project,{"id":"x"}]}""" }.list()
        assertEquals(1, read.size)
        val loja = read.single()
        assertEquals(listOf(ProjectRepo("acme/loja", "main")), loja.repos)
        assertEquals(ProjectVisibility.Members, loja.visibility)
        assertEquals(3L, loja.revision)
        assertNull(ProjectsContract.parseProject(JsonValue.parse(project.replace("Mexerica/loja", "../etc"))))
    }

    @Test fun theFormSendsWhatTheServerTakes() = runTest {
        val draft = ProjectDraft(" Loja ", listOf(ProjectRepo("acme/loja", "release")), "x", ProjectVisibility.Team, listOf("bia"))
        api { _, _ -> project }.update(id, 3, draft)
        val (method, path, body) = calls.single()
        assertEquals("PATCH", method)
        assertEquals("teams/team1/mexerica-projects/$id", path)
        assertEquals(3.0, body?.get("expectedRevision")?.numberValue)
        assertEquals("Loja", body?.get("name")?.stringValue)
        assertEquals(emptyList<JsonValue>(), body?.get("memberIds")?.arrayValue)
        assertEquals("release", body?.get("repos")?.get(0)?.get("branch")?.stringValue)
    }

    @Test fun aBotMovesOrLeaves() = runTest {
        val source = api { _, _ -> "" }
        source.moveBot("bot-1", id)
        source.moveBot("bot-1", null)
        assertEquals("teams/team1/mexerica-projects/bots/bot-1", calls[0].second)
        assertEquals(id, calls[0].third?.get("projectId")?.stringValue)
        assertEquals(JsonValue.Null, calls[1].third?.get("projectId"))
    }

    @Test fun branchesAndDrafts() {
        listOf("main", "feat/mep-1", "release-1.2").forEach { assertTrue(it, ProjectsContract.isBranchName(it)) }
        listOf("", "-x", "a..b", "a b", "x.lock", "/a", "a/", "a@{1}").forEach { assertFalse(it, ProjectsContract.isBranchName(it)) }
        assertFalse(ProjectsContract.valid(ProjectDraft("  ")))
        assertFalse(ProjectsContract.valid(ProjectDraft("L", listOf(ProjectRepo("o/..", "main")))))
        assertFalse(ProjectsContract.valid(ProjectDraft("L", listOf(ProjectRepo("a/b", "main"), ProjectRepo("A/B", "dev")))))
        assertTrue(ProjectsContract.valid(ProjectDraft("L", listOf(ProjectRepo("a/b", "main")))))
    }

    @Test fun projectsFoldTheirTasksAtTheTopOfTasks() {
        val loja = ProjectsContract.parseProject(JsonValue.parse(project))!!
        val rows = listOf(
            AgentConversation(sessionId = "a", title = "a", mexericaProjectId = id),
            AgentConversation(sessionId = "b", title = "b"),
            AgentConversation(sessionId = "c", title = "c", parentSessionId = "a", mexericaProjectId = id),
        )
        assertEquals(rows, ProjectsContract.withServerProjects(rows, emptyList(), "None"))
        val out = ProjectsContract.withServerProjects(rows, listOf(loja), "None")
        val head = ProjectsContract.ROW_PREFIX + id
        assertEquals(listOf(head, ConversationNesting.NO_PROJECT, "a", "b", "c"), out.map { it.sessionId })
        assertTrue(out.first().isProject)
        assertEquals(head, out.first { it.sessionId == "a" }.parentSessionId)
        assertEquals(ConversationNesting.NO_PROJECT, out.first { it.sessionId == "b" }.parentSessionId)
        assertEquals("a", out.first { it.sessionId == "c" }.parentSessionId)
    }
}
