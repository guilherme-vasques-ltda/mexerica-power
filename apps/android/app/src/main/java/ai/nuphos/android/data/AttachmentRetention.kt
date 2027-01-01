// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.data

import ai.nuphos.android.model.Words
import ai.nuphos.android.R

import ai.nuphos.android.model.ComposerAttachment
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.util.concurrent.atomic.AtomicBoolean

/** The only deletable file is the app-created copy, never its selected source. */
class OwnedAttachmentFile private constructor(internal val file: File, val size: Long) {
    private val released = AtomicBoolean(false)
    val exists: Boolean get() = !released.get() && file.isFile
    internal fun open(): InputStream {
        if (!exists || file.length() != size) throw IOException(Words(R.string.fixed_attachment_unavailable_changed))
        return file.inputStream()
    }
    fun release() {
        if (released.compareAndSet(false, true)) file.delete()
    }

    internal companion object {
        fun restore(file: File, size: Long): OwnedAttachmentFile {
            require(size > 0 && file.isFile && file.length() == size && !java.nio.file.Files.isSymbolicLink(file.toPath()))
            return OwnedAttachmentFile(file, size)
        }

        fun copy(directory: File, input: InputStream, limit: Long, check: () -> Unit): OwnedAttachmentFile {
            require(limit > 0) { "Attachment batch exceeds its size limit." }
            require(directory.isDirectory || directory.mkdirs()) { Words(R.string.fixed_could_not_retain) }
            require(limit > 0) { Words(R.string.fixed_attachment_batch_limit) }
            require(directory.isDirectory || directory.mkdirs()) { "Could not retain the selected file." }
            val file = File.createTempFile("attachment-", ".upload", directory)
            try {
                var size = 0L
                file.outputStream().use { output ->
                    val buffer = ByteArray(8192)
                    while (true) {
                        check()
                        // Read one extra byte to reject oversize input before writing it.
                        val count = input.read(buffer, 0, minOf(buffer.size.toLong(), limit - size + 1).toInt())
                        if (count < 0) break
                        if (count == 0) continue
                        require(size + count <= limit) { Words(R.string.fixed_attachment_remaining_limit) }
                        output.write(buffer, 0, count)
                        size += count
                    }
                }
                require(size > 0) { Words(R.string.fixed_attachment_empty) }
                check()
                return OwnedAttachmentFile(file, size)
            } catch (failure: Throwable) {
                file.delete()
                throw failure
            }
        }
    }
}

/** The composer's copies of picked files, under `filesDir`. */
const val PICKED_ATTACHMENTS = "chat-attachments"

/**
 * Deletes every downloaded and picked attachment copy. Only an open screen knows its copies, so the ones
 * a killed process left are dropped when the next one starts.
 */
fun dropAttachmentCopies(cacheDir: File, filesDir: File) {
    cacheDir.listFiles { file -> file.isDirectory && file.name.startsWith("transfer-") }?.forEach { it.deleteRecursively() }
    File(filesDir, PICKED_ATTACHMENTS).deleteRecursively()
}

/** Validates selection metadata first, then retains each source with a bounded buffer. */
class AttachmentRetention(
    private val directory: File,
    private val maxFileBytes: Long = AttachmentTransfers.MAX_FILE_BYTES,
    private val maxTotalBytes: Long = AttachmentTransfers.MAX_TOTAL_BYTES,
) {
    data class Input(
        val name: String,
        val mime: String,
        val declaredSize: Long?,
        val isImage: Boolean = false,
        val open: () -> InputStream,
    )

    fun retain(
        existing: List<ComposerAttachment>,
        inputs: List<Input>,
        check: () -> Unit = {},
        prepareImage: ((Input, Long) -> ComposerAttachment)? = null,
    ): List<ComposerAttachment> {
        require(existing.size + inputs.size in 1..AttachmentTransfers.MAX_FILES) { Words(R.string.fixed_attachment_select_max) }
        require(existing.all { it.sizeBytes in 1..maxFileBytes }) { Words(R.string.fixed_attachment_file_limit) }
        var total = existing.sumOf { it.sizeBytes }
        require(total <= maxTotalBytes) { Words(R.string.fixed_attachment_batch_limit) }
        inputs.forEach { input ->
            require(input.name.trim().length in 1..512) { Words(R.string.fixed_filename_length) }
            input.declaredSize?.let { require(it in 1..maxFileBytes) { "The selected file is empty or exceeds the file size limit." } }
            require(input.name.trim().length in 1..512) { "Attachment filename must have 1 to 512 characters." }
            input.declaredSize?.let { require(it in 1..maxFileBytes) { Words(R.string.fixed_attachment_empty_or_large) } }
        }
        // Image output is the converted JPEG, so only document sizes are added here.
        val declaredDocuments = inputs.filter { !it.isImage }.sumOf { it.declaredSize ?: 0L }
        require(declaredDocuments <= maxTotalBytes - total) { Words(R.string.fixed_attachment_batch_limit) }
        val loaded = mutableListOf<ComposerAttachment>()
        try {
            for (input in inputs) {
                check()
                val remaining = minOf(maxFileBytes, maxTotalBytes - total)
                require(remaining > 0) { Words(R.string.fixed_attachment_batch_limit) }
                val attachment = if (input.isImage) {
                    requireNotNull(prepareImage) { "An image preparer is required." }(input, remaining)
                } else {
                    val source = input.open().use { OwnedAttachmentFile.copy(directory, it, remaining, check) }
                    ComposerAttachment(name = input.name, kind = ComposerAttachment.Kind.RetainedFile(source, input.mime))
                }
                loaded += attachment
                require(attachment.sizeBytes in 1..remaining) { Words(R.string.fixed_prepared_attachment_remaining) }
                total += attachment.sizeBytes
            }
            check()
            return loaded
        } catch (failure: Throwable) {
            loaded.forEach { it.releaseOwnedCopy() }
            throw failure
        }
    }
}
