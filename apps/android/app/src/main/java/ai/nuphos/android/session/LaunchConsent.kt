// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.session

import android.content.Context
import androidx.core.content.edit
import ai.nuphos.android.data.AccountApi
import java.security.MessageDigest

/**
 * The AI consent this device last saw the server accept, so a launch can open Home before the
 * server answers again. One record, for one login: a token fingerprint, never the token itself.
 * The server still checks consent on every request, and the launch reads it again at once.
 */
class LaunchConsent(private val store: Store) {
    interface Store {
        fun read(): String?
        fun write(value: String?)
    }

    /** Whether [token], signed in as [userId], last accepted the notice this build shows. */
    fun accepted(token: String, userId: String): Boolean =
        store.read() == record(token, userId, AccountApi.AI_CONSENT_VERSION)

    fun remember(token: String, userId: String, version: String) {
        if (version == AccountApi.AI_CONSENT_VERSION) store.write(record(token, userId, version)) else clear()
    }

    fun clear() = store.write(null)

    private fun record(token: String, userId: String, version: String) = listOf(fingerprint(token), userId, version).joinToString("\n")

    companion object {
        private const val KEY = "accepted"

        fun preferences(context: Context): LaunchConsent {
            return LaunchConsent(store(context, KEY))
        }

        internal fun store(context: Context, key: String): Store {
            val prefs = context.getSharedPreferences("nuphos.launch-consent", Context.MODE_PRIVATE)
            return object : Store {
                override fun read() = prefs.getString(key, null)
                override fun write(value: String?) = prefs.edit { if (value == null) remove(key) else putString(key, value) }
            }
        }

        internal fun fingerprint(token: String) = MessageDigest.getInstance("SHA-256")
            .digest(token.toByteArray()).joinToString("") { "%02x".format(it) }
    }
}

/**
 * The server said this login accepted the Terms in force, so a launch opens Home before it answers
 * again. It holds only for that login and user, and as long as the lists after the server's answer.
 */
class LaunchTerms(private val store: LaunchConsent.Store, private val clock: () -> Long = System::currentTimeMillis) {
    fun accepted(token: String, userId: String): Boolean {
        val kept = store.read()?.split("\n") ?: return false
        val at = kept.getOrNull(2)?.toLongOrNull() ?: return false
        // A date ahead of the clock counts as expired: it says nothing about when the server answered.
        return kept[0] == LaunchConsent.fingerprint(token) && kept[1] == userId && clock() - at in -60_000L until LaunchChats.LIFETIME_MS
    }

    fun remember(token: String, userId: String) = store.write(listOf(LaunchConsent.fingerprint(token), userId, clock()).joinToString("\n"))

    fun clear() = store.write(null)

    companion object {
        fun preferences(context: Context) = LaunchTerms(LaunchConsent.store(context, "terms"))
    }
}
