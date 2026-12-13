package ai.nuphos.android.mexerica.vaultcard

import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.VaultItemSummary
import ai.nuphos.android.data.VaultKey
import ai.nuphos.android.mexerica.privateroom.VaultDeviceRow
import ai.nuphos.android.mexerica.privateroom.parseLocalRuntimeId
import ai.nuphos.android.model.ChatPart
import ai.nuphos.android.vault.VaultCrypto

/**
 * Desktop's `vaultSecretModel.ts` (MEP-529): a single secret the agent asks for goes to the person's Vault,
 * never the chat. The server marks the card (`apps/backend/src/mexerica/vault-secret-card.ts`); without the
 * mark, from an older server, the file card stays.
 */
object VaultSecretModel {
    const val DESTINATION = "vault"

    private fun marked(value: JsonValue?) = value?.get("secretDestination")?.stringValue == DESTINATION

    /** A one-secret card the server marked for the Vault, on the call's result or an Inbox record's input. */
    fun savesToVault(part: ChatPart.Tool): Boolean {
        val request = part.secretRequest ?: return false
        return request.fields == null && (marked(part.input) || marked(part.output))
    }

    /** The reply once saved: it opens as every secret card's does, so all clients read it as saved. */
    fun savedReply(name: String) = ChatPart.Tool.SecretRequest.savedReply(name) + "the Vault"

    /** Where saving goes: the devices whose keys wrap the value, and the version it replaces (null for a new item). */
    data class Target(val devices: List<VaultDeviceRow>, val updatedAt: String?, val replaces: Boolean)

    /**
     * An item of that name keeps its enrolled devices and is replaced; a new one goes to the one enrolled
     * device linked to the computer the conversation runs on. Null when neither is known for sure.
     */
    fun target(devices: List<VaultDeviceRow>, items: List<VaultItemSummary>, name: String, runtimeId: String?): Target? {
        val enrolled = devices.filter { it.state == "enrolled" && it.publicKey.isNotEmpty() }
        items.firstOrNull { it.name == name }?.let { item ->
            val shared = enrolled.filter { it.id in item.deviceIds }
            return if (shared.isEmpty()) null else Target(shared, item.updatedAt, replaces = true)
        }
        val runtime = parseLocalRuntimeId(runtimeId) ?: return null
        val linked = enrolled.filter { it.computerUserId == runtime.userId && it.computerDeviceId == runtime.deviceId }
        return linked.singleOrNull()?.let { Target(listOf(it), null, replaces = false) }
    }

    /** The value sealed on this phone for [target]'s devices: only ciphertext and wrapped keys leave it. */
    fun seal(name: String, value: String, target: Target): Pair<String, List<VaultKey>> {
        val (ciphertext, wrapped) = VaultCrypto.sealFor(name, value.encodeToByteArray(),
            target.devices.associate { it.id to VaultCrypto.fromB64(it.publicKey) })
        return ciphertext to wrapped.map { VaultKey(it.key, it.value) }
    }
}
