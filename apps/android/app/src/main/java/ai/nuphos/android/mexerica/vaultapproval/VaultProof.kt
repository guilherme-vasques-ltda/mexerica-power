package ai.nuphos.android.mexerica.vaultapproval

import ai.nuphos.android.vault.VaultCrypto
import com.google.crypto.tink.subtle.X25519
import java.nio.ByteBuffer
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/**
 * The answer to a Vault device proof (MEP-539), byte for byte the server's `proofAnswer`
 * (`apps/backend/src/mexerica/vault-approval/proof.ts`): HMAC-SHA256 keyed by X25519 of this
 * device's private key and the challenge's ephemeral key, over length-prefixed fields.
 */
object VaultProof {
    private const val LABEL = "mexerica-vault-proof-v1"

    fun answer(privateKey: ByteArray, ephemeral: String, nonce: String, userId: String, challengeId: String, deviceId: String): String {
        val shared = X25519.computeSharedSecret(privateKey, VaultCrypto.fromB64(ephemeral))
        try {
            val mac = Mac.getInstance("HmacSHA256").apply { init(SecretKeySpec(shared, "HmacSHA256")) }
            listOf(LABEL.toByteArray(), userId.toByteArray(), challengeId.toByteArray(), deviceId.toByteArray(), VaultCrypto.fromB64(nonce))
                .forEach { mac.update(ByteBuffer.allocate(4).putInt(it.size).array()); mac.update(it) }
            return VaultCrypto.b64(mac.doFinal())
        } finally { shared.fill(0) }
    }
}
