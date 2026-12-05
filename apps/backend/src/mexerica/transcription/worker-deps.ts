// What the transcription worker needs, and the check it runs before each step that sends
// anything: whether the owner still wants this message sent, right now.
import { fileByteLimit } from './bridge-media'
import { checkpointJob, claimJob, finishJob, releaseJob } from './jobs'
import { transcribes } from './settings'

import type { TranscriptionJob } from './jobs'
import type { BotTranscriptionSettings } from './settings'
import type { MexericaTranscriptionSettings } from '@/config/mexerica-transcription'
import type { Upstream } from '@/mexerica/voice/keys'
import type { BridgeClient } from '@/mexerica/whatsapp/bridge-client'
import type {
  MessageMedia,
  TranscriptState,
  TranscriptTarget,
} from '@/mexerica/whatsapp/inbox-transcript'
import type { WhatsappNumber } from '@/mexerica/whatsapp/numbers'
import type { SessionSealKeys } from '@/mexerica/whatsapp/session-crypto'

export type JobQueue = {
  claim(now: Date, leaseMs: number): Promise<TranscriptionJob | null>
  checkpoint: typeof checkpointJob
  release: typeof releaseJob
  finish: typeof finishJob
}

export const mongoJobQueue: JobQueue = {
  claim: claimJob,
  checkpoint: checkpointJob,
  release: releaseJob,
  finish: finishJob,
}

export type OwnerKey = { key: string; revision: string }

export type WorkerDeps = {
  settings: () => MexericaTranscriptionSettings
  keys: () => SessionSealKeys
  numbers: { get(botId: string): Promise<WhatsappNumber | null> }
  botSettings(botId: string): Promise<BotTranscriptionSettings>
  /** The owner's own provider key, opened, with its revision; null when they saved none. */
  ownerKey(userId: string): Promise<OwnerKey | null>
  /** The bridge while it is linked; null otherwise. */
  bridge(): Pick<BridgeClient, 'request' | 'features'> | null
  target(botId: string, chat: string, waId: string): Promise<TranscriptTarget | null>
  write(
    target: TranscriptTarget,
    media: MessageMedia,
    transcript: { state: TranscriptState; language?: string | null; text?: string },
    options?: { onlyIfAbsent?: boolean },
  ): Promise<boolean>
  queue: JobQueue
  upstream?: Upstream
  now?: () => Date
  log?: (event: string) => void
}

export type Allowed = { ok: true; key: OwnerKey } | { ok: false; state: TranscriptState }

/**
 * Whether the owner still wants this message sent right now: transcription on, the message still
 * there, the same number attempt and owner, the kind on, the contact allowed, the file within
 * limits and the same key.
 */
export async function allowed(
  deps: WorkerDeps,
  job: TranscriptionJob,
  message: { chat: string; waId: string },
  sameKey?: OwnerKey,
): Promise<Allowed> {
  const settings = deps.settings()
  // Read again each time: the owner may have unmarked the contact or deleted the message.
  const target = await deps.target(job.botId, message.chat, message.waId)

  if (!target) return { ok: false, state: 'off' }
  const number = await deps.numbers.get(job.botId)
  const choice = await deps.botSettings(job.botId)
  const linked = number?.state === 'connected' || number?.state === 'reconnecting'
  const contact =
    choice.contacts === 'all' ||
    (target.marked && (number?.replyTo ?? []).includes(target.contactId.toHexString()))

  if (
    !settings.enabled ||
    settings.uploadHosts.length === 0 ||
    !linked ||
    number.generation !== job.generation ||
    number.ownerId !== job.ownerId ||
    !transcribes(choice, job.type) ||
    !contact
  ) {
    return { ok: false, state: 'off' }
  }
  if (job.seconds > settings.maxFileMinutes * 60 || job.bytes > fileByteLimit(settings)) {
    return { ok: false, state: 'too_long' }
  }
  const key = await deps.ownerKey(job.ownerId)
  // Past the first step, the record goes on only with the key that started it.
  const started = job.step === 'queued' ? sameKey?.revision : job.keyRevision

  if (!key || (job.step !== 'queued' && !job.keyRevision)) return { ok: false, state: 'off' }
  if (started !== undefined && key.revision !== started) return { ok: false, state: 'off' }

  return { ok: true, key }
}
