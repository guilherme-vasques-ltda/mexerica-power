package ai.nuphos.android.mexerica.approvaldefault

import ai.nuphos.android.model.PermissionMode
import android.content.SharedPreferences
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** MEP-1429: the app's preferences as Android keeps them, where a failed `commit` still changes memory. */
class PrefsModeStorageTest {
    /** Like Android's own: `commit` changes memory first and returns false when the disk write fails. */
    private class Prefs(var diskWorks: Boolean = true, var commitThrows: Boolean = false) : SharedPreferences {
        val memory = mutableMapOf<String, Any?>()
        val disk = mutableMapOf<String, Any?>()

        override fun getAll(): MutableMap<String, *> = memory.toMutableMap()
        override fun getString(key: String, defValue: String?): String? = memory[key] as? String ?: defValue
        override fun getStringSet(key: String, defValues: MutableSet<String>?): MutableSet<String>? = defValues
        override fun getInt(key: String, defValue: Int): Int = defValue
        override fun getLong(key: String, defValue: Long): Long = defValue
        override fun getFloat(key: String, defValue: Float): Float = defValue
        override fun getBoolean(key: String, defValue: Boolean): Boolean = defValue
        override fun contains(key: String): Boolean = key in memory
        override fun registerOnSharedPreferenceChangeListener(listener: SharedPreferences.OnSharedPreferenceChangeListener?) {}
        override fun unregisterOnSharedPreferenceChangeListener(listener: SharedPreferences.OnSharedPreferenceChangeListener?) {}

        override fun edit(): SharedPreferences.Editor = object : SharedPreferences.Editor {
            val changes = mutableMapOf<String, Any?>()
            override fun putString(key: String, value: String?) = also { changes[key] = value }
            override fun putStringSet(key: String, values: MutableSet<String>?) = also { changes[key] = values }
            override fun putInt(key: String, value: Int) = also { changes[key] = value }
            override fun putLong(key: String, value: Long) = also { changes[key] = value }
            override fun putFloat(key: String, value: Float) = also { changes[key] = value }
            override fun putBoolean(key: String, value: Boolean) = also { changes[key] = value }
            override fun remove(key: String) = also { changes[key] = null }
            override fun clear() = also { memory.keys.forEach { changes[it] = null } }
            private fun toMemory() = changes.forEach { (k, v) -> if (v == null) memory.remove(k) else memory[k] = v }
            override fun commit(): Boolean {
                toMemory()
                if (commitThrows) throw IllegalStateException("disk gone")
                if (diskWorks) disk.putAll(memory)
                return diskWorks
            }
            override fun apply() {
                toMemory()
            }
        }
    }

    @Test fun aPickStaysWithTheAccountThatMadeIt() {
        val prefs = Prefs()
        PrefsModeStorage(prefs, "first").write(ApprovalDefault.MODE_KEY, "auto")

        assertNull(PrefsModeStorage(prefs, "second").read(ApprovalDefault.MODE_KEY))
        PrefsModeStorage(prefs, "second").write(ApprovalDefault.MODE_KEY, "bypass")

        assertEquals("auto", PrefsModeStorage(prefs, "first").read(ApprovalDefault.MODE_KEY))
        assertEquals("bypass", PrefsModeStorage(prefs, "second").read(ApprovalDefault.MODE_KEY))
    }

    @Test fun theDevicePickOfAnEarlierVersionGoesToTheFirstAccountOnly() {
        val prefs = Prefs()
        prefs.memory[ApprovalDefault.MODE_KEY] = "auto"

        assertEquals("auto", PrefsModeStorage(prefs, "first").read(ApprovalDefault.MODE_KEY))
        assertEquals("auto", PrefsModeStorage(prefs, "first").read(ApprovalDefault.MODE_KEY))
        assertNull(PrefsModeStorage(prefs, "second").read(ApprovalDefault.MODE_KEY))
    }

    @Test fun aNoticeTheDiskRefusedDoesNotTurnOnFullAccess() = runBlocking {
        val prefs = Prefs(diskWorks = false)
        val storage = PrefsModeStorage(prefs)
        assertFalse(ApprovalDefault.takeNotice(storage, guarded = true))
        assertNull(prefs.getString(ApprovalDefault.NOTICE_KEY, null))
        assertEquals(PermissionMode.Auto, ApprovalDefault.resolve(storage, guarded = true))
        val model = ApprovalDefaultModel(storage) { """{"catastropheGuard":1}""" }
        assertEquals("a notice that is not on disk asks first", PermissionMode.Auto, model.load())
        assertFalse(model.noticeDue)
        assertEquals(PermissionMode.Auto, model.confirm())
    }

    @Test fun aCommitThatThrowsAfterChangingMemoryLeavesNothingBehind() {
        val prefs = Prefs(commitThrows = true)
        val storage = PrefsModeStorage(prefs)
        assertFalse(ApprovalDefault.takeNotice(storage, guarded = true))
        assertNull(prefs.getString(ApprovalDefault.NOTICE_KEY, null))
        assertEquals(PermissionMode.Auto, ApprovalDefault.resolve(storage, guarded = true))
    }

    @Test fun aSavedNoticeStillTurnsOnFullAccess() = runBlocking {
        val storage = PrefsModeStorage(Prefs())
        val model = ApprovalDefaultModel(storage) { """{"catastropheGuard":1}""" }
        assertEquals(PermissionMode.Bypass, model.load())
        assertTrue(model.noticeDue)
    }

    @Test fun aPickTheDiskRefusedKeepsTheOneBeforeOnDiskAndAppliesForNow() = runBlocking {
        val prefs = Prefs()
        val storage = PrefsModeStorage(prefs)
        assertTrue(storage.write(ApprovalDefault.MODE_KEY, "auto"))
        prefs.diskWorks = false
        val model = ApprovalDefaultModel(storage) { """{"catastropheGuard":1}""" }
        model.save(PermissionMode.Bypass)
        assertEquals("auto", prefs.getString(ApprovalDefault.MODE_KEY, null))
        assertEquals(PermissionMode.Bypass, model.current())
        assertEquals(PermissionMode.Bypass, model.confirm())
    }

    @Test fun aPickThatThrowsStillAppliesForNow() {
        val model = ApprovalDefaultModel(object : ModeStorage {
            override fun read(key: String): String? = null
            override fun write(key: String, value: String): Boolean = throw IllegalStateException("no disk")
        }) { "{}" }
        val before = model.revision
        model.save(PermissionMode.Bypass)
        assertEquals(PermissionMode.Bypass, model.current())
        assertTrue(model.revision > before)
    }

    @Test fun theComposerFollowsWhenTheServerAnswerChanges() = runBlocking {
        var answer = """{"catastropheGuard":1}"""
        val model = ApprovalDefaultModel(PrefsModeStorage(Prefs())) { answer }
        model.load()
        val before = model.revision
        answer = "{}"
        model.revalidate()
        assertTrue("a server that stopped checking moves every composer", model.revision > before)
        assertEquals(PermissionMode.Auto, model.current())
    }
}
