package ai.nuphos.android.mexerica.vaultcard

import ai.nuphos.android.data.Http
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.VaultItemSummary
import ai.nuphos.android.mexerica.privateroom.VaultDeviceRow
import ai.nuphos.android.mexerica.vaulttrust.TrustStore
import ai.nuphos.android.mexerica.vaulttrust.VaultTrust
import ai.nuphos.android.vault.VaultDeviceId
import ai.nuphos.android.model.ChatPart
import ai.nuphos.android.model.InputRequest
import ai.nuphos.android.session.BotQuestion
import ai.nuphos.android.vault.VaultCrypto
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class VaultSecretModelTest {
    private fun ask(input: String, output: String? = null) = ChatPart.Tool(
        toolCallId = "ask",
        toolName = "request_user_decision",
        isDynamic = true,
        state = ChatPart.Tool.State.OutputAvailable,
        input = JsonValue.parse(input),
        output = output?.let { JsonValue.parse(it) },
    )

    private val single = """"category":"credential","secretName":"OPENAI_API_KEY","question":"For the release""""

    @Test fun theServersMarkOnTheResultOrTheInputSavesToTheVault() {
        assertTrue(VaultSecretModel.savesToVault(ask("{$single}", """{"requestId":"r","secretDestination":"vault"}""")))
        assertTrue(VaultSecretModel.savesToVault(ask("""{$single,"secretDestination":"vault"}""")))
    }

    @Test fun withoutTheMarkTheFileCardStays() {
        assertFalse(VaultSecretModel.savesToVault(ask("{$single}", """{"requestId":"r"}""")))
        assertFalse(VaultSecretModel.savesToVault(ask("{$single}")))
        assertFalse(VaultSecretModel.savesToVault(ask("""{$single,"secretDestination":"file"}""")))
        // The file card is still the one the old card draws: the request itself is unchanged.
        assertEquals("OPENAI_API_KEY", ask("{$single}").secretRequest?.name)
    }

    @Test fun aFormWithFieldsNeverSavesToTheVault() {
        val form = ask("""{"category":"credential","secretName":"CLINIC","question":"q","site":"www.clinic.example",
            "fields":[{"name":"NATIONAL_ID","label":"ID"}],"secretDestination":"vault"}""", """{"secretDestination":"vault"}""")
        assertTrue(form.secretRequest?.fields != null)
        assertFalse(VaultSecretModel.savesToVault(form))
    }

    @Test fun notASecretRequestIsNeverTheVaultCard() {
        assertFalse(VaultSecretModel.savesToVault(ask("""{"category":"approval","secretName":"KEY","secretDestination":"vault"}""")))
    }

    @Test fun theReplyOpensAsEverySecretCardsDoes() {
        assertEquals("🔒 OPENAI_API_KEY saved to the Vault", VaultSecretModel.savedReply("OPENAI_API_KEY"))
        assertTrue(VaultSecretModel.savedReply("K").startsWith(ChatPart.Tool.SecretRequest.savedReply("K")))
    }

    @Test fun anInboxRecordCarriesTheMarkToItsCard() {
        val marked = BotQuestion("s", "t", Http.json.decodeFromString<InputRequest>(
            """{"id":"q","category":"credential","question":"Paste it","secretName":"API_KEY","secretDestination":"vault"}"""))
        assertTrue(VaultSecretModel.savesToVault(marked.secretPart!!))
        val old = BotQuestion("s", "t", InputRequest("q", "credential", "Paste it", secretName = "API_KEY"))
        assertFalse(VaultSecretModel.savesToVault(old.secretPart!!))
    }

    private val key = VaultCrypto.b64(VaultCrypto.generateDeviceKey().publicKey)
    private fun device(id: String, state: String = "enrolled", user: String? = "u1", computer: String? = null) =
        VaultDeviceRow(id, "Computer $id", key, state, computerDeviceId = computer, computerUserId = computer?.let { user })
    private val runtime = "local_u1_dev-a_claude"

    @Test fun anExistingItemKeepsItsEnrolledDevicesAndIsReplaced() {
        val devices = listOf(device("a"), device("b"), device("c", state = "pending"))
        val items = listOf(VaultItemSummary("KEY", "2026-12-01T00:00:00Z", listOf("a", "c", "gone")))
        val target = VaultSecretModel.target(devices, items, "KEY", null)!!
        assertEquals(listOf("a"), target.devices.map { it.id })
        assertEquals("2026-12-01T00:00:00Z", target.updatedAt)
        assertTrue(target.replaces)
    }

    @Test fun anExistingItemWithNoEnrolledDeviceLeftHasNoTarget() {
        val items = listOf(VaultItemSummary("KEY", "t", listOf("c")))
        assertNull(VaultSecretModel.target(listOf(device("c", state = "pending", computer = "dev-a")), items, "KEY", runtime))
    }

    @Test fun aNewItemGoesToTheComputerTheConversationRunsOn() {
        val devices = listOf(device("phone"), device("a", computer = "dev-a"), device("b", computer = "dev-b"))
        val target = VaultSecretModel.target(devices, listOf(VaultItemSummary("OTHER", "t", listOf("b"))), "KEY", runtime)!!
        assertEquals(listOf("a"), target.devices.map { it.id })
        assertNull(target.updatedAt)
        assertFalse(target.replaces)
    }

    @Test fun anotherOwnersRuntimeHasNoTarget() {
        val devices = listOf(device("a", user = "u2", computer = "dev-a"))
        assertNull(VaultSecretModel.target(devices, emptyList(), "KEY", runtime))
    }

    @Test fun twoLinkedDevicesAreAmbiguous() {
        val devices = listOf(device("a", computer = "dev-a"), device("a2", computer = "dev-a"))
        assertNull(VaultSecretModel.target(devices, emptyList(), "KEY", runtime))
    }

    @Test fun aRuntimeThatIsNotLocalHasNoTarget() {
        val devices = listOf(device("a", computer = "dev-a"))
        assertNull(VaultSecretModel.target(devices, emptyList(), "KEY", "cloud_abc"))
        assertNull(VaultSecretModel.target(devices, emptyList(), "KEY", null))
    }

    @Test fun aPendingLinkedDeviceIsIgnored() {
        val devices = listOf(device("a", state = "pending", computer = "dev-a"))
        assertNull(VaultSecretModel.target(devices, emptyList(), "KEY", runtime))
    }

    @Test fun theValueIsSealedForTheTargetDevicesOnly() {
        val computer = VaultCrypto.generateDeviceKey()
        val row = VaultDeviceRow("a", "Mac", VaultCrypto.b64(computer.publicKey), "enrolled", "dev-a", "u1")
        val target = VaultSecretModel.target(listOf(row), emptyList(), "KEY", runtime)!!
        val (ciphertext, keys) = VaultSecretModel.seal("KEY", "sk-test-value", target)
        assertEquals(listOf("a"), keys.map { it.deviceId })
        assertFalse(ciphertext.contains("sk-test-value"))
        assertEquals("sk-test-value", VaultCrypto.openWith("KEY", ciphertext, keys[0].wrapped, computer.privateKey).decodeToString())
    }

    private class MemoryStore : TrustStore {
        override var trusted: Set<String> = emptySet()
        override var waiting: Set<String> = emptySet()
        override var bound: Set<String> = emptySet()
    }

    @Test fun theCardSealsOnlyForAComputerConfirmedOnThisPhone() {
        val phone = VaultCrypto.generateDeviceKey()
        val box = VaultCrypto.generateDeviceKey()
        val me = VaultDeviceId("phone", VaultCrypto.b64(phone.publicKey))
        val computer = VaultDeviceRow("box", "Mac", VaultCrypto.b64(box.publicKey), "enrolled", "dev1", "u1")
        val target = VaultSecretModel.target(listOf(computer), emptyList(), "TOKEN", "local_u1_dev1")!!
        val trust = VaultTrust(MemoryStore())

        // Not confirmed here, or this phone not in the Vault: nothing is sealed, and the computer waits for it.
        // Reading the card queues nothing (N9); a save does.
        assertNull(VaultSecretModel.confirmed(target, me, trust, "TOKEN", queue = false))
        assertEquals(emptyList<String>(), trust.takeWaiting("box"))
        assertNull(VaultSecretModel.confirmed(target, me, trust, "TOKEN", queue = true))
        assertEquals(listOf("item:TOKEN"), trust.takeWaiting("box"))
        trust.trust(VaultTrust.printOf(computer.publicKey), "box")
        assertNull(VaultSecretModel.confirmed(target, null, trust, "TOKEN", queue = true))

        // The server swaps the computer's key: the comparison made here no longer matches.
        val swapped = VaultSecretModel.target(listOf(computer.copy(publicKey = VaultCrypto.b64(VaultCrypto.generateDeviceKey().publicKey))),
            emptyList(), "TOKEN", "local_u1_dev1")!!
        assertNull(VaultSecretModel.confirmed(swapped, me, trust, "TOKEN", queue = true))
        // The same computer key under another id is not the computer compared here.
        val again = VaultSecretModel.target(listOf(computer.copy(id = "box-again")), emptyList(), "TOKEN", "local_u1_dev1")!!
        assertNull(VaultSecretModel.confirmed(again, me, trust, "TOKEN", queue = true))

        // The confirmed computer gets it, and only it opens the value.
        val usable = VaultSecretModel.confirmed(target, me, trust, "TOKEN", queue = true)!!
        val (ciphertext, keys) = VaultSecretModel.seal("TOKEN", "sk-fictional", usable)
        assertEquals(listOf("box"), keys.map { it.deviceId })
        assertEquals("sk-fictional", VaultCrypto.openWith("TOKEN", ciphertext, keys.single().wrapped, box.privateKey).decodeToString())
    }
}
