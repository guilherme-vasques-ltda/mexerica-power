package ai.nuphos.android.mexerica.vaultpassword

import ai.nuphos.android.vault.VaultCrypto
import com.google.crypto.tink.subtle.Hkdf
import com.google.crypto.tink.subtle.X25519
import kotlinx.serialization.Serializable
import org.bouncycastle.crypto.generators.Argon2BytesGenerator
import org.bouncycastle.crypto.params.Argon2Parameters
import java.nio.ByteBuffer
import java.security.MessageDigest
import java.security.SecureRandom
import java.text.Normalizer
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

@Serializable
data class Kdf(val name: String, val memoryKiB: Int, val iterations: Int, val parallelism: Int)

/** What a seal is bound to: the person, the kind of secret, the settings, the salt and the Vault key's public half. */
data class SealBinding(val userId: String, val kind: String, val kdf: Kdf, val salt: String, val publicKey: String)

/**
 * The Vault password's cryptography (MEP-1017), byte for byte the server's `client-contract.json`
 * (`apps/backend/src/mexerica/vault-password`) and Desktop's `electron/mexerica/vault-password/crypto.ts`;
 * VaultPasswordCryptoTest checks the same vectors. The password derives a key with Argon2id on this phone;
 * that key seals the Vault key's private half with AES-256-GCM. The server keeps the seal and opens nothing.
 */
object VaultPasswordCrypto {
    const val PASSWORD = "password"
    const val GENERATED = "generated"
    const val MIN_PASSWORD_LENGTH = 12
    const val GENERATED_LENGTH = 24

    val DEFAULT_KDF = Kdf("argon2id", memoryKiB = 65_536, iterations = 3, parallelism = 1)

    /** What this app derives with at most: a server asking for more, or less, is refused. */
    object Limits {
        const val MIN_MEMORY_KIB = 19_456
        const val MAX_MEMORY_KIB = 262_144
        const val MIN_ITERATIONS = 2
        const val MAX_ITERATIONS = 10
        const val MAX_PARALLELISM = 4
    }

    class OutOfRange : Exception("Vault password settings out of range")

    private const val SEAL_LABEL = "mexerica-vault-password-v1"
    private const val ENDORSE_LABEL = "mexerica-vault-endorse-v1"
    private const val BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
    private val random = SecureRandom()

    private fun field(value: String): ByteArray {
        val bytes = value.toByteArray(Charsets.UTF_8)
        return ByteBuffer.allocate(4).putInt(bytes.size).array() + bytes
    }

    fun normalizeSecret(kind: String, secret: String): String =
        if (kind == PASSWORD) Normalizer.normalize(secret, Normalizer.Form.NFC)
        else secret.uppercase().filter { it in BASE32 }

    /** A key the app makes for the person: 24 characters, about 120 bits, in groups of four. */
    fun newRecoveryKey(bytes: ByteArray = ByteArray(GENERATED_LENGTH).also(random::nextBytes)): String =
        bytes.map { BASE32[(it.toInt() and 0xff) % 32] }.chunked(4).joinToString("-") { it.joinToString("") }

    fun checkKdf(kdf: Kdf) {
        val ok = kdf.name == "argon2id" &&
            kdf.memoryKiB in Limits.MIN_MEMORY_KIB..Limits.MAX_MEMORY_KIB &&
            kdf.iterations in Limits.MIN_ITERATIONS..Limits.MAX_ITERATIONS &&
            kdf.parallelism in 1..Limits.MAX_PARALLELISM
        if (!ok) throw OutOfRange()
    }

    /** Argon2id (version 0x13), 32 bytes; the settings are checked against [Limits] before anything is derived. */
    fun deriveKey(kind: String, secret: String, salt: ByteArray, kdf: Kdf): ByteArray {
        checkKdf(kdf)
        val message = normalizeSecret(kind, secret).toByteArray(Charsets.UTF_8)
        val params = Argon2Parameters.Builder(Argon2Parameters.ARGON2_id)
            .withVersion(Argon2Parameters.ARGON2_VERSION_13)
            .withIterations(kdf.iterations)
            .withMemoryAsKB(kdf.memoryKiB)
            .withParallelism(kdf.parallelism)
            .withSalt(salt)
            .build()
        val out = ByteArray(32)
        try {
            Argon2BytesGenerator().apply { init(params) }.generateBytes(message, out)
        } finally { message.fill(0) }
        return out
    }

    fun sealAad(at: SealBinding): ByteArray {
        val settings = "argon2id:m=${at.kdf.memoryKiB},t=${at.kdf.iterations},p=${at.kdf.parallelism}"
        return field(SEAL_LABEL) + field(at.userId) + field(at.kind) + field(settings) + field(at.salt) + field(at.publicKey)
    }

    /** [nonce] is for tests. */
    fun sealVaultKey(derived: ByteArray, privateKey: ByteArray, at: SealBinding,
                     nonce: ByteArray = ByteArray(12).also(random::nextBytes)): String {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply {
            init(Cipher.ENCRYPT_MODE, SecretKeySpec(derived, "AES"), GCMParameterSpec(128, nonce))
            updateAAD(sealAad(at))
        }
        return VaultCrypto.b64(nonce + cipher.doFinal(privateKey))
    }

    /** The Vault key's private half, or null when this secret does not open the seal. */
    fun openVaultKey(derived: ByteArray, sealed: String, at: SealBinding): ByteArray? {
        val bytes = runCatching { VaultCrypto.fromB64(sealed) }.getOrNull() ?: return null
        if (bytes.size != 60) return null
        val privateKey = try {
            Cipher.getInstance("AES/GCM/NoPadding").run {
                init(Cipher.DECRYPT_MODE, SecretKeySpec(derived, "AES"), GCMParameterSpec(128, bytes, 0, 12))
                updateAAD(sealAad(at))
                doFinal(bytes, 12, 48)
            }
        } catch (_: Exception) { return null }
        // The seal is bound to its public half; the key inside must be that half's own.
        if (derives(privateKey, at.publicKey)) return privateKey
        privateKey.fill(0)
        return null
    }

    /** Whether [privateKey] is the private half of [publicKey] (base64). */
    fun derives(privateKey: ByteArray, publicKey: String): Boolean = runCatching {
        MessageDigest.isEqual(X25519.publicFromPrivate(privateKey), VaultCrypto.fromB64(publicKey))
    }.getOrDefault(false)

    fun publicKeyOf(privateKey: ByteArray): String = VaultCrypto.b64(X25519.publicFromPrivate(privateKey))

    /** A device endorsed with the Vault key: only a holder of that key makes or checks one. */
    fun endorsementMac(vaultPrivateKey: ByteArray, userId: String, deviceId: String, devicePublicKey: String): String {
        val key = Hkdf.computeHkdf("HMACSHA256", vaultPrivateKey, ByteArray(0), ENDORSE_LABEL.toByteArray(), 32)
        try {
            val mac = Mac.getInstance("HmacSHA256").apply { init(SecretKeySpec(key, "HmacSHA256")) }
            return VaultCrypto.b64(mac.doFinal(field(ENDORSE_LABEL) + field(userId) + field(deviceId) + field(devicePublicKey)))
        } finally { key.fill(0) }
    }

    fun endorsementMatches(vaultPrivateKey: ByteArray, mac: String, userId: String, deviceId: String, devicePublicKey: String): Boolean {
        val given = runCatching { VaultCrypto.fromB64(mac) }.getOrNull() ?: return false
        val expected = VaultCrypto.fromB64(endorsementMac(vaultPrivateKey, userId, deviceId, devicePublicKey))
        return MessageDigest.isEqual(given, expected)
    }

    fun newVaultKey(): VaultCrypto.DeviceKey = VaultCrypto.generateDeviceKey()
}
