// A queued WhatsApp media for an owner who picked Deepgram (MEP-944). Deepgram takes the file in the
// request itself, so it goes from the file the bot storage saved, never through the bridge, which
// would need the key. The step is saved before the send: one with an unknown outcome is never sent
// again. Without a saved file it fails clearly instead of going to another provider.
import { AppError } from '@/lib/errors'

import { deepgramTranscribe } from './deepgram'
import { sendStored } from './media-upload'
import { allowed } from './worker-deps'

import type { DeepgramText } from './deepgram'
import type { TranscriptionJob } from './jobs'
import type { OwnerKey, WorkerDeps } from './worker-deps'
import type {
  MessageMedia,
  TranscriptState,
  TranscriptTarget,
} from '@/mexerica/whatsapp/inbox-transcript'

export type DeepgramRun = {
  deps: WorkerDeps
  job: TranscriptionJob
  opened: { chat: string; waId: string }
  target: TranscriptTarget
  key: OwnerKey
  fence: number
  /** Ends the record, with the text when it is done. */
  end(state: TranscriptState, done?: DeepgramText): Promise<void>
  /** Called once the send may have begun, so the owner's key is the one that paid. */
  paid(revision: string): void
}

/** Runs the one step of a Deepgram record; errors after the send began end it as failed. */
export async function workDeepgram(run: DeepgramRun): Promise<void> {
  const { deps, job, opened, target, key, fence } = run
  const now = deps.now ?? (() => new Date())
  const media: MessageMedia = { type: job.type, seconds: job.seconds }

  if (job.attempts === 0) {
    await deps.write(target, media, { state: 'pending' }, { onlyIfAbsent: true, fence })
  }
  const source = await deps.stored?.(target, job.createdAt)

  if (source?.kind === 'wait') {
    await deps.queue.release(job, {}, new Date(now().getTime() + 10_000), now())

    return
  }
  if (source?.kind !== 'file') {
    deps.log?.('transcription.deepgram_needs_saved_media')

    return run.end('failed')
  }
  if (!(await deps.queue.checkpoint(job, { step: 'creating', keyRevision: key.revision }, now()))) {
    return
  }
  run.paid(key.revision)
  let revoked: TranscriptState = 'off'
  let outcome: DeepgramText | null

  try {
    outcome = await sendStored(
      source,
      async () => {
        const still = await allowed(
          deps,
          { ...job, step: 'creating', keyRevision: key.revision },
          opened,
        )

        if (!still.ok) revoked = still.state

        return still.ok
      },
      (body, signal) =>
        deepgramTranscribe(
          key.key,
          { size: source.file.size, contentType: source.file.contentType, body },
          signal,
          deps.upstream,
        ),
    )
  } catch (error) {
    deps.log?.(`transcription.deepgram_failed ${error instanceof AppError ? error.code : 'error'}`)

    return run.end('failed')
  }

  return outcome ? run.end('done', outcome) : run.end(revoked)
}
