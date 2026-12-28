package ai.nuphos.android.mexerica.vaultpassword

import ai.nuphos.android.data.VaultApi
import ai.nuphos.android.data.VaultDevice
import ai.nuphos.android.data.VaultItem
import ai.nuphos.android.data.VaultItemSummary
import ai.nuphos.android.data.VaultKey
import ai.nuphos.android.mexerica.vaultentries.EntryApi
import ai.nuphos.android.mexerica.vaultentries.EntrySeal
import ai.nuphos.android.mexerica.vaulttrust.VaultTrust
import ai.nuphos.android.vault.VaultCrypto
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

/** This phone in the Vault, with its own private key read here and the public half derived from it. */
class Own(val deviceId: String, val privateKey: ByteArray) {
    val publicKey: String = VaultPasswordCrypto.publicKeyOf(privateKey)
}

/** The Vault routes a sync reads and writes; [of] wires the real ones, tests fake them. */
class SyncRoutes(
    val devices: suspend () -> List<VaultDevice>,
    val items: suspend () -> List<VaultItemSummary>,
    val item: suspend (String) -> VaultItem,
    val putItem: suspend (name: String, ciphertext: String, keys: List<VaultKey>, seen: String) -> Unit,
    val entries: suspend () -> List<ai.nuphos.android.mexerica.vaultentries.ListedEntry>,
    val entry: suspend (String) -> ai.nuphos.android.mexerica.vaultentries.StoredEntry,
    val putEntry: suspend (id: String, summary: String, body: String, keys: List<VaultKey>, revision: Int, files: List<String>) -> Int,
) {
    companion object {
        fun of(api: VaultApi, entries: EntryApi) = SyncRoutes(
            devices = { api.devices() },
            items = { api.items() },
            item = { api.item(it) },
            putItem = { n, c, k, s -> api.put(n, c, k, s) },
            entries = { entries.list() },
            entry = { entries.get(it) },
            putEntry = { id, s, b, k, r, f -> entries.put(id, s, b, k, r, f).revision },
        )
    }
}

/** What [VaultPassword] asks of a sync: trusting what the Vault key endorsed, then healing the wraps. */
interface VaultReach {
    suspend fun trustEndorsed(record: PasswordRecord, vaultKey: ByteArray, userId: String, ownId: String): Int

    /** One pass: returns how many it took into this phone and how many wraps it handed to [putWraps]. */
    suspend fun heal(userId: String, own: Own, vaultKey: ByteArray, vaultPublic: String, known: List<ListedWrap>,
                     putWraps: suspend (List<Wrap>) -> Unit): Pair<Int, Int>

    /** Whether this phone does not read some item or entry of [wraps], or cannot tell. */
    suspend fun someUnread(ownId: String, wraps: List<Wrap>): Boolean
}

/**
 * What a new Vault key takes over from the old one: each wrap the old key opens, wrapped again for the new one
 * at the revision it had, so a stale one stays stale; and the ones it does not open, which reach nothing under
 * any key.
 */
fun rewrap(known: List<ListedWrap>, userId: String, oldKey: ByteArray, publicKey: ByteArray): OldWraps {
    val wraps = mutableListOf<Wrap>()
    val unopened = mutableListOf<WrapRef>()
    for (one in known) {
        val bound = EntrySeal.Bound(userId, one.ref)
        val item = one.target == "item"
        val key = try { if (item) VaultCrypto.unwrap(one.wrapped, one.ref, oldKey) else EntrySeal.unwrapKey(one.wrapped, bound, oldKey) }
            catch (_: Exception) { unopened += WrapRef(one.target, one.ref, one.revision); continue }
        try {
            val wrapped = if (item) VaultCrypto.wrap(key, one.ref, publicKey) else EntrySeal.wrapKey(key, bound, publicKey)
            wraps += Wrap(one.target, one.ref, one.revision, wrapped)
        } finally { key.fill(0) }
    }
    return OldWraps(wraps, unopened)
}

/**
 * Keeps the Vault key's reach whole on a phone that holds it (MEP-1017), as Desktop's
 * `electron/mexerica/vault-password/sync.ts`. It trusts the devices the Vault key endorses, takes into
 * this phone the items and entries it reads only through the Vault key, and wraps for the Vault key
 * what this phone reads and the Vault key does not reach yet. The same item or entry key is wrapped
 * again; nothing is decrypted beyond its key, except an entry this phone seals again for itself.
 */
class VaultPasswordSync(
    private val routes: SyncRoutes,
    /** `deviceId\tfingerprint` for each device compared on this phone. */
    private val trusted: () -> Set<String>,
    private val trust: (print: String, deviceId: String) -> Unit,
) : VaultReach {

    /** Trusts here each enrolled phone the Vault key endorses, by the id and key the device list shows. */
    override suspend fun trustEndorsed(record: PasswordRecord, vaultKey: ByteArray, userId: String, ownId: String): Int {
        val listed = routes.devices()
        // A list naming a device twice is not one this phone trusts anything from.
        if (listed.map { it.id }.toSet().size != listed.size) throw VaultPassword.Refused(VaultPassword.Reason.MISMATCH)
        val known = trusted()
        var added = 0
        for (endorsement in record.endorsements) {
            val device = listed.firstOrNull { it.id == endorsement.deviceId && it.enrolled } ?: continue
            if (device.id == ownId || device.computer == true) continue
            val print = VaultTrust.printOf(device.publicKey)
            if ("${device.id}\t$print" in known) continue
            if (!VaultPasswordCrypto.endorsementMatches(vaultKey, endorsement.mac, userId, device.id, device.publicKey)) continue
            trust(print, device.id)
            added++
        }
        return added
    }

    override suspend fun heal(userId: String, own: Own, vaultKey: ByteArray, vaultPublic: String, known: List<ListedWrap>,
                              putWraps: suspend (List<Wrap>) -> Unit): Pair<Int, Int> {
        val index = known.associateBy { "${it.target}:${it.ref}" }
        val vault = VaultCrypto.fromB64(vaultPublic)
        val (fromItems, itemsHealed) = items(own, vaultKey, vault, index)
        val (fromEntries, entriesHealed) = entries(userId, own, vaultKey, vault, index)
        val wraps = fromItems + fromEntries
        if (wraps.isNotEmpty()) putWraps(wraps)
        return (itemsHealed + entriesHealed) to wraps.size
    }

    override suspend fun someUnread(ownId: String, wraps: List<Wrap>): Boolean {
        val items = routes.items().filter { ownId in it.deviceIds }.map { "item:${it.name}" }
        val entries = runCatching { routes.entries() }.getOrElse { if (it is CancellationException) throw it; emptyList() }
            .filter { entry -> entry.keys.any { it.deviceId == ownId } }.map { "entry:${it.id}" }
        val read = (items + entries).toSet()
        return wraps.any { "${it.target}:${it.ref}" !in read }
    }

    private suspend fun items(own: Own, vaultKey: ByteArray, vault: ByteArray, known: Map<String, ListedWrap>): Pair<List<Wrap>, Int> {
        val out = mutableListOf<Wrap>()
        var healed = 0
        val ownPublic = VaultCrypto.fromB64(own.publicKey)
        for (summary in routes.items()) {
            val name = summary.name
            val held = known["item:$name"]?.takeIf { !it.stale }
            val mine = own.deviceId in summary.deviceIds
            if (mine && held?.revision == summary.updatedAt) continue
            if (!mine && held == null) continue
            try {
                val item = routes.item(name)
                val ownKey = item.keys.firstOrNull { it.deviceId == own.deviceId }
                val itemKey = if (ownKey != null) VaultCrypto.unwrap(ownKey.wrapped, name, own.privateKey)
                    else VaultCrypto.unwrap(held!!.wrapped, name, vaultKey)
                try {
                    var revision = item.updatedAt
                    if (ownKey == null) {
                        val added = VaultKey(own.deviceId, VaultCrypto.wrap(itemKey, name, ownPublic))
                        routes.putItem(name, item.ciphertext, item.keys + added, item.updatedAt)
                        // Read back: the revision counts only while the item still carries the key just added.
                        val saved = routes.item(name)
                        if (saved.keys.none { it == added }) continue
                        revision = saved.updatedAt
                        healed++
                    }
                    out += Wrap("item", name, revision, VaultCrypto.wrap(itemKey, name, vault))
                } finally { itemKey.fill(0) }
            } catch (e: CancellationException) { throw e
            } catch (_: Exception) {
                // Changed or unreadable meanwhile: the next pass takes it again.
            }
        }
        return out to healed
    }

    private suspend fun entries(userId: String, own: Own, vaultKey: ByteArray, vault: ByteArray, known: Map<String, ListedWrap>): Pair<List<Wrap>, Int> {
        val out = mutableListOf<Wrap>()
        var healed = 0
        val listed = runCatching { routes.entries() }.getOrElse { if (it is CancellationException) throw it; emptyList() }
        val ownPublic = VaultCrypto.fromB64(own.publicKey)
        for (summary in listed) {
            // One a departed device held waits for a new key (rotateLeft), never this same one again.
            if (summary.rekey) continue
            val held = known["entry:${summary.id}"]?.takeIf { !it.stale }
            val ownKey = summary.keys.firstOrNull { it.deviceId == own.deviceId }
            if (if (ownKey != null) held?.revision == summary.revision.toString() else held == null) continue
            val bound = EntrySeal.Bound(userId, summary.id)
            try {
                if (ownKey != null) {
                    val key = EntrySeal.unwrapKey(ownKey.wrapped, bound, own.privateKey)
                    try { out += Wrap("entry", summary.id, summary.revision.toString(), EntrySeal.wrapKey(key, bound, vault)) }
                    finally { key.fill(0) }
                    continue
                }
                val entry = routes.entry(summary.id)
                if (entry.id != summary.id) continue
                val key = EntrySeal.unwrapKey(held!!.wrapped, bound, vaultKey)
                try {
                    val next = entry.revision + 1
                    val body = EntrySeal.openPart(key, "body", bound, entry.revision, entry.body)
                    val summaryPlain = EntrySeal.openPart(key, "summary", bound, entry.revision, entry.summary)
                    val file = runCatching {
                        Json.parseToJsonElement(body.decodeToString()).jsonObject["file"]?.jsonObject?.get("object")?.jsonPrimitive?.content
                    }.getOrNull()
                    val saved = routes.putEntry(
                        summary.id,
                        EntrySeal.sealPart(key, "summary", bound, next, summaryPlain),
                        EntrySeal.sealPart(key, "body", bound, next, body),
                        entry.keys + VaultKey(own.deviceId, EntrySeal.wrapKey(key, bound, ownPublic)),
                        entry.revision,
                        listOfNotNull(file),
                    )
                    body.fill(0); summaryPlain.fill(0)
                    healed++
                    out += Wrap("entry", summary.id, saved.toString(), EntrySeal.wrapKey(key, bound, vault))
                } finally { key.fill(0) }
            } catch (e: CancellationException) { throw e
            } catch (_: Exception) {
                // Changed or unreadable meanwhile: the next pass takes it again.
            }
        }
        return out to healed
    }
}
