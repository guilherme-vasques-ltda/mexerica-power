// A record whose message is gone still owes what the provider billed: the minutes are settled
// from the provider's answer, without sending anything again and without keeping the text.
import { readTranscript } from './mamute'
import { isManaged, managedRevision } from './usage'

import type { TranscriptionJob } from './jobs'
import type { WorkerDeps } from './worker-deps'
import type { MexericaTranscriptionSettings } from '@/config/mexerica-transcription'

/** A transcript not ready by then is given up. */
export const MAX_WAIT_MS = 30 * 60_000

/**
 * What the provider billed a managed file whose message is gone: its seconds, undefined when
 * nothing was billed or it cannot be known with the operator's current key, or `later` while the
 * provider is still at it, so the record waits for the answer.
 */
export async function orphanBill(
  deps: Pick<WorkerDeps, 'upstream'>,
  job: TranscriptionJob,
  settings: MexericaTranscriptionSettings,
  now: Date,
): Promise<number | undefined | 'later'> {
  const key = settings.managedKey

  if (job.step !== 'transcribing' || !job.transcriptId || !isManaged(job.keyRevision)) return
  if (!key || managedRevision(key) !== job.keyRevision) return
  const state = await readTranscript(settings.apiUrl, key, job.transcriptId, deps.upstream)

  if (state.status === 'done') return state.seconds ?? job.seconds
  if (state.status === 'failed') return
  const since = job.transcriptAt ?? job.createdAt

  return now.getTime() - since.getTime() > MAX_WAIT_MS ? undefined : 'later'
}
