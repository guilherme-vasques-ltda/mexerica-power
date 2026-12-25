package ai.nuphos.android.mexerica.vaultpassword

import ai.nuphos.android.data.NuphosApi
import ai.nuphos.android.data.VaultDevice
import ai.nuphos.android.data.VaultItemSummary
import ai.nuphos.android.data.VaultKey
import ai.nuphos.android.mexerica.vaultapproval.VaultChallenge
import ai.nuphos.android.mexerica.vaultentries.EntrySeal
import ai.nuphos.android.mexerica.vaultentries.ListedEntry
import ai.nuphos.android.mexerica.vaulttrust.VaultTrust
import ai.nuphos.android.vault.VaultCrypto
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.security.SecureRandom

/** MEP-1017: the Vault password on a phone, as Desktop's service.test.ts, with the server and the keys faked. */
class VaultPasswordTest {
    private val floor = VaultPasswordCryptoTest.FLOOR
    private val phrase = "café na varanda às sete"
    private val other = "outra frase bem comprida aqui"

    private class Dev(val id: String, val state: String = "enrolled", val computer: Boolean? = false) {
        val key = VaultCrypto.generateDeviceKey()
        val publicKey: String = VaultCrypto.b64(key.publicKey)
    }

    private fun b64(bytes: ByteArray) = VaultCrypto.b64(bytes)
    private fun random(size: Int) = ByteArray(size).also(SecureRandom()::nextBytes)

    private fun recordFor(secret: String, vault: VaultCrypto.DeviceKey = VaultCrypto.generateDeviceKey()): PasswordRecord {
        val salt = b64(random(16))
        val publicKey = b64(vault.publicKey)
        val derived = VaultPasswordCrypto.deriveKey("password", secret, VaultCrypto.fromB64(salt), floor)
        val sealed = VaultPasswordCrypto.sealVaultKey(derived, vault.privateKey, SealBinding(USER, "password", floor, salt, publicKey))
        return PasswordRecord("record-1", 1, "password", floor, salt, publicKey, sealed)
    }

    /** A server, a keystore and a sync in memory: what each call received. */
    private inner class World(
        val me: Dev,
        others: List<Dev> = emptyList(),
        var record: PasswordRecord? = null,
        listedKeys: Map<String, String> = emptyMap(),
        removed: Boolean = false,
        /** What the server stores in place of the record it was given. */
        val stored: ((PasswordRecord) -> PasswordRecord)? = null,
        /** Writes refused with vault_password_holder_required before one goes through. */
        var holderRefusals: Int = 0,
        /** PUT /wraps answers 409 (the record changed meanwhile). */
        val wrapsConflict: Boolean = false,
        val available: Boolean = true,
        /** What `GET /wraps` lists, and whether the server takes wraps with a new Vault key. */
        val knownWraps: List<ListedWrap> = emptyList(),
        val takesWraps: Boolean = true,
        /** What this phone does not read, asked on a server that takes none. */
        val unread: Set<String> = emptySet(),
        /** What the server answers a write with, instead of saving it. */
        var refuse: Exception? = null,
        /** What is lost on the way back of a write the server saved. */
        var lost: Exception? = null,
        /** `GET /password` after a write. */
        val recordAfter: ((PasswordRecord?) -> PasswordRecord?)? = null,
    ) {
        val calls = mutableListOf<Pair<String, List<Any?>>>()
        var listed = ((if (removed) emptyList() else listOf(me)) + others)
            .map { VaultDevice(it.id, it.id, listedKeys[it.id] ?: it.publicKey, it.state, it.computer) }
        var keptPublic: String? = null
        var keptPrivate: ByteArray? = null
        var keptLocked = false
        var trusted = others.map { "${it.id}\t${VaultTrust.printOf(it.publicKey)}" }.toSet()
        var time = 1_000_000L
        val healed = mutableListOf<String>()

        private fun gate(name: String) {
            if (holderRefusals > 0) { holderRefusals--; throw NuphosApi.Failure.Http(403, "holder", VaultPassword.HOLDER_REQUIRED) }
            calls += name to emptyList()
        }

        val routes = object : VaultPasswordRoutes {
            override suspend fun available() = available
            override suspend fun takesWraps() = takesWraps
            override suspend fun record() = if (recordAfter != null && calls.any { it.first == "put" }) recordAfter.invoke(record) else record
            override suspend fun put(write: PasswordWrite): PasswordRecord {
                gate("put-try")
                calls += "put" to listOf(write)
                refuse?.let { throw it }
                val saved = PasswordRecord("record-2", 1, write.kind, write.kdf, write.salt, write.publicKey, write.sealed, write.endorsements)
                return (stored?.invoke(saved) ?: saved).also { record = it; lost?.let { gone -> throw gone } }
            }
            override suspend fun endorse(publicKey: String, deviceId: String, mac: String) { gate("endorse-try"); calls += "endorse" to listOf(publicKey, deviceId, mac) }
            override suspend fun challenge(deviceId: String): VaultChallenge {
                calls += "challenge" to listOf(deviceId)
                return VaultChallenge("c-1", b64(VaultCrypto.generateDeviceKey().publicKey), b64(random(32)))
            }
            override suspend fun enroll(challengeId: String, answer: String, endorsement: String) {
                calls += "enroll" to listOf(challengeId, answer, endorsement)
                listed = listed.map { if (it.id == me.id) it.copy(state = "enrolled") else it }
            }
            override suspend fun wraps() = knownWraps
            override suspend fun putWraps(publicKey: String, wraps: List<Wrap>) {
                gate("putWraps-try")
                calls += "putWraps" to listOf(publicKey, wraps.size)
                if (wrapsConflict) throw NuphosApi.Failure.Http(409, "changed", "vault_password_changed")
            }
            override suspend fun holderChallenge(deviceId: String): VaultChallenge {
                calls += "holderChallenge" to listOf(deviceId)
                return VaultChallenge("h-1", b64(VaultCrypto.generateDeviceKey().publicKey), b64(random(32)))
            }
            override suspend fun holderProof(challengeId: String, answer: String) { calls += "holderProof" to listOf(challengeId, answer) }
        }

        val reach = object : VaultReach {
            override suspend fun trustEndorsed(record: PasswordRecord, vaultKey: ByteArray, userId: String, ownId: String): Int {
                calls += "trustEndorsed" to listOf(record.publicKey)
                return 0
            }
            override suspend fun heal(userId: String, own: Own, vaultKey: ByteArray, vaultPublic: String, known: List<ListedWrap>,
                                      putWraps: suspend (List<Wrap>) -> Unit): Pair<Int, Int> {
                calls += "sync" to listOf(vaultPublic)
                healed += vaultPublic
                putWraps(List(250) { Wrap("item", "ITEM_$it", "r", "w") })
                return 0 to 250
            }
            override suspend fun someUnread(ownId: String, wraps: List<Wrap>) = wraps.any { it.ref in unread }
        }

        val kept = object : KeptVaultKey {
            override fun publicKey() = keptPublic
            override suspend fun privateKey(prompt: Boolean) = if (keptLocked && !prompt) null else keptPrivate?.copyOf()
            override fun save(publicKey: String, privateKey: ByteArray) { keptPublic = publicKey; keptPrivate = privateKey.copyOf() }
            override fun forget() { calls += "forgetKey" to emptyList(); keptPublic = null; keptPrivate = null }
        }

        val device = object : ThisDevice {
            override fun id() = me.id
            override suspend fun privateKey(prompt: Boolean) = me.key.privateKey.copyOf()
        }

        fun service() = VaultPassword(routes, USER, device, { listed }, kept, { trusted }, reach) { time }
        fun named(name: String) = calls.filter { it.first == name }
    }

    private suspend fun refused(reason: VaultPassword.Reason, act: suspend () -> Unit) {
        try { act(); fail("expected $reason") } catch (e: VaultPassword.Refused) { assertEquals(reason, e.reason) }
    }

    @Test fun `a phone in the Vault creates the password, the seal opens only with it, and it endorses what it trusts`() = runTest {
        val me = Dev("phone")
        val tablet = Dev("tablet")
        val laptop = Dev("laptop", computer = true)
        val w = World(me, listOf(tablet, laptop))
        w.trusted = w.trusted + "laptop\t${VaultTrust.printOf(laptop.publicKey)}"
        refused(VaultPassword.Reason.TOO_SHORT) { w.service().create("password", "too short") }
        refused(VaultPassword.Reason.INCOMPLETE_KEY) { w.service().create("generated", "ABCD-EFGH") }
        w.service().create("password", phrase)
        val put = w.named("put").single().second[0] as PasswordWrite
        assertNull(put.previous)
        assertEquals(listOf("phone", "tablet"), put.endorsements.map { it.deviceId }.sorted())
        val derived = VaultPasswordCrypto.deriveKey("password", phrase, VaultCrypto.fromB64(put.salt), put.kdf)
        val opened = VaultPasswordCrypto.openVaultKey(derived, put.sealed, SealBinding(USER, put.kind, put.kdf, put.salt, put.publicKey))
        assertNotNull(opened)
        assertArrayEquals(opened, w.keptPrivate)
        for (one in put.endorsements) {
            val listed = if (one.deviceId == "phone") me else tablet
            assertTrue(VaultPasswordCrypto.endorsementMatches(opened!!, one.mac, USER, one.deviceId, listed.publicKey))
        }
        assertEquals(1, w.named("sync").size)
    }

    @Test fun `a generated key creates the password the same way`() = runTest {
        val w = World(Dev("phone"))
        val key = w.service().newRecoveryKey()
        w.service().create("generated", key.lowercase())
        val put = w.named("put").single().second[0] as PasswordWrite
        assertEquals("generated", put.kind)
        val derived = VaultPasswordCrypto.deriveKey("generated", key, VaultCrypto.fromB64(put.salt), put.kdf)
        assertNotNull(VaultPasswordCrypto.openVaultKey(derived, put.sealed, SealBinding(USER, put.kind, put.kdf, put.salt, put.publicKey)))
    }

    @Test fun `a waiting phone joins with the password alone, a wrong one asks nothing of the server`() = runTest {
        val me = Dev("new-phone", state = "pending")
        val vault = VaultCrypto.generateDeviceKey()
        val record = recordFor(phrase, vault)
        val w = World(me, record = record)
        refused(VaultPassword.Reason.WRONG_PASSWORD) { w.service().unlock("not the vault password") }
        assertEquals(emptyList<Any>(), w.calls)
        w.service().unlock(phrase)
        assertEquals(listOf("new-phone"), w.named("challenge").single().second)
        val (challengeId, answer, endorsement) = w.named("enroll").single().second.map { it as String }
        assertEquals("c-1", challengeId)
        assertEquals(44, answer.length)
        assertTrue(VaultPasswordCrypto.endorsementMatches(vault.privateKey, endorsement, USER, "new-phone", me.publicKey))
        assertEquals(record.publicKey, w.keptPublic)
        assertTrue(w.named("endorse").isEmpty())
    }

    @Test fun `no password yet is said before anything is derived`() = runTest {
        val w = World(Dev("new-phone", state = "pending"))
        refused(VaultPassword.Reason.NO_PASSWORD) { w.service().unlock(phrase) }
        assertEquals(emptyList<Any>(), w.calls)
    }

    @Test fun `a phone already in the Vault types it once, it endorses itself, nothing enrolls`() = runTest {
        val w = World(Dev("phone"), record = recordFor(phrase))
        w.service().unlock(phrase)
        assertTrue(w.named("enroll").isEmpty())
        assertEquals(1, w.named("endorse").size)
        assertTrue(w.service().status().unlockedHere)
    }

    @Test fun `changing the password needs the Vault key here, and keeps it`() = runTest {
        val record = recordFor(phrase)
        val w = World(Dev("phone"), record = record)
        val service = w.service()
        refused(VaultPassword.Reason.TYPE_CURRENT_FIRST) { service.create("password", other) }
        assertTrue(w.named("put").isEmpty())
        service.unlock(phrase)
        service.create("password", other)
        val same = w.named("put").last().second[0] as PasswordWrite
        assertEquals(record.publicKey, same.publicKey)
        assertEquals(record.id, same.previous)
    }

    @Test fun `a fresh Vault key replaces the old one, the old key stops opening the new seal and wraps go to the new key`() = runTest {
        val old = VaultCrypto.generateDeviceKey()
        val record = recordFor(phrase, old)
        val w = World(Dev("phone"), record = record)
        val service = w.service()
        service.unlock(phrase)
        service.create("password", other, fresh = true)
        val put = w.named("put").last().second[0] as PasswordWrite
        assertNotEquals(record.publicKey, put.publicKey)
        assertEquals(put.publicKey, w.keptPublic)
        assertFalse(w.keptPrivate!!.contentEquals(old.privateKey))
        val derived = VaultPasswordCrypto.deriveKey("password", phrase, VaultCrypto.fromB64(put.salt), put.kdf)
        assertNull(VaultPasswordCrypto.openVaultKey(derived, put.sealed, SealBinding(USER, put.kind, put.kdf, put.salt, put.publicKey)))
        assertEquals(put.publicKey, w.healed.last())
        assertEquals(put.publicKey, w.named("putWraps").last().second[0])
    }

    /** The old key's wraps: an item, a stale one, an entry, and one no key opens. */
    private fun wrapped(old: VaultCrypto.DeviceKey, item: ByteArray, entry: ByteArray) = listOf(
        ListedWrap("item", "ONE", "r-1", VaultCrypto.wrap(item, "ONE", old.publicKey)),
        ListedWrap("item", "OLDER", "r-0", VaultCrypto.wrap(item, "OLDER", old.publicKey), stale = true),
        ListedWrap("entry", ENTRY, "3", EntrySeal.wrapKey(entry, EntrySeal.Bound(USER, ENTRY), old.publicKey)),
        ListedWrap("item", "DAMAGED", "r-1", b64(random(80))),
    )

    private fun holding(old: VaultCrypto.DeviceKey, record: PasswordRecord, w: World) = w.apply {
        keptPublic = record.publicKey
        keptPrivate = old.privateKey.copyOf()
    }

    @Test fun `a fresh Vault key takes every wrap the old one opens with it, read here or not`() = runTest {
        val old = VaultCrypto.generateDeviceKey()
        val item = random(32)
        val entry = random(32)
        val record = recordFor(phrase, old)
        val listed = wrapped(old, item, entry)
        val w = holding(old, record, World(Dev("phone"), record = record, knownWraps = listed, unread = listed.map { it.ref }.toSet()))
        w.service().create("password", other, fresh = true)
        val taken = (w.named("put").single().second[0] as PasswordWrite).taken!!
        val now = w.keptPrivate!!
        assertEquals(listed.take(3).map { WrapRef(it.target, it.ref, it.revision) }, taken.wraps.map { WrapRef(it.target, it.ref, it.revision) })
        assertArrayEquals(item, VaultCrypto.unwrap(taken.wraps[0].wrapped, "ONE", now))
        assertArrayEquals(item, VaultCrypto.unwrap(taken.wraps[1].wrapped, "OLDER", now))
        assertArrayEquals(entry, EntrySeal.unwrapKey(taken.wraps[2].wrapped, EntrySeal.Bound(USER, ENTRY), now))
        assertTrue(runCatching { VaultCrypto.unwrap(taken.wraps[0].wrapped, "ONE", old.privateKey) }.isFailure)
        assertEquals(listOf(WrapRef("item", "DAMAGED", "r-1")), taken.unopened)

        // The same key under another password sends none: the server keeps them.
        val same = holding(old, record, World(Dev("phone"), record = record, knownWraps = listed))
        same.service().create("password", other)
        assertNull((same.named("put").single().second[0] as PasswordWrite).taken)
    }

    @Test fun `on an older server no fresh key is made while the old one opens what this phone does not`() = runTest {
        val old = VaultCrypto.generateDeviceKey()
        val record = recordFor(phrase, old)
        val listed = wrapped(old, random(32), random(32))
        val waiting = holding(old, record, World(Dev("phone"), record = record, knownWraps = listed, takesWraps = false, unread = setOf("ONE")))
        refused(VaultPassword.Reason.ITEMS_LEFT) { waiting.service().create("password", other, fresh = true) }
        // A pass went first, under the old key, and nothing changed.
        assertEquals(listOf(record.publicKey), waiting.healed)
        assertTrue(waiting.named("put").isEmpty())
        assertArrayEquals(old.privateKey, waiting.keptPrivate)

        // A stale one and one no key opens never hold it back, and the server gets no field it refuses.
        val ready = holding(old, record, World(Dev("phone"), record = record, knownWraps = listed, takesWraps = false, unread = setOf("OLDER", "DAMAGED")))
        ready.service().create("password", other, fresh = true)
        assertNull((ready.named("put").single().second[0] as PasswordWrite).taken)
    }

    @Test fun `a refused change leaves the kept key and the old password working`() = runTest {
        val old = VaultCrypto.generateDeviceKey()
        val record = recordFor(phrase, old)
        val w = holding(old, record, World(Dev("phone"), record = record, refuse = NuphosApi.Failure.Http(422, "Not yet", "vault_password_items_left")))
        try { w.service().create("password", other, fresh = true); fail("expected the refusal") }
        catch (e: NuphosApi.Failure.Http) { assertEquals("vault_password_items_left", e.errorCode) }
        assertEquals(1, w.named("put").size)
        assertEquals(record.publicKey, w.keptPublic)
        assertArrayEquals(old.privateKey, w.keptPrivate)
        assertTrue(w.service().status().unlockedHere)
        w.service().unlock(phrase)
        assertArrayEquals(old.privateKey, w.keptPrivate)
    }

    @Test fun `a password the server saved is kept when its answer is lost`() = runTest {
        val old = VaultCrypto.generateDeviceKey()
        val record = recordFor(phrase, old)
        // Also when the write went out twice and the second one found the first already saved.
        for (failure in listOf(java.io.IOException("closed"), NuphosApi.Failure.Http(409, "changed", "vault_password_changed"))) {
            val w = holding(old, record, World(Dev("phone"), record = record, lost = failure))
            w.service().create("password", other, fresh = true)
            val put = w.named("put").single().second[0] as PasswordWrite
            assertEquals(put.publicKey, w.keptPublic)
            assertTrue(put.publicKey != record.publicKey)
            assertTrue(w.service().status().unlockedHere)
        }
        val failure = java.io.IOException("closed")
        val others = listOf<(PasswordRecord?) -> PasswordRecord?>({ record }, { it!!.copy(sealed = record.sealed) }, { null }, { throw java.io.IOException("offline") })
        for (after in others) {
            val w = holding(old, record, World(Dev("phone"), record = record, lost = failure, recordAfter = after))
            try { w.service().create("password", other, fresh = true); fail("expected the failure") }
            catch (e: java.io.IOException) { assertEquals("closed", e.message) }
            assertEquals(record.publicKey, w.keptPublic)
            assertArrayEquals(old.privateKey, w.keptPrivate)
        }
    }

    @Test fun `this phone is endorsed only under the public key it holds, never the one the server lists`() = runTest {
        val me = Dev("phone")
        val swapped = b64(VaultCrypto.generateDeviceKey().publicKey)
        val joining = World(me, record = recordFor(phrase), listedKeys = mapOf("phone" to swapped))
        joining.listed = joining.listed.map { it.copy(state = "pending") }
        refused(VaultPassword.Reason.MISMATCH) { joining.service().unlock(phrase) }
        assertEquals(emptyList<Any>(), joining.calls)
        assertNull(joining.keptPublic)
        val creating = World(me, listedKeys = mapOf("phone" to swapped))
        refused(VaultPassword.Reason.MISMATCH) { creating.service().create("password", phrase) }
        assertEquals(emptyList<Any>(), creating.calls)
    }

    @Test fun `a record the server stores under another Vault key is not kept and nothing is wrapped for it`() = runTest {
        val elsewhere = b64(VaultCrypto.generateDeviceKey().publicKey)
        val w = World(Dev("phone"), stored = { it.copy(publicKey = elsewhere) })
        refused(VaultPassword.Reason.MISMATCH) { w.service().create("password", phrase) }
        assertNull(w.keptPublic)
        assertTrue(w.named("sync").isEmpty())
    }

    @Test fun `a kept Vault key whose private half does not yield the record key is used nowhere`() = runTest {
        val record = recordFor(phrase)
        val w = World(Dev("phone"), record = record)
        w.keptPublic = record.publicKey
        w.keptPrivate = VaultCrypto.generateDeviceKey().privateKey
        val status = w.service().status()
        assertFalse(status.unlockedHere)
        assertFalse(status.keptHere)
        w.service().sync()
        w.service().syncIfDue()
        refused(VaultPassword.Reason.TYPE_CURRENT_FIRST) { w.service().create("password", other) }
        assertTrue(w.named("sync").isEmpty())
        assertTrue(w.named("put").isEmpty())
    }

    @Test fun `a phone removed from the Vault forgets the Vault key it kept`() = runTest {
        val vault = VaultCrypto.generateDeviceKey()
        val record = recordFor(phrase, vault)
        val w = World(Dev("phone"), record = record, removed = true)
        w.keptPublic = record.publicKey
        w.keptPrivate = vault.privateKey
        w.service().sync()
        assertNull(w.keptPublic)
        assertNull(w.keptPrivate)
        assertTrue(w.named("sync").isEmpty())
    }

    @Test fun `forgetting this phone here forgets the Vault key too`() = runTest {
        val w = World(Dev("phone"), record = recordFor(phrase))
        w.service().unlock(phrase)
        assertNotNull(w.keptPublic)
        w.service().forgetHere()
        assertNull(w.keptPrivate)
    }

    @Test fun `a list that names a device twice is refused before anything is endorsed or stored`() = runTest {
        val me = Dev("phone")
        val twin = Dev("phone")
        val creating = World(me, listOf(twin))
        refused(VaultPassword.Reason.MISMATCH) { creating.service().create("password", phrase) }
        assertEquals(emptyList<Any>(), creating.calls)
        assertNull(creating.keptPublic)
        val joining = World(me, listOf(twin), record = recordFor(phrase))
        joining.listed = joining.listed.map { it.copy(state = "pending") }
        refused(VaultPassword.Reason.MISMATCH) { joining.service().unlock(phrase) }
        assertEquals(emptyList<Any>(), joining.calls)
        assertNull(joining.keptPublic)
    }

    @Test fun `this phone is endorsed once, under the key it holds`() = runTest {
        val me = Dev("phone")
        val w = World(me, listOf(Dev("tablet")))
        w.service().create("password", phrase)
        val put = w.named("put").single().second[0] as PasswordWrite
        val own = put.endorsements.filter { it.deviceId == "phone" }
        assertEquals(1, own.size)
        assertTrue(VaultPasswordCrypto.endorsementMatches(w.keptPrivate!!, own[0].mac, USER, "phone", me.publicKey))
    }

    @Test fun `a write the server wants tied to this phone proves the phone's key once and is tried once more`() = runTest {
        val w = World(Dev("phone"), holderRefusals = 1)
        w.service().create("password", phrase)
        assertEquals(1, w.named("holderChallenge").size)
        assertEquals(listOf("phone"), w.named("holderChallenge").single().second)
        assertEquals("h-1", w.named("holderProof").single().second[0])
        assertEquals(1, w.named("put").size)

        val twice = World(Dev("phone"), holderRefusals = 2)
        try { twice.service().create("password", phrase); fail("expected the second refusal") }
        catch (e: NuphosApi.Failure.Http) { assertEquals(VaultPassword.HOLDER_REQUIRED, e.errorCode) }
        assertEquals(1, twice.named("holderChallenge").size)
        assertNull(twice.keptPublic)
    }

    @Test fun `wraps go in batches of 200, and a changed record stops the pass for the next sync`() = runTest {
        val w = World(Dev("phone"))
        w.service().create("password", phrase)
        assertEquals(listOf(200, 50), w.named("putWraps").map { it.second[1] })

        val conflict = World(Dev("phone"), wrapsConflict = true)
        conflict.service().create("password", phrase)
        assertEquals(1, conflict.named("putWraps").size)
        assertNotNull(conflict.keptPublic)
    }

    @Test fun `sync on open runs at most once a minute and never asks for the lock screen`() = runTest {
        val w = World(Dev("phone"), record = recordFor(phrase))
        val service = w.service()
        service.unlock(phrase)
        val after = w.named("sync").size
        service.syncIfDue()
        assertEquals(after, w.named("sync").size)
        w.time += 61_000
        w.keptLocked = true
        service.syncIfDue()
        assertEquals(after, w.named("sync").size)
        w.keptLocked = false
        service.syncIfDue()
        assertEquals(after + 1, w.named("sync").size)
    }

    @Test fun `an older server without the password changes nothing`() = runTest {
        val w = World(Dev("phone", state = "pending"), available = false)
        assertEquals(VaultPasswordStatus(available = false), w.service().status())
        assertEquals(emptyList<Any>(), w.calls)
    }

    @Test fun `a phone not yet in the Vault cannot create the password`() = runTest {
        val w = World(Dev("phone", state = "pending"))
        refused(VaultPassword.Reason.NOT_IN_VAULT) { w.service().create("password", phrase) }
        assertEquals(emptyList<Any>(), w.calls)
    }

    @Test fun `an item or entry counts as read here only when the lists say so`() = runTest {
        val wraps = listOf(Wrap("item", "ONE", "r", "w"), Wrap("entry", ENTRY, "1", "w"))
        suspend fun unread(readers: List<String>, entries: suspend () -> List<ListedEntry>) = VaultPasswordSync(
            SyncRoutes({ emptyList() }, { listOf(VaultItemSummary("ONE", "r", readers)) }, { error("item") }, { _, _, _, _ -> }, entries, { error("entry") }, { _, _, _, _, _, _ -> 0 }),
            { emptySet() }, { _, _ -> },
        ).someUnread("phone", wraps)
        val entry = ListedEntry(id = ENTRY, revision = 1, summary = "", keys = listOf(VaultKey("phone", "w")), updatedAt = "r")
        assertFalse(unread(listOf("phone", "tablet")) { listOf(entry) })
        assertTrue(unread(listOf("tablet")) { listOf(entry) })
        assertTrue(unread(listOf("phone")) { emptyList() })
        assertTrue(unread(listOf("phone")) { error("offline") })
    }

    companion object {
        const val ENTRY = "0a1b2c3d-4e5f-4a6b-8c7d-8e9f00112233"
        const val USER = "64b5f1c2e4b0a1d2c3e4f5a6"
    }

    private fun syncWith(listed: List<VaultDevice>, trusted: MutableList<String>) = VaultPasswordSync(
        SyncRoutes({ listed }, { emptyList() }, { error("item") }, { _, _, _, _ -> }, { emptyList() }, { error("entry") }, { _, _, _, _, _, _ -> 0 }),
        { emptySet() }, { print, id -> trusted += "$id\t$print" },
    )

    @Test fun `only devices the Vault key endorses are trusted, never one the server endorsed on its own`() = runTest {
        val vault = VaultCrypto.generateDeviceKey()
        val tablet = Dev("tablet")
        val forged = Dev("forged")
        val laptop = Dev("laptop", computer = true)
        val record = recordFor(phrase, vault).copy(endorsements = listOf(
            Endorsement("tablet", VaultPasswordCrypto.endorsementMac(vault.privateKey, USER, "tablet", tablet.publicKey)),
            Endorsement("forged", b64(random(32))),
            Endorsement("laptop", VaultPasswordCrypto.endorsementMac(vault.privateKey, USER, "laptop", laptop.publicKey)),
        ))
        val trusted = mutableListOf<String>()
        val listed = listOf(tablet, forged, laptop).map { VaultDevice(it.id, it.id, it.publicKey, it.state, it.computer) }
        assertEquals(1, syncWith(listed, trusted).trustEndorsed(record, vault.privateKey, USER, "phone"))
        assertEquals(listOf("tablet\t${VaultTrust.printOf(tablet.publicKey)}"), trusted)
    }

    @Test fun `a device list naming a device twice trusts nothing`() = runTest {
        val vault = VaultCrypto.generateDeviceKey()
        val tablet = Dev("tablet")
        val twin = Dev("tablet")
        val record = recordFor(phrase, vault).copy(endorsements = listOf(
            Endorsement("tablet", VaultPasswordCrypto.endorsementMac(vault.privateKey, USER, "tablet", tablet.publicKey)),
        ))
        val trusted = mutableListOf<String>()
        val listed = listOf(tablet, twin).map { VaultDevice(it.id, it.id, it.publicKey, it.state, it.computer) }
        refused(VaultPassword.Reason.MISMATCH) { syncWith(listed, trusted).trustEndorsed(record, vault.privateKey, USER, "phone") }
        assertEquals(emptyList<String>(), trusted)
    }
}
