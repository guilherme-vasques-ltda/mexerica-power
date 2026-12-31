package ai.nuphos.android.mexerica.offline

import ai.nuphos.android.data.AtomicShareDraftWriter
import ai.nuphos.android.data.AttachmentTransfers
import ai.nuphos.android.data.Http
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.OwnedAttachmentFile
import ai.nuphos.android.model.ComposerAttachment
import ai.nuphos.android.session.LaunchConsent
import kotlinx.serialization.Serializable
import java.io.File
import java.util.concurrent.ConcurrentHashMap

/** A message's file, copied to this app's private folder. */
@Serializable
internal data class KeptFile(val id: String, val file: String, val name: String, val mime: String, val size: Long, val image: Boolean = false)

/** [Unconfirmed]: it may have arrived, and sending it again cannot run it twice. [Failed]: only its person sends it again. */
internal enum class KeptState { Waiting, Unconfirmed, Failed }

/** A message this device keeps until the server takes it. Its [id] is the same on every try, so the server runs it once. */
@Serializable
internal data class KeptSend(
    val id: String,
    val teamId: String,
    val sessionId: String,
    val text: String,
    /** The `/agent/chat` body, without the files and without `sendOnce`. */
    val body: JsonValue,
    val since: Long,
    val state: KeptState = KeptState.Waiting,
    /** This message starts its conversation. */
    val first: Boolean = false,
    /** The agent reads its files from a structured part instead of from words. */
    val structured: Boolean = false,
    val files: List<KeptFile> = emptyList(),
    /** The files' place on the server, to go on from the parts already there. */
    val transfer: AttachmentTransfers.Intent? = null,
) {
    companion object {
        /**
         * The turn a message starts: the same on every try, and never the message's own id. The server stores the
         * reply under the turn's id, and one id holds one message, so sharing it lost the reply.
         */
        fun turnId(messageId: String) = "$messageId-turn"
    }
}

/** One account's kept messages, the team it was last on, and what its server said it supports. */
@Serializable
internal data class Kept(
    val account: String,
    val team: String? = null,
    val support: OfflineSupport = OfflineSupport(),
    val sends: List<KeptSend> = emptyList(),
) {
    fun edit(id: String, change: (KeptSend) -> KeptSend) = copy(sends = sends.map { if (it.id == id) change(it) else it })
    fun without(id: String) = copy(sends = sends.filterNot { it.id == id })
}

/** What `/agent/mexerica-queue/capabilities` announces about messages sent later; all off on an older server. */
@Serializable
internal data class OfflineSupport(val sendOnce: Boolean = false, val resumeUploads: Boolean = false) {
    companion object {
        fun decode(data: String): OfflineSupport {
            val offline = JsonValue.parse(data)?.get("offlineSend") ?: return OfflineSupport()
            val known = (offline["version"]?.numberValue ?: 0.0) >= 1
            return OfflineSupport(known, known && offline["resumeUploads"]?.boolValue == true)
        }
    }
}

/** One folder per account under [root], which is never backed up: the messages and private copies of their files. */
internal class OfflineOutbox(private val root: File) {
    private val loaded = ConcurrentHashMap<String, Kept>()

    private fun folder(account: String) = File(root, LaunchConsent.fingerprint(account))
    private fun state(account: String) = File(folder(account), "state.json")
    fun files(account: String) = File(folder(account), "files")

    /** The record as last read or saved, without waiting for the disk. */
    fun latest(account: String): Kept? = loaded[account]

    @Synchronized fun read(account: String): Kept = loaded.getOrPut(account) {
        // The atomic writer publishes only state.json. A crash can leave the unpublished copy behind.
        File(folder(account), "state.next").takeIf { it.isFile }?.delete()
        val saved = state(account).takeIf { it.isFile }
        val kept = saved?.let { file ->
            runCatching { Http.json.decodeFromString<Kept>(file.readText()) }.getOrNull()?.takeIf { it.account == account }
                ?: null.also { file.renameTo(File(file.parentFile, "unreadable.json")) }
        }
        // A copy whose message never got saved belongs to nothing; an unreadable record's files stay beside it.
        if (saved == null || kept != null) sweep(account, kept?.sends.orEmpty())
        kept ?: Kept(account)
    }

    /** Saves what [change] makes of the account's record before anyone sees it. Only an account in use gets here. */
    @Synchronized fun update(account: String, change: (Kept) -> Kept): Kept {
        val before = read(account)
        File(folder(account), UNCLAIMED).delete()
        val next = change(before)
        if (next == before) return before
        folder(account).mkdirs()
        AtomicShareDraftWriter.replace(state(account), Http.json.encodeToString(Kept.serializer(), next).toByteArray())
        loaded[account] = next
        val held = next.sends.flatMap { it.files }.map { it.file }.toSet()
        before.sends.flatMap { it.files }.filter { it.file !in held }.forEach { File(files(account), it.file).delete() }
        return next
    }

    @Synchronized fun erase(account: String) {
        loaded.remove(account)
        folder(account).deleteRecursively()
    }

    /**
     * A refused session keeps its messages for the same account's next sign-in, which a deleted account
     * never has: they go once nobody was signed in to it for [UNCLAIMED_MS].
     */
    @Synchronized fun eraseUnclaimed(signedIn: List<String>, now: Long) {
        val claimed = signedIn.map { folder(it).name }.toSet()
        root.listFiles { file -> file.isDirectory }?.forEach { folder ->
            val mark = File(folder, UNCLAIMED)
            val since = runCatching { mark.readText().toLong() }.getOrNull()?.takeIf { it <= now }
            when {
                folder.name in claimed -> mark.delete()
                since == null -> runCatching { mark.writeText(now.toString()) }
                now - since >= UNCLAIMED_MS -> {
                    loaded.keys.removeAll { folder(it).name == folder.name }
                    folder.deleteRecursively()
                }
            }
        }
    }

    fun copy(account: String, attachments: List<ComposerAttachment>): List<KeptFile> {
        read(account) // The first read sweeps copies no message holds: it comes before this one.
        val copies = mutableListOf<KeptFile>()
        try {
            attachments.forEach { attachment ->
                val kind = attachment.kind
                val input = when (kind) {
                    is ComposerAttachment.Kind.Image -> kind.jpeg.inputStream()
                    is ComposerAttachment.Kind.File -> kind.bytes.inputStream()
                    is ComposerAttachment.Kind.RetainedFile -> kind.source.open()
                }
                val mime = when (kind) {
                    is ComposerAttachment.Kind.Image -> "image/jpeg"
                    is ComposerAttachment.Kind.File -> kind.mime
                    is ComposerAttachment.Kind.RetainedFile -> kind.mime
                }
                val copy = input.use { OwnedAttachmentFile.copy(files(account), it, AttachmentTransfers.MAX_FILE_BYTES) {} }
                copies += KeptFile(attachment.id, copy.file.name, attachment.name, mime, copy.size, attachment.isImage)
            }
            return copies
        } catch (failure: Throwable) {
            discard(account, copies)
            throw failure
        }
    }

    fun discard(account: String, copies: List<KeptFile>) = copies.forEach { File(files(account), it.file).delete() }

    fun attachments(account: String, send: KeptSend): List<ComposerAttachment> = send.files.map {
        ComposerAttachment(it.id, it.name, ComposerAttachment.Kind.RetainedFile(
            OwnedAttachmentFile.restore(File(files(account), it.file), it.size), it.mime, it.image))
    }

    private fun sweep(account: String, sends: List<KeptSend>) {
        val held = sends.flatMap { it.files }.map { it.file }.toSet()
        files(account).listFiles()?.filter { it.name !in held }?.forEach { it.delete() }
    }

    internal companion object {
        /** Since when nobody is signed in to the folder's account; using the account clears it. */
        private const val UNCLAIMED = "unclaimed"
        /** How long the messages of an account nobody is signed in to wait for its next sign-in. */
        const val UNCLAIMED_MS = 30 * 24 * 60 * 60 * 1000L
    }
}
