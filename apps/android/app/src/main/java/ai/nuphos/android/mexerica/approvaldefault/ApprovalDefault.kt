package ai.nuphos.android.mexerica.approvaldefault

import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.PermissionMode
import kotlinx.coroutines.CancellationException

/** Where the pick and the notice are kept: the app's preferences, a map in tests. Any call may throw. */
interface ModeStorage {
    fun read(key: String): String?

    /** True once the value is on disk. */
    fun write(key: String, value: String): Boolean
}

/**
 * MEP-1429: the mode new conversations start in when the person never picked one, as on Desktop
 * (MEP-1411). A saved pick wins. With none, Full Access only on a server that announces the
 * destructive command check (`catastropheGuard: 1`) and once the one-time notice is on disk; an
 * older server, no answer or storage that cannot be read asks first.
 */
object ApprovalDefault {
    /** The key the composer already saves its pick under (AgentStore). */
    const val MODE_KEY = "nuphos.agentPermissionMode"
    const val NOTICE_KEY = "mexerica.approvalDefaultNotice"
    const val CAPABILITIES_PATH = "agent/bots/capabilities"

    /** Only `catastropheGuard: 1` counts: a missing key, an old server or a strange answer does not. */
    fun offered(body: String?): Boolean =
        (body?.let(JsonValue::parse)?.get("catastropheGuard") as? JsonValue.Number)?.value == 1.0

    /** The saved pick, null when there is none; one that cannot be read asks first. */
    fun saved(storage: ModeStorage): PermissionMode? = try {
        storage.read(MODE_KEY)?.let(PermissionMode::from)
    } catch (_: Exception) {
        PermissionMode.Auto
    }

    fun noticeRecorded(storage: ModeStorage): Boolean = try {
        storage.read(NOTICE_KEY) != null
    } catch (_: Exception) {
        false
    }

    fun resolve(storage: ModeStorage, guarded: Boolean): PermissionMode =
        saved(storage) ?: if (guarded && noticeRecorded(storage)) PermissionMode.Bypass else PermissionMode.Auto

    /** Once, for someone who never picked, on a server that checks; true only when the mark is on disk. */
    fun takeNotice(storage: ModeStorage, guarded: Boolean): Boolean {
        if (!guarded) return false
        return try {
            storage.read(MODE_KEY) == null && storage.read(NOTICE_KEY) == null &&
                storage.write(NOTICE_KEY, "1") && storage.read(NOTICE_KEY) != null
        } catch (_: Exception) {
            false
        }
    }

    /**
     * Right before a first turn in Full Access nobody picked: a pick saved anywhere wins, including
     * one made while the server is asked; with nothing saved the server is asked again, and any
     * doubt asks first.
     */
    suspend fun confirm(storage: ModeStorage, revalidate: suspend () -> Boolean): PermissionMode {
        saved(storage)?.let { return it }
        if (!noticeRecorded(storage)) return PermissionMode.Auto
        val guarded = try {
            revalidate()
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            false
        }
        return saved(storage) ?: if (guarded) PermissionMode.Bypass else PermissionMode.Auto
    }
}
