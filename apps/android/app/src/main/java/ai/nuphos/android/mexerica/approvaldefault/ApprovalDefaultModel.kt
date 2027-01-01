package ai.nuphos.android.mexerica.approvaldefault

import ai.nuphos.android.model.PermissionMode
import android.content.SharedPreferences
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException

/**
 * The app's preferences; `commit` so a write reports whether it reached the disk. A `commit` that
 * fails or throws may still have changed the copy in memory, so it is put back: what is read is only
 * what was saved. The pick is kept per account, under [accountId].
 */
class PrefsModeStorage(private val prefs: SharedPreferences, private val accountId: String = "") : ModeStorage {
    private fun scoped(key: String) =
        if (key == ApprovalDefault.MODE_KEY && accountId.isNotEmpty()) "$key.$accountId" else key

    override fun read(key: String): String? {
        val own = scoped(key)
        prefs.getString(own, null)?.let { return it }
        // Earlier versions kept one pick for the whole device. The first account to open the app takes it over.
        val device = if (own == key) return null else prefs.getString(key, null) ?: return null
        prefs.edit().putString(own, device).remove(key).apply()
        return device
    }

    override fun write(name: String, value: String): Boolean {
        val key = scoped(name)
        val before = prefs.getString(key, null)
        val saved = try {
            prefs.edit().putString(key, value).commit()
        } catch (_: Exception) {
            false
        }
        if (saved) return true
        prefs.edit().apply { if (before == null) remove(key) else putString(key, before) }.apply()
        return false
    }
}

/** One per signed-in store: what the server announced, the notice once, and every pick made anywhere. */
class ApprovalDefaultModel(private val storage: ModeStorage, private val capabilities: suspend () -> String) {
    var guarded by mutableStateOf(false)
        private set
    var noticeDue by mutableStateOf(false)
        private set

    /** Bumps on every pick, from Settings or from a composer, and when the server's answer changes, so each follows. */
    var revision by mutableIntStateOf(0)
        private set

    /** A pick that could not be saved: it still applies until the app closes. */
    private var unsaved: PermissionMode? = null

    /** Asks the server; no answer counts as no check. */
    suspend fun revalidate(): Boolean {
        val answer = try {
            ApprovalDefault.offered(capabilities())
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            false
        }
        if (answer != guarded) revision += 1
        guarded = answer
        return answer
    }

    /** The first read for a store: the server, the notice once, and the mode new conversations start in. */
    suspend fun load(): PermissionMode {
        revalidate()
        if (ApprovalDefault.takeNotice(storage, guarded)) noticeDue = true
        return current()
    }

    fun current(): PermissionMode = unsaved ?: ApprovalDefault.resolve(storage, guarded)

    suspend fun confirm(): PermissionMode = unsaved ?: ApprovalDefault.confirm(storage, ::revalidate)

    /** Best effort: the pick applies for this session even when it cannot be saved. */
    fun save(mode: PermissionMode) {
        val saved = try {
            storage.write(ApprovalDefault.MODE_KEY, mode.raw)
        } catch (_: Exception) {
            false
        }
        unsaved = if (saved) null else mode
        revision += 1
    }

    fun dismissNotice() {
        noticeDue = false
    }
}

/** The signed-in store's model, for Settings, which opens outside the store's screens too. */
object ApprovalDefaultHub {
    var current by mutableStateOf<ApprovalDefaultModel?>(null)
}
