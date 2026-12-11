package ai.nuphos.android.mexerica.privateroom

import ai.nuphos.android.data.JsonValue
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PrivateRoomApiTest {
    private class FakeHttp(var response: String) {
        var method: String? = null
        var path: String? = null
        var query: List<Pair<String, String>> = emptyList()
        var body: JsonValue? = null
        val send: suspend (String, String, List<Pair<String, String>>, JsonValue?) -> String =
            { m, p, q, b -> method = m; path = p; query = q; body = b; response }
    }

    @Test fun capabilitiesReadsPrivateRoomsFlag() = runBlocking {
        val fake = FakeHttp("""{"privateRooms":true}""")
        assertTrue(PrivateRoomApi(fake.send).capabilities())
        assertEquals("GET", fake.method)
        assertEquals("mexerica-private/capabilities", fake.path)
        fake.response = "{}"
        assertFalse(PrivateRoomApi(fake.send).capabilities())
    }

    @Test fun createRoomSendsRoomIdAndHostVaultDeviceAndReadsRoomId() = runBlocking {
        val roomId = "550e8400-e29b-41d4-a716-446655440000"
        val fake = FakeHttp(
            """{"roomId":"$roomId","ownerId":"me","teamId":"team-1","botSessionId":"bot-1","hostDeviceId":"runtime-1","hostVaultDeviceId":"host-vault-1","keys":[],"createdAt":"2026-12-11T00:00:00Z"}""",
        )
        val created = PrivateRoomApi(fake.send).createRoom(
            roomId, "bot-1", "host-vault-1",
            listOf("me-device" to "wrapped-me", "host-vault-1" to "wrapped-host"),
        )
        assertEquals(roomId, created.roomId)
        assertEquals("runtime-1", created.hostDeviceId)
        assertEquals("host-vault-1", created.hostVaultDeviceId)
        assertEquals("POST", fake.method)
        assertEquals("mexerica-private/rooms", fake.path)
        val sent = fake.body!!
        assertEquals(roomId, sent["roomId"]?.stringValue)
        assertEquals("bot-1", sent["botSessionId"]?.stringValue)
        assertEquals("host-vault-1", sent["hostVaultDeviceId"]?.stringValue)
        assertEquals(listOf("me-device", "host-vault-1"), sent["keys"]?.arrayValue?.map { it["deviceId"]?.stringValue })
    }

    @Test fun sendPacketSendsSenderDeviceIdAndUserKind() = runBlocking {
        val fake = FakeHttp("""{"seq":1,"senderDeviceId":"me-device","packet":"AA==","kind":"user","createdAt":"2026-12-11T00:00:00Z"}""")
        PrivateRoomApi(fake.send).sendPacket("room-1", "me-device", "AA==")
        assertEquals("mexerica-private/rooms/room-1/packets", fake.path)
        assertEquals("me-device", fake.body!!["senderDeviceId"]?.stringValue)
        assertEquals("user", fake.body!!["kind"]?.stringValue)
        assertEquals("AA==", fake.body!!["packet"]?.stringValue)
    }

    @Test fun packetsAfterReadsV2Fields() = runBlocking {
        val fake = FakeHttp(
            """{"packets":[{"seq":2,"senderDeviceId":"host-vault-1","packet":"BB==","kind":"host","createdAt":"2026-12-11T00:01:00Z"},{"seq":1,"senderDeviceId":"me-device","packet":"AA==","kind":"user","createdAt":"2026-12-11T00:00:00Z"}]}""",
        )
        val packets = PrivateRoomApi(fake.send).packetsAfter("room-1", 0)
        assertEquals(listOf(1L, 2L), packets.map { it.seq })
        assertEquals("me-device", packets[0].senderDeviceId)
        assertEquals("user", packets[0].kind)
        assertEquals("host", packets[1].kind)
        assertEquals("2026-12-11T00:01:00Z", packets[1].createdAt)
        assertEquals(listOf("after" to "0"), fake.query)
    }

    @Test fun hostSelectionPrefersLinkedComputerOtherwiseFirstOtherEnrolled() {
        fun device(id: String, state: String = "enrolled", computer: String? = null) =
            VaultDeviceRow(id, id, "pub-$id", state, computer)
        val devices = listOf(
            device("me"),
            device("other"),
            device("linked", computer = "computer-9"),
            device("pending-linked", state = "pending", computer = "computer-9"),
        )
        assertEquals("linked", selectHostVaultDevice(devices, "me", "computer-9")?.id)
        assertEquals("linked", selectHostVaultDevice(devices, "me", "local_me_computer-9")?.id)
        assertEquals("other", selectHostVaultDevice(devices, "me", null)?.id)
        assertEquals("other", selectHostVaultDevice(devices, "me", "runtime-unknown")?.id)
    }
}
