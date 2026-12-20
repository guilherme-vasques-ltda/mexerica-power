package ai.nuphos.android.mexerica.skillpacks

import ai.nuphos.android.R
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** MEP-172: skill packs by the contract Desktop's `skill-packs/contract.ts` and the server share. */
class SkillPacksTest {
    private data class Call(val method: String, val path: String, val query: List<Pair<String, String>>, val body: JsonValue?)

    private fun json(text: String) = JsonValue.parse(text)!!
    private val sha1 = "a".repeat(40)
    private val sha2 = "b".repeat(40)
    private val pack = """{"id":"mattpocock","repo":"mattpocock/skills","title":"Matt Pocock","publisher":"Matt","license":"MIT",
        "description":{"en":"Skills","pt-BR":"Skills pt"},"canRemove":true,"update":{"names":["tdd"]},
        "installed":[{"name":"tdd","commitSha":"$sha1","installedAt":"2026-12-01T00:00:00Z"},
                     {"name":"grill","commitSha":"$sha2","installedAt":"2026-12-03T00:00:00Z"}]}"""
    private val preview = """{"commitSha":"$sha2","reviewId":"r1","license":{"spdx":"MIT","matches":false},"skills":[
        {"name":"tdd","path":"skills/engineering/tdd","problem":null,"executables":["run.sh"]},
        {"name":"wip","path":"skills/in-progress/wip","problem":null,"executables":[]},
        {"name":"bad","path":"skills/engineering/bad","problem":{"code":"too_large","message":"Too large"},"executables":[]},
        {"name":"here","path":"skills/engineering/here","problem":{"code":"exists","message":""},"executables":[]}]}"""
    private val updates = """{"reviewId":"u1","updates":[
        {"name":"tdd","status":"update_available","latestCommit":"$sha2","edited":false,"changes":{"added":["a"],"changed":[],"removed":[]},"executables":[]},
        {"name":"grill","status":"update_available","latestCommit":"$sha2","edited":true,"changes":{"added":[],"changed":["b"],"removed":[]},"executables":[]},
        {"name":"old","status":"up_to_date","latestCommit":"$sha1","edited":false,"changes":{"added":[],"changed":[],"removed":[]},"executables":[]}]}"""

    private fun api(calls: MutableList<Call> = mutableListOf(), answer: (Call) -> String) =
        SkillPacksApi { method, path, query, body -> Call(method, path, query, body).also(calls::add).let(answer) }

    @Test fun onlyAServerThatAnnouncesPacksTurnsThemOn() = runTest {
        assertFalse(SkillPacksContract.parseCapabilities(json("{}")))
        assertFalse(SkillPacksContract.parseCapabilities(json("""{"skillPacks":2}""")))
        assertTrue(SkillPacksContract.parseCapabilities(json("""{"skillPacks":1}""")))
        assertFalse(api { throw AgentChatApi.Conflict.Other("route_not_found", "", 404) }.capabilities("t1"))
    }

    // Server one version behind: the section asks for nothing past the capabilities and stays hidden.
    @Test fun anOlderServerIsAskedNothingElse() = runTest {
        val calls = mutableListOf<Call>()
        val model = SkillPacksModel(api(calls) { "{}" }, "t1")
        model.load()
        assertFalse(model.offered)
        assertEquals(listOf("teams/t1/mexerica-skill-packs/capabilities"), calls.map { it.path })
    }

    @Test fun packsReadTheNewestVersionAndThePendingUpdates() {
        val packs = SkillPacksContract.parsePacks(json("""{"packs":[$pack,{"id":"broken"}]}"""))
        assertEquals(1, packs.size)
        assertEquals(sha2.take(7), packs[0].version)
        assertEquals(1, packs[0].pending)
        assertEquals("Skills pt", packs[0].describe("pt-BR"))
        assertEquals("Skills", packs[0].describe("en"))
    }

    // A server from before reviews sends no reviewId: the install cannot be confirmed, so the preview is unreadable.
    @Test fun aPreviewWithoutAReviewIsRefused() {
        assertNull(SkillPacksContract.parsePreview(json("""{"commitSha":"$sha1","skills":[]}""")))
        assertNull(SkillPacksContract.parseUpdates(json("""{"updates":[]}""")))
    }

    @Test fun installSendsTheReviewedCommitAndPicksNoInProgressSkill() {
        val read = SkillPacksContract.parsePreview(json(preview))!!
        assertEquals("MIT", read.license)
        assertFalse(read.licenseMatches)
        assertEquals(listOf("tdd"), SkillPacksContract.defaultSelection(read))
        assertEquals(listOf(null, null, "too_large", "exists"), read.skills.map { it.problem })
        val future = SkillPacksContract.parsePreview(json(preview.replace("\"too_large\"", "\"unknown_problem\"")))!!
        assertEquals("unknown_problem", future.skills[2].problem)
        assertEquals(
            json("""{"commitSha":"$sha2","names":["tdd"],"reviewId":"r1"}"""),
            SkillPacksContract.installBody(future, listOf("bad", "tdd")),
        )
        assertEquals(json("""{"commitSha":"$sha2","names":["tdd"],"reviewId":"r1"}"""), SkillPacksContract.installBody(read, listOf("tdd")))
    }

    @Test fun knownPreviewOutcomesHaveDistinctLocalLabels() {
        assertEquals(R.string.mexerica_skill_packs_already_installed, SkillPacksModel.reason("exists"))
        assertEquals(R.string.mexerica_skill_packs_skill_too_large, SkillPacksModel.reason("too_large"))
        assertEquals(R.string.mexerica_skill_packs_invalid_name, SkillPacksModel.reason("invalid_name"))
        assertEquals(R.string.mexerica_skill_packs_unsafe_path, SkillPacksModel.reason("unsafe_path"))
        assertEquals(R.string.mexerica_skill_packs_scan_incomplete, SkillPacksModel.reason("scan_incomplete"))
        assertEquals(R.string.mexerica_skill_packs_scan_incomplete_update, SkillPacksModel.reason("scan_incomplete", updating = true))
    }

    // A skill edited here is local content: it is never updatable and the update never overwrites edits.
    @Test fun anEditedSkillIsNeverUpdated() {
        val read = SkillPacksContract.parseUpdates(json(updates))!!
        assertEquals(listOf("tdd"), read.updates.filter { it.updatable }.map { it.name })
        assertEquals(json("""{"names":["tdd"],"overwriteEdited":[],"commits":{"tdd":"$sha2"},"reviewId":"u1"}"""),
            SkillPacksContract.updateBody(read, listOf("tdd", "grill")))
        assertNull(SkillPacksContract.updateBody(read, listOf("grill", "old")))
    }

    @Test fun installGoesThroughThePreviewAndReloads() = runTest {
        val calls = mutableListOf<Call>()
        val model = SkillPacksModel(api(calls) { call ->
            when {
                call.path.endsWith("/capabilities") -> """{"skillPacks":1}"""
                call.path.endsWith("/preview") -> preview
                call.path.endsWith("/install") -> """{"installed":[{"name":"tdd"}]}"""
                else -> """{"packs":[$pack]}"""
            }
        }, "t1")
        model.load()
        val read = model.packs!!.single()
        model.choose(read)
        assertTrue(model.step is SkillPacksModel.Step.Install)
        assertEquals(setOf("tdd"), model.selected)
        model.confirm()
        assertEquals(SkillPacksModel.Step.List, model.step)
        assertEquals(SkillPacksModel.Done(R.string.mexerica_skill_packs_installed_count, 1), model.done)
        val install = calls.single { it.path.endsWith("/install") }
        assertEquals(json("""{"commitSha":"$sha2","names":["tdd"],"reviewId":"r1"}"""), install.body)
        assertEquals(emptyList<Pair<String, String>>(), install.query)
    }

    @Test fun anExpiredReviewGoesBackToTheListAndABusyOneStays() = runTest {
        var refusal = "skill_pack_review_required"
        val model = SkillPacksModel(api { call ->
            when {
                call.path.endsWith("/capabilities") -> """{"skillPacks":1}"""
                call.path.endsWith("/updates") -> updates
                call.path.endsWith("/update") -> throw AgentChatApi.Conflict.Other(refusal, "", 409)
                else -> """{"packs":[$pack]}"""
            }
        }, "t1")
        model.load()
        model.showPersonal(true)
        model.checkUpdates(model.packs!!.single())
        refusal = "skill_pack_busy"
        model.confirm()
        assertTrue(model.step is SkillPacksModel.Step.Updates)
        assertEquals(R.string.mexerica_skill_packs_update_failed to R.string.mexerica_skill_packs_busy, model.problem)
        refusal = "skill_pack_review_required"
        model.confirm()
        assertEquals(SkillPacksModel.Step.List, model.step)
        assertEquals(R.string.mexerica_skill_packs_review_again, model.problem?.second)
    }

    // A write with no answer (a timeout) may still finish on the server, so the list is read again.
    @Test fun aWriteWithoutAnAnswerReadsTheListAgain() = runTest {
        var lists = 0
        val model = SkillPacksModel(api { call ->
            when {
                call.path.endsWith("/capabilities") -> """{"skillPacks":1}"""
                call.path.endsWith("/remove") -> throw java.net.SocketTimeoutException()
                else -> { lists++; """{"packs":[$pack]}""" }
            }
        }, "t1")
        model.load()
        model.remove(model.packs!!.single())
        assertEquals(2, lists)
        assertEquals(R.string.mexerica_skill_packs_remove_failed to null, model.problem)
    }

    @Test fun moreThanTheLimitIsNeverPickedAtOnce() = runTest {
        val many = (1..60).joinToString(",") { """{"name":"s$it","status":"update_available","latestCommit":"$sha2","edited":false,"problem":null}""" }
        val model = SkillPacksModel(api { call ->
            when {
                call.path.endsWith("/capabilities") -> """{"skillPacks":1}"""
                call.path.endsWith("/updates") -> """{"reviewId":"u1","updates":[$many]}"""
                else -> """{"packs":[$pack]}"""
            }
        }, "t1")
        model.load()
        model.checkUpdates(model.packs!!.single())
        assertEquals(SkillPacksContract.MAX_NAMES, model.selected.size)
    }

    @Test fun thePhoneNoticeNeedsItsKindAPackAndACount() {
        assertEquals("Pack" to 2, SkillPackPush.parse(mapOf("kind" to SkillPackPush.KIND, "pack" to "Pack", "count" to "2")))
        assertNull(SkillPackPush.parse(mapOf("kind" to "chat", "pack" to "Pack", "count" to "2")))
        assertNull(SkillPackPush.parse(mapOf("kind" to SkillPackPush.KIND, "pack" to "Pack")))
        assertNull(SkillPackPush.parse(mapOf("kind" to SkillPackPush.KIND, "pack" to "", "count" to "2")))
    }
}
