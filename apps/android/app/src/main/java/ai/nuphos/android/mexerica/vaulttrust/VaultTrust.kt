package ai.nuphos.android.mexerica.vaulttrust

import ai.nuphos.android.data.VaultApi
import ai.nuphos.android.data.VaultDevice
import ai.nuphos.android.data.VaultItem
import ai.nuphos.android.data.VaultKey
import ai.nuphos.android.mexerica.vaultentries.EntryClient
import ai.nuphos.android.vault.VaultCrypto
import ai.nuphos.android.vault.VaultDeviceId
import android.content.Context
import androidx.core.content.edit

/** The Vault routes a hand-over uses; [of] wires the real ones. */
class VaultRoutes(
    val devices: suspend () -> List<VaultDevice>,
    val item: suspend (String) -> VaultItem,
    val put: suspend (name: String, ciphertext: String, keys: List<VaultKey>, seen: String?) -> Unit,
) {
    companion object {
        fun of(api: VaultApi) = VaultRoutes({ api.devices() }, { api.item(it) }, { n, c, k, s -> api.put(n, c, k, s) })
    }
}

/** Where this phone keeps what it checked: fingerprints and, per device left out, what it missed. */
interface TrustStore {
    var trusted: Set<String>
    var waiting: Set<String>
    /** `deviceId\tfingerprint` for each comparison made here, so a removal drops what was compared. */
    var bound: Set<String>
}

class PrefsTrustStore(context: Context, userId: String) : TrustStore {
    private val prefs = context.getSharedPreferences("mexerica_vault_trust_$userId", Context.MODE_PRIVATE)
    override var trusted: Set<String>
        get() = prefs.getStringSet("trusted", emptySet()).orEmpty().toSet()
        set(value) { prefs.edit { putStringSet("trusted", value) } }
    override var waiting: Set<String>
        get() = prefs.getStringSet("waiting", emptySet()).orEmpty().toSet()
        set(value) { prefs.edit { putStringSet("waiting", value) } }
    override var bound: Set<String>
        get() = prefs.getStringSet("bound", emptySet()).orEmpty().toSet()
        set(value) { prefs.edit { putStringSet("bound", value) } }
}

/**
 * The Vault devices this phone checked itself (MEP-658, MEP-697), as Desktop's `electron/mexerica/vault-trust.ts`.
 * A new item key is wrapped only for this phone and the devices whose id and fingerprint the person compared
 * here, at approval or with "Confirm"; a device the server lists that nobody compared here, or a compared key
 * under another id, is left out, and gets what it missed once it is confirmed. A compared device that leaves
 * the vault is forgotten here.
 */
class VaultTrust(private val store: TrustStore) {
    class WrongOwnKey : Exception("The server lists this device with a key it does not hold.")

    fun isConfirmed(device: VaultDevice, me: VaultDeviceId) =
        device.id == me.deviceId || "${device.id}\t${printOf(device.publicKey)}" in store.bound

    fun trust(print: String, deviceId: String) {
        store.trusted = store.trusted + print
        store.bound = store.bound + "$deviceId\t$print"
    }

    /**
     * Forgets the compared devices a complete list of this vault ([listed], read whole) no longer has, and what
     * they waited for: removed on another device, they are not trusted if they come back. Only this phone's
     * record changes, never an item or entry. A list without this phone enrolled is not this vault's and
     * changes nothing; an offline device is still listed, so it keeps its trust.
     */
    fun forgetAbsent(listed: List<VaultDevice>, me: VaultDeviceId) {
        if (listed.none { it.id == me.deviceId && it.enrolled }) return
        val present = listed.map { it.id }.toSet()
        val (gone, kept) = store.bound.partition { it.substringBefore('\t').let { id -> id != me.deviceId && id !in present } }
        if (gone.isEmpty()) return
        val goneIds = gone.map { it.substringBefore('\t') }.toSet()
        val keptPrints = kept.map { it.substringAfter('\t') }.toSet()
        store.trusted = store.trusted.filter { it in keptPrints || gone.none { g -> g.substringAfter('\t') == it } }.toSet()
        store.bound = kept.toSet()
        store.waiting = store.waiting.filterNot { it.substringBefore('\t') in goneIds }.toSet()
    }

    /**
     * Removing [device] here takes back the trust in its key and what it was waiting for: listed again
     * later, it is not trusted until compared again. An offline device stays listed and keeps its trust.
     */
    fun untrust(device: VaultDevice) {
        val (compared, rest) = store.bound.partition { it.startsWith("${device.id}\t") }
        store.trusted = store.trusted - printOf(device.publicKey) - compared.map { it.substringAfter('\t') }.toSet()
        store.bound = rest.toSet()
        store.waiting = store.waiting.filterNot { it.startsWith("${device.id}\t") }.toSet()
    }

    /** Forgets every device compared here and what they waited for: the Vault they were in was started again (MEP-731). */
    fun forgetAll() {
        store.trusted = emptySet()
        store.bound = emptySet()
        store.waiting = emptySet()
    }

    /** The devices in [listed] a new key may go to, without queueing anything for the rest. */
    fun confirmedOnly(listed: List<VaultDevice>, me: VaultDeviceId): List<VaultDevice> {
        if (listed.any { it.id == me.deviceId && it.publicKey != me.publicKey }) throw WrongOwnKey()
        return listed.filter { isConfirmed(it, me) }
    }

    /** The devices in [listed] a new key for [ref] (`item:NAME` or `entry:ID`) may go to; the rest wait for it. */
    fun confirmedFor(listed: List<VaultDevice>, me: VaultDeviceId, ref: String): List<VaultDevice> {
        if (listed.any { it.id == me.deviceId && it.publicKey != me.publicKey }) throw WrongOwnKey()
        val (to, left) = listed.partition { isConfirmed(it, me) }
        if (left.isNotEmpty()) store.waiting = store.waiting + left.map { "${it.id}\t$ref" }
        return to
    }

    /** What [deviceId] missed, taken off the list. */
    fun takeWaiting(deviceId: String): List<String> {
        val (mine, rest) = store.waiting.partition { it.startsWith("$deviceId\t") }
        store.waiting = rest.toSet()
        return mine.map { it.substringAfter('\t') }
    }

    /**
     * Trusts [device] after the person compared [shown] on both screens, then hands it what it missed: an
     * item gets the same key wrapped for it, an entry is sealed again for it. Returns how many it got.
     */
    suspend fun confirm(
        device: VaultDevice, shown: String, me: VaultDeviceId, api: VaultRoutes, entries: EntryClient?, privateKey: suspend () -> ByteArray?,
    ): Int {
        val current = api.devices().firstOrNull { it.id == device.id }
        if (current == null || !current.enrolled || printOf(current.publicKey) != shown) throw KeyChanged()
        trust(shown, device.id)
        var handed = 0
        for (ref in takeWaiting(device.id)) {
            val name = ref.substringAfter(':')
            val done = runCatching {
                if (ref.startsWith("item:")) handItem(api, name, current, me, privateKey) else handEntry(entries, name, current.id)
            }.getOrDefault(false)
            if (done) handed++
        }
        return handed
    }

    class KeyChanged : Exception("That device’s key changed since you compared it. Nothing was confirmed.")

    private suspend fun handItem(api: VaultRoutes, name: String, to: VaultDevice, me: VaultDeviceId, privateKey: suspend () -> ByteArray?): Boolean {
        val item = api.item(name)
        if (item.keys.any { it.deviceId == to.id }) return false
        val mine = item.keys.firstOrNull { it.deviceId == me.deviceId } ?: return false
        val private = privateKey() ?: return false
        val key = try { VaultCrypto.unwrap(mine.wrapped, name, private) } finally { private.fill(0) }
        try {
            api.put(name, item.ciphertext, item.keys + VaultKey(to.id, VaultCrypto.wrap(key, name, VaultCrypto.fromB64(to.publicKey))), item.updatedAt)
        } finally { key.fill(0) }
        return true
    }

    private suspend fun handEntry(entries: EntryClient?, id: String, to: String): Boolean {
        val client = entries ?: return false
        val opened = client.read(id)
        if (to in opened.deviceIds) return false
        client.save(opened.entry, id, opened.revision, opened.deviceIds + to)
        return true
    }

    companion object {
        fun printOf(publicKey: String) = VaultCrypto.fingerprint(VaultCrypto.fromB64(publicKey))
    }
}
