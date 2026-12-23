package ai.nuphos.android.mexerica.offline

import ai.nuphos.android.R
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.AttachmentTransfers
import ai.nuphos.android.data.Http
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.Words
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.serialization.Serializable
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody
import okio.BufferedSink
import okio.buffer
import okio.source
import java.io.IOException

@Serializable internal data class UploadParts(val contentType: String? = null, val parts: List<UploadPart>)
/** Without [uploadUrl] the store already holds the part. */
@Serializable internal data class UploadPart(val number: Int, val offset: Long, val size: Long, val uploadUrl: String? = null)

/**
 * [AttachmentTransfers.prepare] on a server that announces `resumeUploads`: it asks which parts of each
 * file the store still needs and sends only those, so a dropped connection costs one part and not the file.
 */
internal suspend fun AttachmentTransfers.resumeUpload(
    base: String, token: String, pending: AttachmentTransfers.Pending, onProgress: (AttachmentTransfers.Progress) -> Unit,
): AttachmentTransfers.Ready {
    var restarted = false
    var checks = 0
    while (true) {
        val intent = pending.intent?.takeIf { expiry(it.expiresAt) > now() } ?: open(base, token, pending, onProgress)
        try {
            for (file in intent.files) sendMissing("$base/${intent.groupId}/files/${file.id}/parts", token, pending,
                pending.payloads.single { it.path == file.relPath }, onProgress)
            pending.check()
            onProgress(AttachmentTransfers.Progress(AttachmentTransfers.Stage.Finalizing, filesSent = true))
            val view = view(transport.api("POST", "$base/${intent.groupId}/finalize", token))
            pending.check()
            if (validateView(view, intent, pending).size == pending.payloads.size && view.status == "ready") return ready(intent, pending, onProgress)
            if (++checks >= TRIES) throw notReady()
        } catch (gone: AgentChatApi.Conflict.Other) {
            if (gone.status !in setOf(404, 410) || restarted) throw gone
            restarted = true
            pending.intent = null
        }
    }
}

private const val TRIES = 3

private fun notReady() = AttachmentTransfers.Failure(Words(R.string.convtext_attachments_not_ready))

private suspend fun AttachmentTransfers.sendMissing(
    path: String, token: String, pending: AttachmentTransfers.Pending, payload: AttachmentTransfers.Payload,
    onProgress: (AttachmentTransfers.Progress) -> Unit,
) {
    var losses = 0
    while (true) {
        pending.check()
        // Links last 15 minutes: every round asks for fresh ones.
        val plan = Http.json.decodeFromString<UploadParts>(transport.api("POST", path, token))
        if (plan.parts.sumOf { it.size } != payload.size) throw notReady()
        var sent = plan.parts.filter { it.uploadUrl == null }.sumOf { it.size }
        fun report(written: Long) {
            pending.check()
            onProgress(AttachmentTransfers.Progress(AttachmentTransfers.Stage.Uploading, payload.id, written, payload.size))
        }
        report(sent)
        try {
            for (part in plan.parts) {
                val url = part.uploadUrl ?: continue
                if (!url.startsWith("https://")) throw notReady()
                transport.put(partRequest(url, plan.contentType, payload, part, pending::check) { report(sent + it) }, pending)
                sent += part.size
                losses = 0
            }
            return
        } catch (failure: Exception) {
            if (failure is CancellationException || (failure !is IOException && failure !is AttachmentTransfers.Failure)) throw failure
            pending.check()
            if (++losses >= TRIES) throw failure
            delay(1_000L * losses)
        }
    }
}

/** Exactly [part] of the file, with the content type its link was signed for. */
internal fun partRequest(url: String, contentType: String?, payload: AttachmentTransfers.Payload, part: UploadPart,
                         check: () -> Unit, progress: (Long) -> Unit): Request =
    Request.Builder().url(url).put(object : RequestBody() {
        override fun contentType() = contentType?.toMediaType()
        override fun contentLength() = part.size
        override fun writeTo(sink: BufferedSink) {
            val input = payload.source?.open() ?: requireNotNull(payload.bytes).inputStream()
            input.source().buffer().use { source ->
                source.skip(part.offset)
                var written = 0L
                while (written < part.size) {
                    val count = minOf(CHUNK, part.size - written)
                    try {
                        check()
                        sink.write(source, count)
                        written += count
                        progress(written)
                    } catch (cancelled: CancellationException) { throw IOException("Attachment upload cancelled", cancelled) }
                }
            }
        }
    }).build()

private const val CHUNK = 64 * 1024L
