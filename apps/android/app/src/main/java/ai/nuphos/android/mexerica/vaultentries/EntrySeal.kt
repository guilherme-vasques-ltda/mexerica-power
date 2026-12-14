package ai.nuphos.android.mexerica.vaultentries

import com.google.crypto.tink.subtle.X25519
import java.security.SecureRandom
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * How a typed Vault entry is sealed (MEP-561), byte for byte Desktop's
 * `apps/desktop/electron/mexerica/vault-entries/seal.ts`; EntrySealTest checks its
 * `seal-vectors.json`. One random key per saved revision, wrapped per device with HPKE base mode
 * under its own info and bound to person and id; HKDF subkeys for the summary and the body, each
 * sealed with AES-256-GCM bound to purpose, person, id and revision. A document's file is sealed
 * under a key of its own, bound to person and object id.
 */
object EntrySeal {
    private val ENTRY_KEY_INFO = "mexerica-vault/v2 entry-key".toByteArray()
    private val KEM_SUITE = byteArrayOf('K'.code.toByte(), 'E'.code.toByte(), 'M'.code.toByte(), 0, 0x20)
    private val HPKE_SUITE = "HPKE".toByteArray() + byteArrayOf(0, 0x20, 0, 1, 0, 2)
    private val VERSION = "HPKE-v1".toByteArray()
    private val NUL = byteArrayOf(0)
    private val random = SecureRandom()

    data class Bound(val userId: String, val id: String)

    fun newKey() = ByteArray(32).also(random::nextBytes)

    private fun hmac(key: ByteArray, data: ByteArray) =
        Mac.getInstance("HmacSHA256").run { init(SecretKeySpec(key, "HmacSHA256")); doFinal(data) }

    private fun join(vararg parts: String) = parts.map { it.toByteArray() }.reduce { a, b -> a + NUL + b }

    /** HKDF-SHA256 with an empty salt, 32 bytes: one block. */
    private fun subkey(entryKey: ByteArray, purpose: String) =
        hmac(hmac(ByteArray(32), entryKey), "mexerica-vault/v2 $purpose".toByteArray() + byteArrayOf(1))

    private fun gcm(mode: Int, key: ByteArray, nonce: ByteArray, aad: ByteArray, input: ByteArray): ByteArray =
        Cipher.getInstance("AES/GCM/NoPadding").run {
            init(mode, SecretKeySpec(key, "AES"), GCMParameterSpec(128, nonce))
            updateAAD(aad)
            doFinal(input)
        }

    private fun partAad(purpose: String, bound: Bound, revision: Int) =
        join("mexerica-vault/v2", purpose, bound.userId, bound.id, revision.toString())

    /** [nonce] is for tests. */
    fun sealPart(entryKey: ByteArray, purpose: String, bound: Bound, revision: Int, plain: ByteArray,
                 nonce: ByteArray = ByteArray(12).also(random::nextBytes)): String =
        b64(nonce + gcm(Cipher.ENCRYPT_MODE, subkey(entryKey, purpose), nonce, partAad(purpose, bound, revision), plain))

    fun openPart(entryKey: ByteArray, purpose: String, bound: Bound, revision: Int, sealed: String): ByteArray {
        val bytes = Base64.getDecoder().decode(sealed)
        require(bytes.size >= 28)
        return gcm(Cipher.DECRYPT_MODE, subkey(entryKey, purpose), bytes.copyOfRange(0, 12),
            partAad(purpose, bound, revision), bytes.copyOfRange(12, bytes.size))
    }

    private fun fileAad(userId: String, obj: String) = join("mexerica-vault/v2", "file", userId, obj)

    fun sealFile(fileKey: ByteArray, userId: String, obj: String, plain: ByteArray,
                 nonce: ByteArray = ByteArray(12).also(random::nextBytes)): ByteArray =
        nonce + gcm(Cipher.ENCRYPT_MODE, fileKey, nonce, fileAad(userId, obj), plain)

    fun openFile(fileKey: ByteArray, userId: String, obj: String, sealed: ByteArray): ByteArray {
        require(sealed.size >= 28)
        return gcm(Cipher.DECRYPT_MODE, fileKey, sealed.copyOfRange(0, 12), fileAad(userId, obj), sealed.copyOfRange(12, sealed.size))
    }

    private fun labeledExtract(suite: ByteArray, salt: ByteArray, label: String, ikm: ByteArray) =
        hmac(if (salt.isEmpty()) ByteArray(32) else salt, VERSION + suite + label.toByteArray() + ikm)

    // Every output here is at most one SHA-256 block, so HKDF-Expand is one HMAC.
    private fun labeledExpand(suite: ByteArray, prk: ByteArray, label: String, info: ByteArray, length: Int) =
        hmac(prk, byteArrayOf((length shr 8).toByte(), length.toByte()) + VERSION + suite + label.toByteArray() + info + byteArrayOf(1))
            .copyOf(length)

    /** RFC 9180 base mode key schedule, with the info the caller names (the Vault's own uses a fixed one). */
    private fun keySchedule(dh: ByteArray, enc: ByteArray, recipient: ByteArray, info: ByteArray): Pair<ByteArray, ByteArray> {
        val empty = ByteArray(0)
        val eaePrk = labeledExtract(KEM_SUITE, empty, "eae_prk", dh)
        val shared = labeledExpand(KEM_SUITE, eaePrk, "shared_secret", enc + recipient, 32)
        val context = byteArrayOf(0) + labeledExtract(HPKE_SUITE, empty, "psk_id_hash", empty) +
            labeledExtract(HPKE_SUITE, empty, "info_hash", info)
        val secret = labeledExtract(HPKE_SUITE, shared, "secret", empty)
        return labeledExpand(HPKE_SUITE, secret, "key", context, 32) to labeledExpand(HPKE_SUITE, secret, "base_nonce", context, 12)
    }

    private fun wrapAad(bound: Bound) = join(bound.userId, bound.id)

    /** [ephemeralPrivate] is for tests. */
    fun wrapKey(entryKey: ByteArray, bound: Bound, to: ByteArray, ephemeralPrivate: ByteArray = X25519.generatePrivateKey()): String {
        val enc = X25519.publicFromPrivate(ephemeralPrivate)
        val (key, nonce) = keySchedule(X25519.computeSharedSecret(ephemeralPrivate, to), enc, to, ENTRY_KEY_INFO)
        return b64(enc + gcm(Cipher.ENCRYPT_MODE, key, nonce, wrapAad(bound), entryKey))
    }

    fun unwrapKey(wrapped: String, bound: Bound, privateKey: ByteArray): ByteArray {
        val bytes = Base64.getDecoder().decode(wrapped)
        require(bytes.size > 32)
        val enc = bytes.copyOfRange(0, 32)
        val (key, nonce) = keySchedule(X25519.computeSharedSecret(privateKey, enc), enc, X25519.publicFromPrivate(privateKey), ENTRY_KEY_INFO)
        return gcm(Cipher.DECRYPT_MODE, key, nonce, wrapAad(bound), bytes.copyOfRange(32, bytes.size))
    }

    fun b64(bytes: ByteArray): String = Base64.getEncoder().encodeToString(bytes)
}
