package ai.nuphos.android.mexerica.vaultrestart

import ai.nuphos.android.mexerica.vaulttrust.VaultTrust
import ai.nuphos.android.vault.VaultKeys

/**
 * This phone's Vault key in [VaultKeys], where setting up the Vault keeps it, and its trust in [VaultTrust].
 * The key held while starting again is sealed the same way, under its own Keystore alias and file ([held]),
 * so holding it leaves the Vault key as it is. [unlock] asks for the biometric or device credential.
 */
class PhoneRestartKeys(
    private val keys: VaultKeys,
    private val trust: VaultTrust,
    private val pending: VaultKeys,
    private val unlock: suspend () -> Boolean,
) : RestartKeys {
    override fun forgetOld() {
        trust.forgetAll()
    }

    /** In place of the earlier Vault key; the held key stays until this returns, so a failure here can be tried again. */
    override fun keep(deviceId: String, publicKey: String, privateKey: ByteArray) {
        keys.forget()
        keys.store(deviceId, publicKey, keys.seal(privateKey))
    }

    override fun hold(publicKey: String, privateKey: ByteArray) {
        pending.store(HELD, publicKey, pending.seal(privateKey))
    }

    override fun held(): String? = pending.device()?.publicKey

    override suspend fun heldKey(): ByteArray? {
        runCatching { pending.privateKey() }.getOrNull()?.let { return it }
        if (!unlock()) return null
        return runCatching { pending.privateKey() }.getOrNull()
    }

    override fun dropHeld() = pending.forget()

    companion object {
        private const val HELD = "restart"

        /**
         * The id [VaultKeys] keeps the held key under: its own alias and file, apart from [userId]'s Vault key, and
         * one per server, so a restart on one server is never finished with a key held for another.
         */
        fun heldId(userId: String, server: String): String {
            val digest = java.security.MessageDigest.getInstance("SHA-256").digest(server.trimEnd('/').lowercase().toByteArray())
            return "$userId-restart-" + digest.take(8).joinToString("") { "%02x".format(it) }
        }
    }
}
