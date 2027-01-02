package ai.nuphos.android.mexerica.compose

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.io.File
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.security.KeyStore
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicReference
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/** Seals bytes under a key that never leaves the device. */
interface DraftCipher {
    fun seal(plain: ByteArray): ByteArray
    fun open(sealed: ByteArray): ByteArray
    fun forget()
}

/** AES-GCM with a key made in, and never read out of, the Android Keystore. The IV leads the bytes. */
class KeystoreDraftCipher(private val alias: String = "mexerica.composer-drafts.v1") : DraftCipher {
    private val store by lazy { KeyStore.getInstance(PROVIDER).apply { load(null) } }
    private var cached: SecretKey? = null

    private fun key(): SecretKey = cached ?: ((store.getKey(alias, null) as SecretKey?) ?: KeyGenerator
        .getInstance(KeyProperties.KEY_ALGORITHM_AES, PROVIDER).apply {
            init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build())
        }.generateKey()).also { cached = it }

    override fun seal(plain: ByteArray): ByteArray = Cipher.getInstance(TRANSFORMATION).run {
        init(Cipher.ENCRYPT_MODE, key())
        iv + doFinal(plain)
    }

    override fun open(sealed: ByteArray): ByteArray = Cipher.getInstance(TRANSFORMATION).run {
        init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, sealed, 0, IV))
        doFinal(sealed, IV, sealed.size - IV)
    }

    override fun forget() {
        cached = null
        store.deleteEntry(alias)
    }

    private companion object {
        const val PROVIDER = "AndroidKeyStore"
        const val TRANSFORMATION = "AES/GCM/NoPadding"
        const val IV = 12
    }
}

/**
 * Unsent composer text kept through a process death: one sealed file, in a folder no backup takes.
 * Writes happen off the main thread, the newest winning. Nothing here is ever logged.
 */
class KeptDrafts(
    private val directory: File,
    private val cipher: DraftCipher,
    private val writer: ExecutorService = Executors.newSingleThreadExecutor { Thread(it, "kept-drafts").apply { isDaemon = true } },
) {
    @Serializable
    data class Entry(val team: String, val session: String?, val text: String, val attached: Boolean, val lost: Boolean)

    @Serializable
    private data class Saved(val owner: String, val entries: List<Entry>)

    private val file = File(directory, "drafts.bin")
    private val newest = AtomicReference<Saved?>()

    /** What [owner] left. Another account's file, or one that no longer opens, is removed. */
    fun load(owner: String): List<Entry> = onWriter {
        if (!file.exists()) return@onWriter emptyList()
        val saved = runCatching { Json.decodeFromString<Saved>(cipher.open(file.readBytes()).decodeToString()) }.getOrNull()
        if (saved?.owner == owner) saved.entries else emptyList<Entry>().also { file.delete() }
    }

    fun save(owner: String, entries: List<Entry>) {
        newest.set(Saved(owner, entries))
        writer.execute { newest.getAndSet(null)?.let(::write) }
    }

    /** Done before returning: a sign-out leaves no file and no key behind. */
    fun erase() {
        newest.set(null)
        onWriter {
            file.delete()
            runCatching { cipher.forget() }
        }
    }

    /** Waits for what was asked to be written. */
    fun flush() = onWriter {}

    private fun <T> onWriter(work: () -> T): T = writer.submit(work).get()

    private fun write(saved: Saved) {
        if (saved.entries.isEmpty()) {
            file.delete()
            return
        }
        // A draft is a convenience: a device that cannot seal it keeps it in memory only.
        val written = runCatching {
            directory.mkdirs()
            val next = File(directory, "drafts.tmp")
            next.writeBytes(cipher.seal(Json.encodeToString(Saved.serializer(), saved).encodeToByteArray()))
            Files.move(next.toPath(), file.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
        }
        // Rather than bring back text that has since changed or been sent.
        if (written.isFailure) file.delete()
    }
}
