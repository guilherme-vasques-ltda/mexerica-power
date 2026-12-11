package ai.nuphos.android.mexerica.privateroom

import com.google.crypto.tink.HybridDecrypt
import com.google.crypto.tink.HybridEncrypt
import com.google.crypto.tink.InsecureSecretKeyAccess
import com.google.crypto.tink.KeysetHandle
import com.google.crypto.tink.RegistryConfiguration
import com.google.crypto.tink.config.TinkConfig
import com.google.crypto.tink.hybrid.HpkeParameters
import com.google.crypto.tink.hybrid.HpkePrivateKey
import com.google.crypto.tink.hybrid.HpkeProtoSerialization
import com.google.crypto.tink.hybrid.HpkePublicKey
import com.google.crypto.tink.util.Bytes
import com.google.crypto.tink.util.SecretBytes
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
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * Format v3 of the private-room vault on Android (owner decision, MEP-396):
 * the roomId moves out of the HPKE AAD into the HPKE info —
 * info = "nuphos-vault/v1 item-key:" + roomId, and the Tink HPKE sender
 * always seals with an empty AEAD AAD. DHKEM X25519 + HKDF-SHA256 +
 * AES-256-GCM from Google Tink (audited), NO_PREFIX output
 * (encapsulated key || ciphertext || tag, base64).
 * Packets keep the vault seal: nonce(12) prefix + AES-256-GCM with
 * AAD = "nuphos-vault/v1 item:" + roomId, raw UTF-8 plaintext.
 * The old vault format (name as AAD) stays on Desktop/CLI/iOS; this
 * Android room code speaks v3 only.
 */
object VaultCrypto {
    private const val WRAP_INFO_PREFIX = "nuphos-vault/v1 item-key:"
    private const val ITEM_AAD = "nuphos-vault/v1 item:"
    private const val PKCS8_PREFIX_HEX = "302e020100300506032b656e04220420"
    private const val SPKI_PREFIX_HEX = "302a300506032b656e032100"

    private val tinkReady: Boolean by lazy {
        HpkeProtoSerialization.register()
        TinkConfig.register()
        true
    }

    private fun hpkeParameters(): HpkeParameters = HpkeParameters.builder()
        .setKemId(HpkeParameters.KemId.DHKEM_X25519_HKDF_SHA256)
        .setKdfId(HpkeParameters.KdfId.HKDF_SHA256)
        .setAeadId(HpkeParameters.AeadId.AES_256_GCM)
        .setVariant(HpkeParameters.Variant.NO_PREFIX)
        .build()

    private fun wrapInfo(roomId: String): ByteArray =
        (WRAP_INFO_PREFIX + roomId).toByteArray(StandardCharsets.UTF_8)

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

    fun hex(value: String): ByteArray =
        ByteArray(value.length / 2) { value.substring(it * 2, it * 2 + 2).toInt(16).toByte() }

    /** A new device key: raw private and public halves (base64 of the raw public for the server). */
    fun generateDeviceKey(): Pair<ByteArray, ByteArray> {
        val generator = KeyPairGenerator.getInstance("X25519")
        generator.initialize(NamedParameterSpec.X25519, SecureRandom())
        val pair = generator.generateKeyPair()
        return rawPrivate(pair.private) to rawPublic(pair.public)
    }

    /** Public key (raw 32 bytes) for a raw private key, via X25519 with the base point. */
    fun publicKeyFromPrivate(privateKey: ByteArray): ByteArray {
        val agreement = KeyAgreement.getInstance("X25519")
        agreement.init(privateKeyOf(privateKey))
        agreement.doPhase(publicKeyOf(byteArrayOf(9) + ByteArray(31)), true)
        return agreement.generateSecret()
    }

    fun fingerprint(publicKey: ByteArray): String {
        val hex = java.security.MessageDigest.getInstance("SHA-256").digest(publicKey)
            .joinToString("") { "%02X".format(it) }
        return listOf(0, 4, 8, 12, 16).joinToString("-") { hex.substring(it, it + 4) }
    }

    fun validName(name: String): Boolean = Regex("^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$").matches(name)

    private fun tinkPublicKey(raw: ByteArray): HpkePublicKey =
        HpkePublicKey.create(hpkeParameters(), Bytes.copyFrom(raw), null)

    /** Wraps the room key for one device; the roomId is bound in the HPKE info (v3). */
    fun wrap(roomKey: ByteArray, roomId: String, toPublicKeyRaw: ByteArray): String {
        check(tinkReady)
        val handle = KeysetHandle.newBuilder()
            .addEntry(KeysetHandle.importKey(tinkPublicKey(toPublicKeyRaw)).makePrimary().withRandomId())
            .build()
        val encryptor = handle.getPrimitive(RegistryConfiguration.get(), HybridEncrypt::class.java)
        return Base64.getEncoder().encodeToString(encryptor.encrypt(roomKey, wrapInfo(roomId)))
    }

    fun unwrap(wrapped: String, roomId: String, privateKeyRaw: ByteArray): ByteArray {
        check(tinkReady)
        val publicKey = tinkPublicKey(publicKeyFromPrivate(privateKeyRaw))
        val privateKey = HpkePrivateKey.create(
            publicKey,
            SecretBytes.copyFrom(privateKeyRaw, InsecureSecretKeyAccess.get()),
        )
        val handle = KeysetHandle.newBuilder()
            .addEntry(KeysetHandle.importKey(privateKey).makePrimary().withRandomId())
            .build()
        val decryptor = handle.getPrimitive(RegistryConfiguration.get(), HybridDecrypt::class.java)
        return decryptor.decrypt(Base64.getDecoder().decode(wrapped), wrapInfo(roomId))
    }

    fun seal(roomKey: ByteArray, roomId: String, value: ByteArray): String {
        val nonce = ByteArray(12).also { SecureRandom().nextBytes(it) }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(roomKey, "AES"), GCMParameterSpec(128, nonce))
        cipher.updateAAD((ITEM_AAD + roomId).toByteArray(StandardCharsets.UTF_8))
        return Base64.getEncoder().encodeToString(nonce + cipher.doFinal(value))
    }

    fun openPacket(roomKey: ByteArray, roomId: String, ciphertext: String): ByteArray {
        val bytes = Base64.getDecoder().decode(ciphertext)
        require(bytes.size >= 12 + 16) { "too short" }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(roomKey, "AES"), GCMParameterSpec(128, bytes.copyOfRange(0, 12)))
        cipher.updateAAD((ITEM_AAD + roomId).toByteArray(StandardCharsets.UTF_8))
        return cipher.doFinal(bytes.copyOfRange(12, bytes.size))
    }
}
