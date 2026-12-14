package ai.nuphos.android.mexerica.vaulttrust

import ai.nuphos.android.data.VaultDevice
import ai.nuphos.android.data.VaultItem
import ai.nuphos.android.data.VaultKey
import ai.nuphos.android.ui.vault.vaultTargets
import ai.nuphos.android.vault.VaultCrypto
import ai.nuphos.android.vault.VaultDeviceId
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

private class MemoryStore : TrustStore {
    override var trusted: Set<String> = emptySet()
    override var waiting: Set<String> = emptySet()
    override var bound: Set<String> = emptySet()
}

class VaultTrustTest {
    private val phone = VaultCrypto.generateDeviceKey()
    private val laptop = VaultCrypto.generateDeviceKey()
    private val stranger = VaultCrypto.generateDeviceKey()
    private fun listed(id: String, key: VaultCrypto.DeviceKey, computer: Boolean = false) =
        VaultDevice(id, id, VaultCrypto.b64(key.publicKey), "enrolled", computer)
    private val me = VaultDeviceId("phone", VaultCrypto.b64(phone.publicKey))
    private val store = MemoryStore()
    private val trust = VaultTrust(store)

    @Test fun `a new item goes to this phone and the devices confirmed here, never to one only the server lists`() {
        val devices = listOf(listed("phone", phone), listed("laptop", laptop), listed("extra", stranger))
        trust.trust(VaultTrust.printOf(VaultCrypto.b64(laptop.publicKey)), "laptop")
        val to = trust.confirmedFor(vaultTargets(devices, isNew = true, existing = emptyList()), me, "item:token")
        assertEquals(listOf("phone", "laptop"), to.map { it.id })
        assertEquals(listOf("item:token"), trust.takeWaiting("extra"))
        assertEquals(emptyList<String>(), trust.takeWaiting("extra"))
    }

    @Test fun `a confirmed device whose key the list swapped is left out`() {
        trust.trust(VaultTrust.printOf(VaultCrypto.b64(laptop.publicKey)), "laptop")
        val swapped = listed("laptop", stranger)
        assertEquals(listOf("phone"), trust.confirmedFor(listOf(listed("phone", phone), swapped), me, "entry:e1").map { it.id })
        assertEquals(listOf("entry:e1"), trust.takeWaiting("laptop"))
    }

    @Test fun `a list giving this phone a key it does not hold is refused`() {
        assertThrows(VaultTrust.WrongOwnKey::class.java) { trust.confirmedFor(listOf(listed("phone", stranger)), me, "item:x") }
    }

    @Test fun `confirming hands over what was missed, and a code that changed is refused`() = runBlocking {
        val name = "token"
        val itemKey = VaultCrypto.newItemKey()
        val ciphertext = VaultCrypto.seal(itemKey, name, "secret".encodeToByteArray())
        var item = VaultItem(ciphertext, listOf(VaultKey("phone", VaultCrypto.wrap(itemKey, name, phone.publicKey))), "t1")
        val laptopListed = listed("laptop", laptop)
        val routes = VaultRoutes(
            devices = { listOf(listed("phone", phone), laptopListed) },
            item = { item },
            put = { _, c, k, seen -> assertEquals("t1", seen); item = VaultItem(c, k, "t2") },
        )
        trust.confirmedFor(listOf(laptopListed), me, "item:$name")
        assertThrows(VaultTrust.KeyChanged::class.java) {
            runBlocking { trust.confirm(laptopListed, "0000-0000-0000-0000-0000", me, routes, null) { phone.privateKey.copyOf() } }
        }
        trust.confirmedFor(listOf(laptopListed), me, "item:$name")
        val shown = VaultTrust.printOf(laptopListed.publicKey)
        assertEquals(1, trust.confirm(laptopListed, shown, me, routes, null) { phone.privateKey.copyOf() })
        val wrapped = item.keys.first { it.deviceId == "laptop" }.wrapped
        assertArrayEquals(itemKey, VaultCrypto.unwrap(wrapped, name, laptop.privateKey))
        assertTrue(trust.isConfirmed(laptopListed, me))
    }

    @Test fun `removing a device here drops its trust, an offline one keeps it`() {
        val laptopListed = listed("laptop", laptop)
        val offline = listed("tablet", stranger)
        trust.trust(VaultTrust.printOf(laptopListed.publicKey), "laptop")
        trust.trust(VaultTrust.printOf(offline.publicKey), "tablet")
        trust.confirmedFor(listOf(listed("extra", VaultCrypto.generateDeviceKey())), me, "item:x")
        trust.untrust(laptopListed)
        // Listed again, same key: it waits for a new comparison. The tablet was never removed.
        assertEquals(listOf("phone", "tablet"), trust.confirmedFor(listOf(listed("phone", phone), laptopListed, offline), me, "item:y").map { it.id })
        assertEquals(listOf("item:y"), trust.takeWaiting("laptop"))
    }

    @Test fun `a removal drops the key compared here, even when the list shows another one then`() {
        val laptopListed = listed("laptop", laptop)
        trust.trust(VaultTrust.printOf(laptopListed.publicKey), "laptop")
        trust.untrust(listed("laptop", stranger))
        assertEquals(listOf("phone"), trust.confirmedFor(listOf(listed("phone", phone), laptopListed), me, "item:z").map { it.id })
    }

    @Test fun `the same key under another id is not trusted`() {
        trust.trust(VaultTrust.printOf(VaultCrypto.b64(laptop.publicKey)), "laptop")
        val again = listed("laptop-again", laptop)
        assertEquals(listOf("phone"), trust.confirmedFor(listOf(listed("phone", phone), again), me, "item:a").map { it.id })
    }

    @Test fun `a device gone from a complete list is forgotten, and nothing else is`() {
        val laptopListed = listed("laptop", laptop)
        val offline = listed("tablet", stranger)
        trust.trust(VaultTrust.printOf(laptopListed.publicKey), "laptop")
        trust.trust(VaultTrust.printOf(offline.publicKey), "tablet")
        trust.confirmedFor(listOf(laptopListed), me, "item:x")
        // A list without this phone (another account, or an odd answer) changes nothing.
        trust.forgetAbsent(listOf(offline), me)
        assertTrue(trust.isConfirmed(laptopListed, me))
        // Removed elsewhere: gone from the whole list; the offline tablet is still listed.
        trust.forgetAbsent(listOf(listed("phone", phone), offline), me)
        assertEquals(listOf("phone", "tablet"), trust.confirmedFor(listOf(listed("phone", phone), laptopListed, offline), me, "item:y").map { it.id })
        assertEquals(listOf("item:y"), trust.takeWaiting("laptop"))
    }

    @Test fun `handing over an item that does not exist is harmless`() = runBlocking {
        val laptopListed = listed("laptop", laptop)
        trust.confirmedFor(listOf(laptopListed), me, "item:never-saved")
        val routes = VaultRoutes(
            devices = { listOf(listed("phone", phone), laptopListed) },
            item = { throw ai.nuphos.android.data.NuphosApi.Failure.Http(404, null, null) },
            put = { _, _, _, _ -> error("nothing is stored") },
        )
        assertEquals(0, trust.confirm(laptopListed, VaultTrust.printOf(laptopListed.publicKey), me, routes, null) { phone.privateKey.copyOf() })
        assertTrue(trust.isConfirmed(laptopListed, me))
    }
}
