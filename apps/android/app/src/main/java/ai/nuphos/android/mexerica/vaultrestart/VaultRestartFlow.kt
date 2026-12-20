package ai.nuphos.android.mexerica.vaultrestart

import ai.nuphos.android.data.NuphosApi
import ai.nuphos.android.vault.VaultCrypto

/** Where this phone keeps its Vault key, as starting the Vault again sees it. */
interface RestartKeys {
    /** Drops the devices this phone trusted; [keep] already replaced the earlier key. */
    fun forgetOld()

    /** Keeps [privateKey] for [deviceId] where this phone keeps its Vault key, in place of the earlier one. */
    fun keep(deviceId: String, publicKey: String, privateKey: ByteArray)

    /** Holds the new key apart from the Vault key until the server confirms it; the Vault key stays as it is. */
    fun hold(publicKey: String, privateKey: ByteArray)

    /** The public half of the held key, or null when none is held. */
    fun held(): String?

    /** The held private key, after unlocking; null when the person did not unlock or it cannot be read. */
    suspend fun heldKey(): ByteArray?

    fun dropHeld()
}

/**
 * Starting the Vault again from this phone (MEP-731), as Desktop and the CLI do: the person accepts what it
 * means, proves who they are with a fresh challenge, and this phone makes a new X25519 key, sends only its
 * public half, and keeps the private half where the Vault key lives. The new key is held apart before it is
 * sent; the earlier key and trust are replaced only after the server answered 201. A refusal drops the held
 * key; an answer that never came keeps it, and [reconcile] finds it later in the server's devices.
 */
class VaultRestartFlow(
    private val routes: VaultRestartRoutes,
    private val keys: RestartKeys,
    private val deviceName: String,
    private val generate: () -> VaultCrypto.DeviceKey = VaultCrypto::generateDeviceKey,
) {
    sealed interface Stage {
        data object Warning : Stage
        data object Method : Stage
        data class Proving(val challengeId: String, val steps: List<String>, val browserUrl: String?, val emailSent: Boolean = false) : Stage {
            val step get() = steps.first()
        }
        data class Ready(val receipt: String) : Stage
        /** The server started the Vault again, but this phone has yet to keep its new key. */
        class Keeping internal constructor(val restarted: Restarted, internal val publicKey: String, internal val privateKey: ByteArray) : Stage
        data class Done(val generation: Int, val sessionsEnded: Int) : Stage
    }

    var stage: Stage = Stage.Warning
        private set

    /** Off only when the person unticks it: the other sessions end by default. */
    var endOtherSessions = true

    fun accept() {
        if (stage == Stage.Warning) stage = Stage.Method
    }

    /** Back to choosing how to prove it, after a refused method or an expired challenge. */
    fun chooseAgain() {
        if (stage is Stage.Proving || stage is Stage.Ready) stage = Stage.Method
    }

    suspend fun choose(method: String) {
        check(stage == Stage.Method)
        require(method in METHODS)
        val challenge = routes.challenge(method)
        stage = Stage.Proving(challenge.challengeId, challenge.steps, challenge.browserUrl).settled()
    }

    suspend fun answer(password: String? = null, mfaCode: String? = null, emailCode: String? = null) {
        val proving = stage as? Stage.Proving ?: return
        val answer = over(proving) { routes.answer(proving.challengeId, password, mfaCode, emailCode) }
        stage = answer.receipt?.takeIf { answer.steps.isEmpty() }?.let { Stage.Ready(it) }
            ?: proving.copy(steps = answer.steps, emailSent = proving.emailSent && EMAIL_CODE in answer.steps).settled()
    }

    /** Back from the browser: an answer without fields says which steps are left. */
    suspend fun returnedFromBrowser() = answer()

    suspend fun sendEmailCode() {
        val proving = stage as? Stage.Proving ?: return
        over(proving) { routes.sendEmailCode(proving.challengeId) }
        stage = proving.copy(emailSent = true)
    }

    /** Makes the new key, holds it apart and sends its public half; it becomes the Vault key only once the server said 201. */
    suspend fun finish() {
        val ready = stage as? Stage.Ready ?: return
        val key = generate()
        val publicKey = VaultCrypto.b64(key.publicKey)
        val restarted = try {
            keys.hold(publicKey, key.privateKey)
            routes.restart(ready.receipt, deviceName, publicKey, endOtherSessions)
        } catch (e: Exception) {
            key.privateKey.fill(0)
            if (refused(e)) keys.dropHeld()
            if (e is NuphosApi.Failure.Http && e.errorCode in START_OVER) stage = Stage.Method
            throw e
        }
        stage = Stage.Keeping(restarted, publicKey, key.privateKey)
        keep()
    }

    /** Keeps the new key; called again if keeping it failed the first time. */
    fun keep() {
        val keeping = stage as? Stage.Keeping ?: return
        promote(keeping.restarted.device.id, keeping.publicKey, keeping.privateKey)
        stage = Stage.Done(keeping.restarted.generation, keeping.restarted.sessionsEnded)
    }

    /** A held key whose answer never came, found in the server's devices by its exact public key. */
    suspend fun reconcile(): Boolean = reconcile(routes, keys)

    private fun promote(deviceId: String, publicKey: String, privateKey: ByteArray) = promote(keys, deviceId, publicKey, privateKey)

    private fun Stage.Proving.settled(): Stage = if (steps.isEmpty()) Stage.Method else this

    private suspend fun <T> over(proving: Stage.Proving, call: suspend () -> T): T = try { call() } catch (e: NuphosApi.Failure.Http) {
        if (e.errorCode in START_OVER && stage === proving) stage = Stage.Method
        throw e
    }

    companion object {
        val METHODS = listOf("password", "google", "apple", "oidc")
        const val PASSWORD = "password"
        const val SOCIAL = "social"
        const val EMAIL_CODE = "email_code"
        const val MFA = "mfa"
        /** The challenge or its receipt is spent or expired: the person starts the proof again. */
        val START_OVER = setOf("vault_restart_challenge_invalid", "vault_restart_proof_invalid")

        /**
         * The server answered and refused: the key it was sent is not in the Vault. A gateway's 502 or 504 names
         * no code of the server's own, so the restart may have happened behind it: the held key stays.
         */
        fun refused(e: Throwable) = (e is NuphosApi.Failure.Http && e.errorCode != null) || e is NuphosApi.Failure.Unauthorized

        private fun promote(keys: RestartKeys, deviceId: String, publicKey: String, privateKey: ByteArray) {
            keys.keep(deviceId, publicKey, privateKey)
            privateKey.fill(0)
            keys.dropHeld()
            keys.forgetOld()
        }

        /**
         * With a held key and a server that announces starting again, the device enrolled with exactly that public key
         * becomes this phone's; never by name or order. Without one, the held key stays until a new start replaces it.
         */
        suspend fun reconcile(routes: VaultRestartRoutes, keys: RestartKeys): Boolean {
            val publicKey = keys.held() ?: return false
            if (!routes.announced()) return false
            val device = routes.devices().firstOrNull { it.enrolled && it.publicKey == publicKey } ?: return false
            val privateKey = keys.heldKey() ?: return false
            try { promote(keys, device.id, publicKey, privateKey) } finally { privateKey.fill(0) }
            return true
        }
    }
}
