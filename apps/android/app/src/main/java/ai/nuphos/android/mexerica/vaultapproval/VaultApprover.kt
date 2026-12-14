package ai.nuphos.android.mexerica.vaultapproval

import ai.nuphos.android.R
import ai.nuphos.android.data.NuphosApi

/** What a removal tells the person (MEP-539); [OLD] is a server without `vaultApproval`, which keeps today's text. */
enum class VaultRemoval(val text: Int?) {
    OLD(null),
    THIS_DEVICE(R.string.vault_removed_this_device),
    SESSION_ENDED(R.string.vault_removed_session_ended),
    SESSION_KEPT(R.string.vault_removed_session_kept);

    companion object {
        fun of(sessionEnded: Boolean?, itself: Boolean) = when {
            sessionEnded == null -> OLD
            itself -> THIS_DEVICE
            sessionEnded -> SESSION_ENDED
            else -> SESSION_KEPT
        }
    }
}

/**
 * Approves and removes Vault devices (MEP-539). On a server that announces `vaultApproval: 2`, a
 * 403 `vault_approver_required` means this sign-in is not tied to an enrolled device: if this
 * phone is enrolled here, it proves it holds its key and tries once more. Elsewhere nothing
 * changes. A server error is thrown as it came, for the page to show.
 */
class VaultApprover(
    private val routes: VaultApprovalRoutes,
    private val userId: String,
    /** The server's `vaultApproval` from `/mexerica-vault/capabilities`, null when absent. */
    private val approvalVersion: suspend () -> Int?,
    /** This phone's device id when it is enrolled in the vault, else null. */
    private val enrolledDevice: () -> String?,
    /** This phone's private key (may ask for the lock screen); null when the person declined. */
    private val privateKey: suspend () -> ByteArray?,
) {
    suspend fun approve(deviceId: String) = withProof { routes.approve(deviceId) }

    suspend fun remove(deviceId: String): VaultRemoval {
        val itself = deviceId == enrolledDevice()
        return VaultRemoval.of(withProof { routes.remove(deviceId) }, itself)
    }

    private suspend fun <T> withProof(action: suspend () -> T): T = try { action() } catch (e: NuphosApi.Failure.Http) {
        if (e.code != 403 || e.errorCode != APPROVER_REQUIRED) throw e
        val mine = enrolledDevice() ?: throw e
        if (approvalVersion() != 2) throw e
        prove(mine) ?: throw e
        action()
    }

    /** Ties this sign-in to [deviceId]; null when the key could not be read. */
    private suspend fun prove(deviceId: String): String? {
        val challenge = routes.challenge(deviceId)
        val key = privateKey() ?: return null
        val answer = try {
            VaultProof.answer(key, challenge.ephemeral, challenge.nonce, userId, challenge.challengeId, deviceId)
        } finally { key.fill(0) }
        return routes.prove(challenge.challengeId, answer)
    }

    companion object {
        const val APPROVER_REQUIRED = "vault_approver_required"

        /** The errors these routes answer with, shown in the server's words (`ServerErrorText` translates them). */
        val SERVER_CODES = setOf(APPROVER_REQUIRED, "vault_proof_failed", "vault_proof_limit", "vault_last_enrolled", "vault_session_required")
    }
}
