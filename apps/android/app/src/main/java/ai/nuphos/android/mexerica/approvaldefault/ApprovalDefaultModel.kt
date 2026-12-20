package ai.nuphos.android.mexerica.approvaldefault

import ai.nuphos.android.model.PermissionMode
import android.content.SharedPreferences
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException

/** The app's preferences; `commit` so a write reports whether it reached the disk. */
class PrefsModeStorage(private val prefs: SharedPreferences) : ModeStorage {
    override fun read(key: String): String? = prefs.getString(key, null)
    override fun write(key: String, value: String): Boolean = prefs.edit().putString(key, value).commit()
}

/** One per signed-in store: what the server announced, the notice once, and every pick made anywhere. */
class ApprovalDefaultModel(private val storage: ModeStorage, private val capabilities: suspend () -> String) {
    var guarded by mutableStateOf(false)
        private set
    var noticeDue by mutableStateOf(false)
        private set

    /** Bumps on every pick, from Settings or from a composer, so each follows. */
    var revision by mutableIntStateOf(0)
        private set

    /** Asks the server; no answer counts as no check. */
    suspend fun revalidate(): Boolean {
        val answer = try {
            ApprovalDefault.offered(capabilities())
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            false
        }
        guarded = answer
        return answer
    }

    /** The first read for a store: the server, the notice once, and the mode new conversations start in. */
    suspend fun load(): PermissionMode {
        revalidate()
        if (ApprovalDefault.takeNotice(storage, guarded)) noticeDue = true
        return current()
    }

    fun current(): PermissionMode = ApprovalDefault.resolve(storage, guarded)

    suspend fun confirm(): PermissionMode = ApprovalDefault.confirm(storage, ::revalidate)

    /** Best effort: the pick applies for this session even when it cannot be saved. */
    fun save(mode: PermissionMode) {
        try {
            storage.write(ApprovalDefault.MODE_KEY, mode.raw)
        } catch (_: Exception) {
        }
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
