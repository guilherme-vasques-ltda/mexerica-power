package ai.nuphos.android.mexerica.vaultpassword

import ai.nuphos.android.data.NuphosApi
import ai.nuphos.android.data.VaultDevice
import ai.nuphos.android.mexerica.vaultapproval.VaultProof
import ai.nuphos.android.mexerica.vaulttrust.VaultTrust
import ai.nuphos.android.vault.VaultCrypto
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** This phone's Vault device: its id, and its private key (may ask for the lock screen when [prompt]). */
interface ThisDevice {
    fun id(): String?
    suspend fun privateKey(prompt: Boolean): ByteArray?
}

/** Where this phone keeps the Vault key it opened with the password. */
interface KeptVaultKey {
    fun publicKey(): String?
    /** Null when there is none, or when it is locked and [prompt] is false (or the person declined). */
    suspend fun privateKey(prompt: Boolean): ByteArray?
    fun save(publicKey: String, privateKey: ByteArray)
    fun forget()
}

data class VaultPasswordStatus(
    val available: Boolean,
    val set: Boolean = false,
    val kind: String? = null,
    /** The kept Vault key was read here and its private half yields the record's public key. */
    val unlockedHere: Boolean = false,
    /** A Vault key for this record is kept here, locked until the lock screen opens it. */
    val keptHere: Boolean = false,
)

/**
 * The Vault password on Android (MEP-1017), as Desktop's `electron/mexerica/vault-password/service.ts`, used
 * only when the server announces `vaultPassword: 1`. A phone in the Vault creates it: it makes the Vault key,
 * seals its private half under the password and endorses itself and the phones compared here. A new phone
 * types it and joins the Vault with no other device; a phone already in it types it once, so it trusts the
 * key as the person's and not the server's. The Vault key's private half never leaves this class and
 * [KeptVaultKey]; nothing here logs it.
 */
class VaultPassword(
    private val routes: VaultPasswordRoutes,
    private val userId: String,
    private val device: ThisDevice,
    private val devices: suspend () -> List<VaultDevice>,
    private val kept: KeptVaultKey,
    /** `deviceId\tfingerprint` for each device compared on this phone. */
    private val trusted: () -> Set<String>,
    private val reach: VaultReach,
    private val now: () -> Long = System::currentTimeMillis,
) {
    enum class Reason { NOT_IN_VAULT, MISMATCH, TOO_SHORT, INCOMPLETE_KEY, TYPE_CURRENT_FIRST, NO_PASSWORD, WRONG_PASSWORD, LOCKED, ITEMS_LEFT }

    class Refused(val reason: Reason) : Exception(reason.name)

    private var lastSync = 0L

    suspend fun status(): VaultPasswordStatus {
        if (!routes.available()) return VaultPasswordStatus(available = false)
        val record = routes.record() ?: return VaultPasswordStatus(available = true)
        val keptHere = kept.publicKey() == record.publicKey
        val key = if (keptHere) kept.privateKey(prompt = false) else null
        val verified = key?.let { VaultPasswordCrypto.derives(it, record.publicKey) } ?: false
        key?.fill(0)
        return VaultPasswordStatus(true, true, record.kind, unlockedHere = verified, keptHere = keptHere && (key == null || verified))
    }

    fun newRecoveryKey() = VaultPasswordCrypto.newRecoveryKey()

    /**
     * Creates the password, or changes it on a phone that holds the Vault key. [fresh] makes a new Vault key:
     * someone who saw the old password and its seal no longer opens anything new, and the new password opens all
     * the old one did.
     */
    suspend fun create(kind: String, secret: String, fresh: Boolean = false) {
        val normalized = VaultPasswordCrypto.normalizeSecret(kind, secret)
        when (kind) {
            VaultPasswordCrypto.PASSWORD -> if (normalized.length < VaultPasswordCrypto.MIN_PASSWORD_LENGTH) throw Refused(Reason.TOO_SHORT)
            VaultPasswordCrypto.GENERATED -> if (normalized.length != VaultPasswordCrypto.GENERATED_LENGTH) throw Refused(Reason.INCOMPLETE_KEY)
            else -> throw IllegalArgumentException("kind")
        }
        val record = routes.record()
        val own = own()
        try {
            val listed = devices()
            if (listedSelf(listed, own)?.enrolled != true) throw Refused(Reason.NOT_IN_VAULT)
            val held = record?.let { held(it, prompt = true) }
            if (record != null && held == null) throw Refused(Reason.TYPE_CURRENT_FIRST)
            val pair = if (held != null && !fresh) VaultCrypto.DeviceKey(held, VaultCrypto.fromB64(record.publicKey))
                else VaultPasswordCrypto.newVaultKey()
            try {
                val publicKey = VaultCrypto.b64(pair.publicKey)
                val salt = VaultCrypto.b64(VaultCrypto.newItemKey().copyOf(16))
                val kdf = VaultPasswordCrypto.DEFAULT_KDF
                val sealed = withContext(Dispatchers.Default) {
                    val derived = VaultPasswordCrypto.deriveKey(kind, secret, VaultCrypto.fromB64(salt), kdf)
                    try { VaultPasswordCrypto.sealVaultKey(derived, pair.privateKey, SealBinding(userId, kind, kdf, salt, publicKey)) }
                    finally { derived.fill(0) }
                }
                val compared = trusted()
                val others = listed.filter {
                    it.id != own.deviceId && it.enrolled && it.computer != true &&
                        "${it.id}\t${VaultTrust.printOf(it.publicKey)}" in compared
                }
                // This phone exactly once, under the key it holds; then the phones compared here.
                val endorsements = (listOf(own.deviceId to own.publicKey) + others.map { it.id to it.publicKey }).map { (id, key) ->
                    Endorsement(id, VaultPasswordCrypto.endorsementMac(pair.privateKey, userId, id, key))
                }
                val taken = if (fresh && record != null && held != null) oldWraps(record, held, pair.publicKey, own) else null
                val saved = save(PasswordWrite(kind, kdf, salt, publicKey, sealed, record?.id, endorsements, taken), own)
                if (saved.publicKey != publicKey) throw Refused(Reason.MISMATCH)
                kept.save(publicKey, pair.privateKey)
                syncAfter(saved, pair.privateKey, own)
            } finally { pair.privateKey.fill(0); held?.fill(0) }
        } finally { own.privateKey.fill(0) }
    }

    /**
     * Writes the record. When the write fails, the server is asked what it holds: a record with this very seal is
     * this write, whose answer was lost, so it stands. Anything else is the failure it was.
     */
    private suspend fun save(write: PasswordWrite, own: Own): PasswordRecord = try { asHolder(own) { routes.put(write) } }
    catch (e: CancellationException) { throw e } catch (e: Exception) {
        val now = try { routes.record() } catch (c: CancellationException) { throw c } catch (_: Exception) { null }
        if (now == null || now.sealed != write.sealed || now.publicKey != write.publicKey) throw e
        now
    }

    /**
     * What a new Vault key takes over from [oldKey], so nothing only the old one opens is left behind, read here
     * or not. A server that takes no wraps with the key drops the old ones: there a pass runs first, and no new
     * key is made while the old one opens something not read here.
     */
    private suspend fun oldWraps(record: PasswordRecord, oldKey: ByteArray, publicKey: ByteArray, own: Own): OldWraps? {
        if (routes.takesWraps()) return rewrap(routes.wraps(), userId, oldKey, publicKey)
        syncNow(record, oldKey, own)
        val open = rewrap(routes.wraps().filter { !it.stale }, userId, oldKey, publicKey).wraps
        if (open.isNotEmpty() && reach.someUnread(own.deviceId, open)) throw Refused(Reason.ITEMS_LEFT)
        return null
    }

    /**
     * Types the password on this phone. Waiting for approval, it joins the Vault with no other device;
     * already in it, it endorses itself and trusts the Vault key from now on.
     */
    suspend fun unlock(secret: String) {
        val record = routes.record() ?: throw Refused(Reason.NO_PASSWORD)
        val vaultKey = withContext(Dispatchers.Default) {
            val derived = VaultPasswordCrypto.deriveKey(record.kind, secret, VaultCrypto.fromB64(record.salt), record.kdf)
            try { VaultPasswordCrypto.openVaultKey(derived, record.sealed, record.binding(userId)) } finally { derived.fill(0) }
        } ?: throw Refused(Reason.WRONG_PASSWORD)
        try {
            if (!VaultPasswordCrypto.derives(vaultKey, record.publicKey)) throw Refused(Reason.MISMATCH)
            val own = own()
            try {
                val me = listedSelf(devices(), own) ?: throw Refused(Reason.NOT_IN_VAULT)
                val endorsement = VaultPasswordCrypto.endorsementMac(vaultKey, userId, me.id, own.publicKey)
                if (!me.enrolled) {
                    val challenge = routes.challenge(me.id)
                    val answer = VaultProof.answer(vaultKey, challenge.ephemeral, challenge.nonce, userId, challenge.challengeId, me.id)
                    routes.enroll(challenge.challengeId, answer, endorsement)
                } else {
                    asHolder(own) { routes.endorse(record.publicKey, me.id, endorsement) }
                }
                kept.save(record.publicKey, vaultKey)
                syncAfter(record, vaultKey, own)
            } finally { own.privateKey.fill(0) }
        } finally { vaultKey.fill(0) }
    }

    /** One sync when the person asks; [prompt] false runs only when both keys open without the lock screen. */
    suspend fun sync(prompt: Boolean = true) {
        val id = device.id()
        if (id == null) { kept.forget(); return }
        // A phone the server no longer lists keeps nothing of the Vault.
        if (devices().none { it.id == id }) { kept.forget(); return }
        val record = routes.record() ?: return
        val key = held(record, prompt) ?: return
        try {
            val own = device.privateKey(prompt)?.let { Own(id, it) } ?: return
            try { syncNow(record, key, own) } finally { own.privateKey.fill(0) }
        } finally { key.fill(0) }
    }

    /** At most once a minute, never asking for the lock screen: on open and on each refresh of the Vault page. */
    suspend fun syncIfDue() {
        if (now() - lastSync < SYNC_EVERY_MS) return
        try { sync(prompt = false) } catch (e: CancellationException) { throw e } catch (_: Exception) {}
    }

    /** Forgetting or removing this phone here also forgets the Vault key it kept. */
    fun forgetHere() = kept.forget()

    private suspend fun own(): Own {
        val id = device.id() ?: throw Refused(Reason.NOT_IN_VAULT)
        val key = device.privateKey(prompt = true) ?: throw Refused(Reason.LOCKED)
        return Own(id, key)
    }

    /** The server's entry for this phone, only when it lists the public key this phone holds; a list naming an id twice is refused. */
    private fun listedSelf(listed: List<VaultDevice>, own: Own): VaultDevice? {
        if (listed.map { it.id }.toSet().size != listed.size) throw Refused(Reason.MISMATCH)
        val me = listed.firstOrNull { it.id == own.deviceId }
        if (me != null && me.publicKey != own.publicKey) throw Refused(Reason.MISMATCH)
        return me
    }

    /** The Vault key kept here, only when its private half yields the record's public key. */
    private suspend fun held(record: PasswordRecord, prompt: Boolean): ByteArray? {
        if (kept.publicKey() != record.publicKey) return null
        val key = kept.privateKey(prompt) ?: return null
        if (VaultPasswordCrypto.derives(key, record.publicKey)) return key
        key.fill(0)
        return null
    }

    private suspend fun syncNow(record: PasswordRecord, vaultKey: ByteArray, own: Own) {
        if (!VaultPasswordCrypto.derives(vaultKey, record.publicKey)) throw Refused(Reason.MISMATCH)
        val me = listedSelf(devices(), own)
        if (me == null) { kept.forget(); return }
        if (!me.enrolled) return
        lastSync = now()
        reach.trustEndorsed(record, vaultKey, userId, own.deviceId)
        reach.heal(userId, own, vaultKey, record.publicKey, routes.wraps()) { wraps -> putWraps(record.publicKey, wraps, own) }
    }

    /** After a create or an unlock, which already stand: a failed pass is taken again by the next sync. */
    private suspend fun syncAfter(record: PasswordRecord, vaultKey: ByteArray, own: Own) {
        try { syncNow(record, vaultKey, own) } catch (e: CancellationException) { throw e
        } catch (e: Refused) { throw e
        } catch (_: Exception) { lastSync = 0 }
    }

    /** The wraps in batches; when the record changed meanwhile (a conflict), it stops and the next sync tries again. */
    private suspend fun putWraps(publicKey: String, wraps: List<Wrap>, own: Own) {
        for (batch in wraps.chunked(VaultPasswordRoutes.WRAPS_PER_CALL)) {
            try { asHolder(own) { routes.putWraps(publicKey, batch) } }
            catch (e: NuphosApi.Failure.Http) {
                if (e.code != 409) throw e
                lastSync = 0
                return
            }
        }
    }

    /** A write the server refuses until this sign-in is tied to this phone proves its key once and is tried once more. */
    private suspend fun <T> asHolder(own: Own, act: suspend () -> T): T = try { act() } catch (e: NuphosApi.Failure.Http) {
        if (e.errorCode != HOLDER_REQUIRED) throw e
        val challenge = routes.holderChallenge(own.deviceId)
        routes.holderProof(challenge.challengeId,
            VaultProof.answer(own.privateKey, challenge.ephemeral, challenge.nonce, userId, challenge.challengeId, own.deviceId))
        act()
    }

    companion object {
        const val HOLDER_REQUIRED = "vault_password_holder_required"
        private const val SYNC_EVERY_MS = 60_000L
    }
}
