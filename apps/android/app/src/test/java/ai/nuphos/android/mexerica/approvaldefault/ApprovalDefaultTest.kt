package ai.nuphos.android.mexerica.approvaldefault

import ai.nuphos.android.model.PermissionMode
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** MEP-1429: the mode new conversations start in when nobody picked one, against servers with and without the check. */
class ApprovalDefaultTest {
    private class Storage(
        val values: MutableMap<String, String> = mutableMapOf(),
        var readable: Boolean = true,
        var writable: Boolean = true,
    ) : ModeStorage {
        override fun read(key: String): String? = if (readable) values[key] else throw IllegalStateException("unreadable")
        override fun write(key: String, value: String): Boolean {
            if (writable) values[key] = value
            return writable
        }
    }

    private fun noticed() = Storage(mutableMapOf(ApprovalDefault.NOTICE_KEY to "1"))

    @Test fun onlyCatastropheGuardOneCounts() {
        assertTrue(ApprovalDefault.offered("""{"roleAvatars":true,"catastropheGuard":1}"""))
        for (answer in listOf(null, "", "{}", """{"catastropheGuard":true}""", """{"catastropheGuard":2}""", "[]", "not json")) {
            assertFalse(answer.toString(), ApprovalDefault.offered(answer))
        }
    }

    @Test fun theServerAnnouncesTheCheckWhereTheAppReadsIt() {
        val capability = File("../../backend/src/mexerica/command-guard/capability.ts").readText()
        assertTrue(capability.contains("catastropheGuard: 1"))
        val route = File("../../backend/src/routes/agent/routes-conversations-avatar.ts").readText()
        assertTrue(route.contains("agent.get('/${ApprovalDefault.CAPABILITIES_PATH.removePrefix("agent/")}'"))
    }

    @Test fun aSavedPickAlwaysWins() {
        val auto = Storage(mutableMapOf(ApprovalDefault.MODE_KEY to "auto", ApprovalDefault.NOTICE_KEY to "1"))
        assertEquals(PermissionMode.Auto, ApprovalDefault.resolve(auto, guarded = true))
        val bypass = Storage(mutableMapOf(ApprovalDefault.MODE_KEY to "bypass"))
        assertEquals(PermissionMode.Bypass, ApprovalDefault.resolve(bypass, guarded = false))
    }

    @Test fun nothingSavedNeedsTheCheckAndTheNotice() {
        assertEquals(PermissionMode.Bypass, ApprovalDefault.resolve(noticed(), guarded = true))
        assertEquals("an older server keeps asking first", PermissionMode.Auto, ApprovalDefault.resolve(noticed(), guarded = false))
        assertEquals("no notice on record yet", PermissionMode.Auto, ApprovalDefault.resolve(Storage(), guarded = true))
        assertEquals("unreadable storage asks first", PermissionMode.Auto, ApprovalDefault.resolve(noticed().also { it.readable = false }, guarded = true))
    }

    @Test fun theNoticeIsTakenOnceAndOnlyWhenSaved() {
        val fresh = Storage()
        assertFalse("no notice on an older server", ApprovalDefault.takeNotice(fresh, guarded = false))
        assertTrue(ApprovalDefault.takeNotice(fresh, guarded = true))
        assertFalse("only once", ApprovalDefault.takeNotice(fresh, guarded = true))
        assertFalse("someone who picked sees none", ApprovalDefault.takeNotice(Storage(mutableMapOf(ApprovalDefault.MODE_KEY to "auto")), guarded = true))
        val unsaved = Storage(writable = false)
        assertFalse(ApprovalDefault.takeNotice(unsaved, guarded = true))
        assertEquals(PermissionMode.Auto, ApprovalDefault.resolve(unsaved, guarded = true))
    }

    @Test fun theFirstTurnAsksTheServerAgainAndAnyDoubtAsksFirst() = runBlocking {
        assertEquals(PermissionMode.Bypass, ApprovalDefault.confirm(noticed()) { true })
        assertEquals("the server dropped the check", PermissionMode.Auto, ApprovalDefault.confirm(noticed()) { false })
        assertEquals("no answer", PermissionMode.Auto, ApprovalDefault.confirm(noticed()) { error("offline") })
        var asked = false
        assertEquals("no notice", PermissionMode.Auto, ApprovalDefault.confirm(Storage()) { asked = true; true })
        assertFalse(asked)
        val picking = noticed()
        assertEquals("a pick made while the server is asked wins", PermissionMode.Auto,
            ApprovalDefault.confirm(picking) { picking.values[ApprovalDefault.MODE_KEY] = "auto"; true })
    }

    @Test fun theModelFollowsTheServerAndEveryPick() = runBlocking {
        val storage = Storage()
        val model = ApprovalDefaultModel(storage) { """{"catastropheGuard":1}""" }
        assertEquals(PermissionMode.Bypass, model.load())
        assertTrue(model.noticeDue)
        model.dismissNotice()
        val revision = model.revision
        model.save(PermissionMode.Auto)
        assertEquals(revision + 1, model.revision)
        assertEquals(PermissionMode.Auto, model.current())
        val older = ApprovalDefaultModel(Storage()) { throw java.io.IOException("404") }
        assertEquals(PermissionMode.Auto, older.load())
        assertFalse(older.noticeDue)
    }
}
