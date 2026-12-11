package ai.nuphos.android.mexerica.privateroom

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.charset.StandardCharsets
import java.util.Base64

class VaultCryptoTest {
    // Made by the CLI for private key 0x11 x 32 and item key 0x22 x 32
    // (apps/desktop/electron/vault/crypto.test.ts). If this vector does not
    // open, the format must not be adapted — report instead.
    private val cliPrivate = ByteArray(32) { 0x11 }
    private val cliPublicB64 = "e06Qm75//kTEZaIgA31gjuNYl9Me+XLwf3SJLLD3PxM="
    private val cliWrapped =
        "DLhrFkE1hgChQy3jTc0W87HZBTGOjG0c/oUm4cAgBlvHWhJ3SaCq9zIcBSUFkR0fMWfD84axVHZj+0jveXqArLuWR5oTnwXsJd+rUT5M3Zo="
    private val cliSealed = "62kjfgR0VtLvMfSScbFoakfj5xH1qgtso2+Ads8wl1bbsnejc3W1"

    @Test fun opensWhatTheCliWrappedAndSealed() {
        assertEquals(cliPublicB64, Base64.getEncoder().encodeToString(VaultCrypto.publicKeyFromPrivate(cliPrivate)))
        assertEquals("D19B-F3F0-8278-2C87-B783", VaultCrypto.fingerprint(VaultCrypto.publicKeyFromPrivate(cliPrivate)))
        val itemKey = VaultCrypto.unwrap(cliWrapped, "github-token", cliPrivate)
        assertArrayEquals(ByteArray(32) { 0x22 }, itemKey)
        assertEquals("ghp_example", VaultCrypto.openPacket(itemKey, "github-token", cliSealed).toString(StandardCharsets.UTF_8))
    }

    // Canonical v2: the vault name is the roomId itself (client-generated uuid).
    private val roomId = "550e8400-e29b-41d4-a716-446655440000"

    @Test fun aRoomRoundTripsWithRoomIdAsName() {
        val (privateKey, publicKey) = VaultCrypto.generateDeviceKey()
        val roomKey = ByteArray(32) { 7 }
        val wrapped = VaultCrypto.wrap(roomKey, roomId, publicKey)
        assertEquals(32 + 32 + 16, Base64.getDecoder().decode(wrapped).size)
        assertArrayEquals(roomKey, VaultCrypto.unwrap(wrapped, roomId, privateKey))
        val packet = VaultCrypto.seal(roomKey, roomId, "olá".toByteArray(StandardCharsets.UTF_8))
        assertEquals("olá", VaultCrypto.openPacket(roomKey, roomId, packet).toString(StandardCharsets.UTF_8))
        // The same key and packet under any other roomId must not open.
        assertThrows(Exception::class.java) { VaultCrypto.unwrap(wrapped, "550e8400-e29b-41d4-a716-446655440001", privateKey) }
        assertThrows(Exception::class.java) { VaultCrypto.openPacket(roomKey, "550e8400-e29b-41d4-a716-446655440001", packet) }
    }

    @Test fun movedOrTamperedDoesNotOpen() {
        val (privateKey, publicKey) = VaultCrypto.generateDeviceKey()
        val (otherPrivate, _) = VaultCrypto.generateDeviceKey()
        val roomKey = ByteArray(32) { 7 }
        assertThrows(Exception::class.java) { VaultCrypto.unwrap(VaultCrypto.wrap(roomKey, "a", publicKey), "b", privateKey) }
        assertThrows(Exception::class.java) { VaultCrypto.unwrap(VaultCrypto.wrap(roomKey, "a", publicKey), "a", otherPrivate) }
        assertThrows(Exception::class.java) {
            VaultCrypto.openPacket(roomKey, "b", VaultCrypto.seal(roomKey, "a", "v".toByteArray(StandardCharsets.UTF_8)))
        }
        val tampered = VaultCrypto.seal(roomKey, "a", "v".toByteArray(StandardCharsets.UTF_8)).toByteArray()
        tampered[20] = 'A'.code.toByte()
        assertThrows(Exception::class.java) { VaultCrypto.openPacket(roomKey, "a", String(tampered)) }
    }

    @Test fun nameRules() {
        assertTrue(VaultCrypto.validName("private-room-1"))
        assertTrue(!VaultCrypto.validName("a/b"))
        assertTrue(!VaultCrypto.validName(""))
    }
}
