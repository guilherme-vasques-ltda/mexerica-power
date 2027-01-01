package ai.nuphos.android.mexerica.privateroom

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.charset.StandardCharsets
import java.util.Base64

class VaultCryptoTest {
    // Device private key 0x11 x 32; its public key is the one the CLI/Desktop
    // vault test uses for the same private key.
    private val cliPrivate = ByteArray(32) { 0x11 }
    private val cliPublicB64 = "e06Qm75//kTEZaIgA31gjuNYl9Me+XLwf3SJLLD3PxM="

    // Common v3 vector: roomId goes in the HPKE info
    // ("nuphos-vault/v1 item-key:" + roomId, empty AAD in Tink), room key
    // 0x22*32; the packet seal is AES-GCM with AAD "nuphos-vault/v1 item:" + roomId.
    // The old vault vector (room/item name as HPKE AAD) is not exercisable
    // through Tink's public HPKE API, so it was removed: Android private
    // rooms are v3-only, while Desktop/CLI/iOS keep the old vault format.
    @Test fun opensTheCommonV3Vector() {
        val commonRoomId = "00000000-0000-4000-8000-000000000001"
        val wrapped =
            "bR43paL+8kld0RMozB3o5AGrAlHn/BuC4NxOaZtCkQwJfFy8T3vP3bdnHqMaKqPo4V7ctGHs3aIYl5aW9c1mL9kVC2VIAP4mIJc2oad+QnE="
        val sealed =
            "5FVdXyAk/Vx/AfztTZyhZT64vg++V7a38cbNqFXi6eUmDq1UWVf6SqR0JIQjRY+Pba9WZEIRaNCpeFHSVByy"
        assertEquals(cliPublicB64, Base64.getEncoder().encodeToString(VaultCrypto.publicKeyFromPrivate(cliPrivate)))
        assertEquals("D19B-F3F0-8278-2C87-B783", VaultCrypto.fingerprint(VaultCrypto.publicKeyFromPrivate(cliPrivate)))
        val roomKey = VaultCrypto.unwrap(wrapped, commonRoomId, cliPrivate)
        assertArrayEquals(ByteArray(32) { 0x22 }, roomKey)
        assertEquals(
            "conversa privada — vetor comum v3",
            VaultCrypto.openPacket(roomKey, commonRoomId, sealed).toString(StandardCharsets.UTF_8),
        )
        // Another roomId means another HPKE info: the wrapped key must not open.
        assertThrows(Exception::class.java) {
            VaultCrypto.unwrap(wrapped, "00000000-0000-4000-8000-000000000002", cliPrivate)
        }
        assertThrows(Exception::class.java) {
            VaultCrypto.openPacket(roomKey, "00000000-0000-4000-8000-000000000002", sealed)
        }
    }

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
        tampered[20] = (if (tampered[20] == 'A'.code.toByte()) 'B' else 'A').code.toByte()
        assertThrows(Exception::class.java) { VaultCrypto.openPacket(roomKey, "a", String(tampered)) }
    }

    @Test fun nameRules() {
        assertTrue(VaultCrypto.validName("private-room-1"))
        assertTrue(!VaultCrypto.validName("a/b"))
        assertTrue(!VaultCrypto.validName(""))
    }
}
