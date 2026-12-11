package ai.nuphos.android.mexerica.privateroom

import java.nio.charset.StandardCharsets
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.PrivateKey
import java.security.PublicKey
import java.security.SecureRandom
import java.security.spec.NamedParameterSpec
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.KeyAgreement
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * The vault's HPKE base mode (RFC 9180: DHKEM X25519, HKDF-SHA256, AES-256-GCM),
 * byte for byte the Desktop/CLI format in apps/desktop/electron/vault/crypto.ts:
 * wrap(key, name, publicKey) binds the room name as AAD, packets are
 * nonce(12) + AES-256-GCM(ciphertext+tag) in base64 with
 * AAD = "nuphos-vault/v1 item:" + name. No new cipher, no adapted format.
 */
object VaultCrypto {
    private const val WRAP_INFO = "nuphos-vault/v1 item-key"
    private const val ITEM_AAD = "nuphos-vault/v1 item:"
    private val KEM_SUITE = "KEM\u0000\u0020".toByteArray(StandardCharsets.ISO_8859_1)
    private val HPKE_SUITE = "HPKE\u0000\u0020\u0000\u0001\u0000\u0002".toByteArray(StandardCharsets.ISO_8859_1)
    private val VERSION = "HPKE-v1".toByteArray(StandardCharsets.US_ASCII)
    private const val PKCS8_PREFIX_HEX = "302e020100300506032b656e04220420"
    private const val SPKI_PREFIX_HEX = "302a300506032b656e032100"

    private fun hmac(key: ByteArray, data: ByteArray): ByteArray {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(key, "HmacSHA256"))
        return mac.doFinal(data)
    }

    private fun labeledExtract(suite: ByteArray, salt: ByteArray, label: String, ikm: ByteArray): ByteArray {
        val effectiveSalt = if (salt.isNotEmpty()) salt else ByteArray(32)
        return hmac(effectiveSalt, VERSION + suite + label.toByteArray(StandardCharsets.US_ASCII) + ikm)
    }

    private fun labeledExpand(suite: ByteArray, prk: ByteArray, label: String, info: ByteArray, length: Int): ByteArray {
        val lengthPrefix = byteArrayOf((length shr 8).toByte(), (length and 0xff).toByte())
        val block = lengthPrefix + VERSION + suite + label.toByteArray(StandardCharsets.US_ASCII) + info + byteArrayOf(1)
        return hmac(prk, block).copyOf(length)
    }

    private fun keySchedule(dh: ByteArray, enc: ByteArray, recipient: ByteArray): Pair<ByteArray, ByteArray> {
        val empty = ByteArray(0)
        val eaePrk = labeledExtract(KEM_SUITE, empty, "eae_prk", dh)
        val shared = labeledExpand(KEM_SUITE, eaePrk, "shared_secret", enc + recipient, 32)
        val context = byteArrayOf(0) +
            labeledExtract(HPKE_SUITE, empty, "psk_id_hash", empty) +
            labeledExtract(HPKE_SUITE, empty, "info_hash", WRAP_INFO.toByteArray(StandardCharsets.US_ASCII))
        val secret = labeledExtract(HPKE_SUITE, shared, "secret", empty)
        return labeledExpand(HPKE_SUITE, secret, "key", context, 32) to
            labeledExpand(HPKE_SUITE, secret, "base_nonce", context, 12)
    }

    private fun gcmSeal(key: ByteArray, nonce: ByteArray, aad: ByteArray, plain: ByteArray): ByteArray {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, nonce))
        cipher.updateAAD(aad)
        return cipher.doFinal(plain)
    }

    private fun gcmOpen(key: ByteArray, nonce: ByteArray, aad: ByteArray, sealed: ByteArray): ByteArray {
        require(sealed.size >= 16) { "too short" }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, nonce))
        cipher.updateAAD(aad)
        return cipher.doFinal(sealed)
    }

    private fun privateKeyOf(raw: ByteArray): PrivateKey =
        KeyFactory.getInstance("X25519").generatePrivate(
            java.security.spec.PKCS8EncodedKeySpec(hex(PKCS8_PREFIX_HEX) + raw),
        )

    private fun publicKeyOf(raw: ByteArray): PublicKey =
        KeyFactory.getInstance("X25519").generatePublic(
            java.security.spec.X509EncodedKeySpec(hex(SPKI_PREFIX_HEX) + raw),
        )

    private fun rawPublic(key: PublicKey): ByteArray {
        val encoded = key.encoded
        val prefix = hex(SPKI_PREFIX_HEX)
        require(encoded.size >= prefix.size && encoded.copyOf(prefix.size).contentEquals(prefix)) { "unexpected SPKI" }
        return encoded.copyOfRange(prefix.size, encoded.size)
    }

    private fun rawPrivate(privateKey: PrivateKey): ByteArray {
        val encoded = privateKey.encoded
        val prefix = hex(PKCS8_PREFIX_HEX)
        require(encoded != null && encoded.size >= prefix.size && encoded.copyOf(prefix.size).contentEquals(prefix)) { "unexpected PKCS8" }
        return encoded.copyOfRange(prefix.size, encoded.size)
    }

    fun hex(value: String): ByteArray = ByteArray(value.length / 2) { value.substring(it * 2, it * 2 + 2).toInt(16).toByte() }

    /** A new device key: raw private and public halves (base64 of the raw public for the server). */
    fun generateDeviceKey(): Pair<ByteArray, ByteArray> {
        val generator = KeyPairGenerator.getInstance("X25519")
        generator.initialize(NamedParameterSpec.X25519, SecureRandom())
        val pair = generator.generateKeyPair()
        return rawPrivate(pair.private) to rawPublic(pair.public)
    }

    fun publicKeyFromPrivate(privateKey: ByteArray): ByteArray = publicKeyRawFromPrivate(privateKey)

    fun fingerprint(publicKey: ByteArray): String {
        val hex = java.security.MessageDigest.getInstance("SHA-256").digest(publicKey)
            .joinToString("") { "%02X".format(it) }
        return listOf(0, 4, 8, 12, 16).joinToString("-") { hex.substring(it, it + 4) }
    }

    fun validName(name: String): Boolean = Regex("^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$").matches(name)

    /** Wraps a room key for one device; the room name is bound as associated data. */
    fun wrap(roomKey: ByteArray, name: String, toPublicKeyRaw: ByteArray): String {
        val generator = KeyPairGenerator.getInstance("X25519")
        generator.initialize(NamedParameterSpec.X25519, SecureRandom())
        val ephemeral = generator.generateKeyPair()
        val enc = rawPublic(ephemeral.public)
        val agreement = KeyAgreement.getInstance("X25519")
        agreement.init(ephemeral.private)
        agreement.doPhase(publicKeyOf(toPublicKeyRaw), true)
        val dh = agreement.generateSecret()
        val (key, nonce) = keySchedule(dh, enc, toPublicKeyRaw)
        return Base64.getEncoder().encodeToString(enc + gcmSeal(key, nonce, name.toByteArray(StandardCharsets.UTF_8), roomKey))
    }

    fun unwrap(wrapped: String, name: String, privateKeyRaw: ByteArray): ByteArray {
        val bytes = Base64.getDecoder().decode(wrapped)
        require(bytes.size >= 32) { "too short" }
        val enc = bytes.copyOfRange(0, 32)
        val own = privateKeyOf(privateKeyRaw)
        val ownPublic = publicKeyRawFromPrivate(privateKeyRaw)
        val agreement = KeyAgreement.getInstance("X25519")
        agreement.init(own)
        agreement.doPhase(publicKeyOf(enc), true)
        val dh = agreement.generateSecret()
        val (key, nonce) = keySchedule(dh, enc, ownPublic)
        return gcmOpen(key, nonce, name.toByteArray(StandardCharsets.UTF_8), bytes.copyOfRange(32, bytes.size))
    }

    /** Public key (raw 32 bytes) for a raw private key, via X25519 with the base point. */
    fun publicKeyRawFromPrivate(privateKeyRaw: ByteArray): ByteArray {
        val agreement = KeyAgreement.getInstance("X25519")
        agreement.init(privateKeyOf(privateKeyRaw))
        agreement.doPhase(publicKeyOf(byteArrayOf(9) + ByteArray(31)), true)
        return agreement.generateSecret()
    }

    fun seal(roomKey: ByteArray, name: String, value: ByteArray): String {
        val nonce = ByteArray(12).also { SecureRandom().nextBytes(it) }
        val aad = (ITEM_AAD + name).toByteArray(StandardCharsets.UTF_8)
        return Base64.getEncoder().encodeToString(nonce + gcmSeal(roomKey, nonce, aad, value))
    }

    fun openPacket(roomKey: ByteArray, name: String, ciphertext: String): ByteArray {
        val bytes = Base64.getDecoder().decode(ciphertext)
        require(bytes.size >= 12 + 16) { "too short" }
        val aad = (ITEM_AAD + name).toByteArray(StandardCharsets.UTF_8)
        return gcmOpen(roomKey, bytes.copyOfRange(0, 12), aad, bytes.copyOfRange(12, bytes.size))
    }
}
