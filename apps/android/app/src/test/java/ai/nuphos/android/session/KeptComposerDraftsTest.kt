package ai.nuphos.android.session

import ai.nuphos.android.mexerica.compose.DraftCipher
import ai.nuphos.android.mexerica.compose.KeptDrafts
import java.io.File
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** Unsent text across a process death: a new store over the same folder and key is what a new process has. */
class KeptComposerDraftsTest {
    @get:Rule val folder = TemporaryFolder()

    /** Stands in for the Keystore, which only a device has. */
    private class Vault : DraftCipher {
        var key: SecretKey? = null
        private fun key() = key ?: KeyGenerator.getInstance("AES").apply { init(256) }.generateKey().also { key = it }
        override fun seal(plain: ByteArray): ByteArray = Cipher.getInstance("AES/GCM/NoPadding").run {
            init(Cipher.ENCRYPT_MODE, key()); iv + doFinal(plain)
        }
        override fun open(sealed: ByteArray): ByteArray = Cipher.getInstance("AES/GCM/NoPadding").run {
            init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, sealed, 0, 12)); doFinal(sealed, 12, sealed.size - 12)
        }
        override fun forget() { key = null }
    }

    private val vault = Vault()
    private val file get() = File(folder.root, "drafts.bin")
    private lateinit var kept: KeptDrafts

    private fun process(account: String? = "me"): ComposerDrafts {
        if (::kept.isInitialized) kept.flush()
        kept = KeptDrafts(folder.root, vault)
        return ComposerDrafts(kept).also { it.onIdentity(account) }
    }

    private fun ComposerDrafts.chat(id: String = "a", team: String = "t", account: String = "me") =
        bind(account, team, ComposerDrafts.Destination.Chat(id))!!

    @Test fun theTextComesBackEveryTimeInItsOwnConversation() {
        var store = process()
        for (round in 1..20) {
            store.chat().write("half written $round\n  ")
            store.bind("me", "t", ComposerDrafts.Destination.NewChat)!!.write("new $round")
            store = process()
            assertEquals("half written $round\n  ", store.chat().text)
            assertEquals("new $round", store.bind("me", "t", ComposerDrafts.Destination.NewChat)!!.text)
            assertEquals("", store.chat("b").text)
            assertEquals("", store.chat(team = "other").text)
        }
    }

    @Test fun anotherAccountNeverSeesItAndItDoesNotStayBehind() {
        process().chat().write("mine")
        val other = process("you")
        assertEquals("", other.chat(account = "you").text)
        assertFalse(file.exists())
        assertEquals("", process().chat().text)
    }

    @Test fun signingOutLeavesNoDraftAndNoKey() {
        val store = process()
        store.chat().write("private")
        store.clear()
        assertFalse(file.exists())
        assertNull(vault.key)
        assertEquals("", process().chat().text)
    }

    @Test fun switchingAccountsLeavesNoDraft() {
        val store = process()
        store.chat().write("private")
        store.onIdentity("you")
        kept.flush()
        assertFalse(file.exists())
        assertEquals("", process().chat().text)
    }

    @Test fun sendingOrErasingTheTextRemovesIt() {
        val store = process()
        store.chat().write("one")
        store.chat("b").write("two")
        store.chat().submitted(true, "one")
        assertEquals("", process().chat().text)
        val next = process()
        assertEquals("two", next.chat("b").text)
        next.chat("b").write("")
        kept.flush()
        assertFalse(file.exists())
    }

    @Test fun theFileIsSealedAndOneThatDoesNotOpenIsRemoved() {
        process().chat("session-id").write("a very secret sentence")
        kept.flush()
        val bytes = file.readBytes().toString(Charsets.ISO_8859_1)
        for (hidden in listOf("a very secret sentence", "session-id")) assertFalse(hidden in bytes)
        vault.key = null
        assertEquals("", process().chat("session-id").text)
        assertFalse(file.exists())
    }

    @Test fun onlyTheTextComesBackAndItSaysSo() {
        var store = process()
        store.chat().apply { write("see the file"); attached(true); assertFalse(lostAttachments) }
        store = process()
        assertEquals("see the file", store.chat().text)
        assertTrue(store.chat().lostAttachments)
        store.chat().write("see the file again")
        store = process()
        assertTrue("still unsaid after another close", store.chat().lostAttachments)
        store.chat().attached(true)
        assertFalse(store.chat().lostAttachments)
        store.chat().attached(false)
        assertFalse(process().chat().lostAttachments)
    }
}
