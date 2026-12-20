package ai.nuphos.android.mexerica.vaultpassword

import ai.nuphos.android.data.NuphosApi
import ai.nuphos.android.data.VaultApi
import ai.nuphos.android.mexerica.vaultentries.EntryApi
import ai.nuphos.android.mexerica.vaultrestart.RestartKeys
import ai.nuphos.android.mexerica.vaulttrust.PrefsTrustStore
import ai.nuphos.android.mexerica.vaulttrust.VaultTrust
import ai.nuphos.android.vault.VaultKeys
import android.content.Context
import java.security.MessageDigest

/**
 * The Vault key this phone opened with the Vault password (MEP-1017), sealed the way this phone keeps its own
 * device key: an Android Keystore key of its own (this phone only, never backed up, usable only after the
 * biometric or device credential), one per person and server. [unlock] asks for the lock screen.
 */
class KeystoreVaultKey(private val keys: VaultKeys, private val unlock: suspend () -> Boolean) : KeptVaultKey {
    override fun publicKey(): String? = keys.device()?.publicKey

    override suspend fun privateKey(prompt: Boolean): ByteArray? {
        if (keys.device() == null) return null
        runCatching { keys.privateKey() }.getOrNull()?.let { return it }
        if (!prompt || !unlock()) return null
        return runCatching { keys.privateKey() }.getOrNull()
    }

    override fun save(publicKey: String, privateKey: ByteArray) {
        keys.forget()
        keys.store(LABEL, publicKey, keys.seal(privateKey))
    }

    override fun forget() = keys.forget()

    companion object {
        private const val LABEL = "vault-password"

        /** Its own Keystore alias and file, apart from the device key, and one per server. */
        fun keptId(userId: String, server: String): String {
            val digest = MessageDigest.getInstance("SHA-256").digest(server.trimEnd('/').lowercase().toByteArray())
            return "$userId-vault-password-" + digest.take(8).joinToString("") { "%02x".format(it) }
        }
    }
}

/** This phone's Vault device key in [VaultKeys]; [prompted] is the Vault page's own read, which asks for the lock screen. */
class PhoneVaultDevice(private val keys: VaultKeys, private val prompted: suspend () -> ByteArray?) : ThisDevice {
    override fun id(): String? = keys.device()?.deviceId

    override suspend fun privateKey(prompt: Boolean): ByteArray? =
        runCatching { keys.privateKey() }.getOrNull() ?: if (prompt) prompted() else null
}

/** Where this phone keeps the Vault key for this person on this server; [authenticate] asks for the lock screen. */
fun phoneKeptVaultKey(context: Context, userId: String, token: String, authenticate: suspend () -> Boolean): KeptVaultKey =
    KeystoreVaultKey(VaultKeys(context, KeystoreVaultKey.keptId(userId, NuphosApi.baseUrl(token))), authenticate)

/** The Vault password as the Vault page uses it: the real routes, this phone's keys and what was compared here. */
fun phoneVaultPassword(
    context: Context,
    userId: String,
    token: String,
    keys: VaultKeys,
    api: VaultApi,
    trust: VaultTrust,
    kept: KeptVaultKey,
    prompted: suspend () -> ByteArray?,
): VaultPassword {
    val compared = { PrefsTrustStore(context, userId).bound }
    return VaultPassword(
        routes = VaultPasswordApi(token),
        userId = userId,
        device = PhoneVaultDevice(keys, prompted),
        devices = { api.devices() },
        kept = kept,
        trusted = compared,
        reach = VaultPasswordSync(SyncRoutes.of(api, EntryApi(token)), compared, trust::trust),
    )
}

/**
 * Starting the Vault again makes a new Vault: once the new device key is promoted (a finished restart, or one
 * reconciled after an interruption), the Vault key kept here belongs to the old one and is erased with its trust.
 */
class RestartForgetsKeptVaultKey(private val inner: RestartKeys, private val kept: KeptVaultKey) : RestartKeys by inner {
    override fun forgetOld() {
        try { kept.forget() } finally { inner.forgetOld() }
    }
}
