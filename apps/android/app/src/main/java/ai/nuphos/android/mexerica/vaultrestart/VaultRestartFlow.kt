package ai.nuphos.android.mexerica.vaultrestart

import ai.nuphos.android.data.NuphosApi
import ai.nuphos.android.vault.VaultCrypto

/** Where this phone keeps its Vault key, as starting the Vault again sees it. */
interface RestartKeys {
    /** Drops this phone's earlier Vault key and the devices it trusted. */
    fun forgetOld()

    /** Keeps [privateKey] for [deviceId] where this phone keeps its Vault key. */
    fun keep(deviceId: String, publicKey: String, privateKey: ByteArray)
}

/**
 * Starting the Vault again from this phone (MEP-731), as Desktop and the CLI do: the person accepts what it
 * means, proves who they are with a fresh challenge, and this phone makes a new X25519 key, sends only its
 * public half, and keeps the private half where the Vault key lives. The earlier key and trust are dropped
 * only after the server answered 201; a failure before that leaves this phone as it was.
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

    /** Makes the new key and sends its public half; this phone keeps it only once the server said 201. */
    suspend fun finish() {
        val ready = stage as? Stage.Ready ?: return
        val key = generate()
        val publicKey = VaultCrypto.b64(key.publicKey)
        val restarted = try {
            routes.restart(ready.receipt, deviceName, publicKey, endOtherSessions)
        } catch (e: Exception) {
            key.privateKey.fill(0)
            if (e is NuphosApi.Failure.Http && e.errorCode in START_OVER) stage = Stage.Method
            throw e
        }
        keys.forgetOld()
        stage = Stage.Keeping(restarted, publicKey, key.privateKey)
        keep()
    }

    /** Keeps the new key; called again if keeping it failed the first time. */
    fun keep() {
        val keeping = stage as? Stage.Keeping ?: return
        keys.keep(keeping.restarted.device.id, keeping.publicKey, keeping.privateKey)
        keeping.privateKey.fill(0)
        stage = Stage.Done(keeping.restarted.generation, keeping.restarted.sessionsEnded)
    }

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
    }
}
