package ai.nuphos.android.mexerica.vaultpassword

import ai.nuphos.android.data.Http
import ai.nuphos.android.vault.VaultCrypto
import com.google.crypto.tink.subtle.Hkdf
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** MEP-1017: the Vault password's cryptography, byte for byte the server's client-contract.json. */
class VaultPasswordCryptoTest {
    private val contract = Http.json.parseToJsonElement(File("../../backend/src/mexerica/vault-password/client-contract.json").readText()).jsonObject
    private val vectors = contract.getValue("vectors").jsonObject
    private fun JsonObject.text(name: String) = getValue(name).jsonPrimitive.content
    private val userId = vectors.text("userId")
    private val kdf = vectors.getValue("kdf").jsonObject.let {
        Kdf(it.text("name"), it.getValue("memoryKiB").jsonPrimitive.int, it.getValue("iterations").jsonPrimitive.int, it.getValue("parallelism").jsonPrimitive.int)
    }
    private val salt = vectors.text("salt")
    private val vaultPrivate = VaultCrypto.fromB64(vectors.text("vaultPrivateKey"))
    private val vaultPublic = vectors.text("vaultPublicKey")

    @Test fun `the defaults and limits are the server's`() {
        val kdfs = contract.getValue("kdf").jsonObject
        val default = kdfs.getValue("default").jsonObject
        assertEquals(Kdf(default.text("name"), default.getValue("memoryKiB").jsonPrimitive.int,
            default.getValue("iterations").jsonPrimitive.int, default.getValue("parallelism").jsonPrimitive.int), VaultPasswordCrypto.DEFAULT_KDF)
        val limits = kdfs.getValue("limits").jsonObject.mapValues { it.value.jsonPrimitive.int }
        assertEquals(limits["minMemoryKiB"], VaultPasswordCrypto.Limits.MIN_MEMORY_KIB)
        assertEquals(limits["maxMemoryKiB"], VaultPasswordCrypto.Limits.MAX_MEMORY_KIB)
        assertEquals(limits["minIterations"], VaultPasswordCrypto.Limits.MIN_ITERATIONS)
        assertEquals(limits["maxIterations"], VaultPasswordCrypto.Limits.MAX_ITERATIONS)
        assertEquals(limits["maxParallelism"], VaultPasswordCrypto.Limits.MAX_PARALLELISM)
        assertEquals(contract.getValue("password").jsonObject.getValue("minLength").jsonPrimitive.int, VaultPasswordCrypto.MIN_PASSWORD_LENGTH)
        assertEquals(contract.getValue("generated").jsonObject.getValue("characters").jsonPrimitive.int, VaultPasswordCrypto.GENERATED_LENGTH)
        assertEquals(1, Http.json.parseToJsonElement(contract.getValue("capability").toString()).jsonObject.getValue("vaultPassword").jsonPrimitive.int)
    }

    @Test fun `the Vault key pair is the contract's`() {
        assertEquals(vaultPublic, VaultPasswordCrypto.publicKeyOf(vaultPrivate))
        assertTrue(VaultPasswordCrypto.derives(vaultPrivate, vaultPublic))
    }

    @Test fun `a password and a generated key derive, seal and open as the contract says`() {
        for (kind in listOf("password", "generated")) {
            val one = vectors.getValue(kind).jsonObject
            val secret = one.text("secret")
            assertEquals(one.text("kind"), kind)
            assertEquals(one.text("normalized"), VaultPasswordCrypto.normalizeSecret(kind, secret))
            val derived = VaultPasswordCrypto.deriveKey(kind, secret, VaultCrypto.fromB64(salt), kdf)
            assertEquals(one.text("derivedKey"), VaultCrypto.b64(derived))
            val at = SealBinding(userId, kind, kdf, salt, vaultPublic)
            assertEquals(one.text("aad"), VaultCrypto.b64(VaultPasswordCrypto.sealAad(at)))
            val sealed = VaultPasswordCrypto.sealVaultKey(derived, vaultPrivate, at, VaultCrypto.fromB64(vectors.text("nonce")))
            assertEquals(one.text("sealed"), sealed)
            assertArrayEquals(vaultPrivate, VaultPasswordCrypto.openVaultKey(derived, one.text("sealed"), at))
        }
    }

    @Test fun `a password typed in another Unicode form derives the same key`() {
        val one = vectors.getValue("password").jsonObject
        val decomposed = java.text.Normalizer.normalize(one.text("secret"), java.text.Normalizer.Form.NFD)
        assertFalse(decomposed == one.text("secret"))
        assertEquals(one.text("derivedKey"), VaultCrypto.b64(VaultPasswordCrypto.deriveKey("password", decomposed, VaultCrypto.fromB64(salt), kdf)))
    }

    @Test fun `a wrong password, or a seal moved to other settings, another person or another key, opens nothing`() {
        val one = vectors.getValue("password").jsonObject
        val sealed = one.text("sealed")
        val derived = VaultCrypto.fromB64(one.text("derivedKey"))
        val at = SealBinding(userId, "password", kdf, salt, vaultPublic)
        val wrong = VaultPasswordCrypto.deriveKey("password", "not the vault password", VaultCrypto.fromB64(salt), FLOOR)
        assertNull(VaultPasswordCrypto.openVaultKey(wrong, sealed, at))
        assertNull(VaultPasswordCrypto.openVaultKey(derived, sealed, at.copy(kdf = kdf.copy(iterations = 4))))
        assertNull(VaultPasswordCrypto.openVaultKey(derived, sealed, at.copy(userId = "64b5f1c2e4b0a1d2c3e4f5a7")))
        assertNull(VaultPasswordCrypto.openVaultKey(derived, sealed, at.copy(kind = "generated")))
        val other = VaultCrypto.b64(VaultCrypto.generateDeviceKey().publicKey)
        assertNull(VaultPasswordCrypto.openVaultKey(derived, sealed, at.copy(publicKey = other)))
        assertNull(VaultPasswordCrypto.openVaultKey(derived, sealed.dropLast(4) + "AAA=", at))
        assertNull(VaultPasswordCrypto.openVaultKey(derived, "not base64!", at))
    }

    @Test fun `a seal whose key is not its public half's own opens nothing`() {
        val stranger = VaultCrypto.generateDeviceKey().privateKey
        val at = SealBinding(userId, "password", FLOOR, salt, vaultPublic)
        val derived = VaultPasswordCrypto.deriveKey("password", "café na varanda às sete", VaultCrypto.fromB64(salt), FLOOR)
        assertNull(VaultPasswordCrypto.openVaultKey(derived, VaultPasswordCrypto.sealVaultKey(derived, stranger, at), at))
    }

    @Test fun `settings past the limits are never derived with`() {
        val salt = VaultCrypto.fromB64(salt)
        for (bad in listOf(
            FLOOR.copy(name = "argon2i"), FLOOR.copy(memoryKiB = 19_455), FLOOR.copy(memoryKiB = 262_145),
            FLOOR.copy(iterations = 1), FLOOR.copy(iterations = 11), FLOOR.copy(parallelism = 0), FLOOR.copy(parallelism = 5),
        )) assertThrows(VaultPasswordCrypto.OutOfRange::class.java) { VaultPasswordCrypto.deriveKey("password", "café na varanda às sete", salt, bad) }
    }

    @Test fun `an endorsement is the contract's, and another device's key never matches it`() {
        val one = vectors.getValue("endorsement").jsonObject
        val key = Hkdf.computeHkdf("HMACSHA256", vaultPrivate, ByteArray(0), "mexerica-vault-endorse-v1".toByteArray(), 32)
        assertEquals(one.text("endorseKey"), VaultCrypto.b64(key))
        val deviceId = one.text("deviceId")
        val devicePublic = one.text("devicePublicKey")
        assertEquals(one.text("mac"), VaultPasswordCrypto.endorsementMac(vaultPrivate, userId, deviceId, devicePublic))
        assertTrue(VaultPasswordCrypto.endorsementMatches(vaultPrivate, one.text("mac"), userId, deviceId, devicePublic))
        val other = VaultCrypto.b64(VaultCrypto.generateDeviceKey().publicKey)
        assertFalse(VaultPasswordCrypto.endorsementMatches(vaultPrivate, one.text("mac"), userId, deviceId, other))
        assertFalse(VaultPasswordCrypto.endorsementMatches(VaultCrypto.generateDeviceKey().privateKey, one.text("mac"), userId, deviceId, devicePublic))
        assertFalse(VaultPasswordCrypto.endorsementMatches(vaultPrivate, "AAAA", userId, deviceId, devicePublic))
    }

    @Test fun `a generated key is 24 characters of the alphabet in groups of four`() {
        val generated = contract.getValue("generated").jsonObject
        val alphabet = generated.text("alphabet")
        repeat(20) {
            val key = VaultPasswordCrypto.newRecoveryKey()
            val groups = key.split(generated.text("separator"))
            assertEquals(6, groups.size)
            assertTrue(groups.all { it.length == generated.getValue("groupsOf").jsonPrimitive.int && it.all { c -> c in alphabet } })
            assertEquals(key.replace("-", ""), VaultPasswordCrypto.normalizeSecret("generated", key.lowercase()))
        }
        assertEquals("AAAA-BBBB-CCCC-DDDD-EEEE-FFFF".replace("-", ""), VaultPasswordCrypto.normalizeSecret("generated", " aaaa bbbb-cccc_dddd 1eeee8ffff0 "))
    }

    @Test fun `the meter reads as Desktop's`() {
        assertEquals(0, PasswordStrength.of("Ab1!Ab1!Ab1"))
        assertFalse(PasswordStrength.strongEnough("Ab1!Ab1!Ab1"))
        assertTrue(PasswordStrength.strongEnough("café na varanda às sete"))
        assertEquals(4, PasswordStrength.of("Café na varanda às 7 horas!"))
        assertFalse(PasswordStrength.strongEnough("aaaaaaaaaaaaaaaaaaaa"))
        assertFalse(PasswordStrength.strongEnough("minhasenha1234567"))
    }

    companion object {
        /** Argon2id at its floor, so the tests stay quick. */
        val FLOOR = Kdf("argon2id", 19_456, 2, 1)
    }
}
