package ai.nuphos.android.mexerica.vaultrestart

import ai.nuphos.android.mexerica.vaulttrust.VaultTrust
import ai.nuphos.android.vault.VaultKeys

/** This phone's Vault key in [VaultKeys], where setting up the Vault keeps it, and its trust in [VaultTrust]. */
class PhoneRestartKeys(private val keys: VaultKeys, private val trust: VaultTrust) : RestartKeys {
    override fun forgetOld() {
        keys.forget()
        trust.forgetAll()
    }

    override fun keep(deviceId: String, publicKey: String, privateKey: ByteArray) {
        keys.store(deviceId, publicKey, keys.seal(privateKey))
    }
}
