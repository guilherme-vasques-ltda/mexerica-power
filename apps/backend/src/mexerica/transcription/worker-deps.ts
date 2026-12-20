// What the transcription worker needs, and the check it runs before each step that sends
// anything: whether the owner still wants this message sent, right now.
import { fileByteLimit } from './bridge-media'
import { checkpointJob, claimJob, finishJob, releaseJob } from './jobs'
import { DEFAULT_TRANSCRIPTION_PREFERENCE, providerFor } from './preferences'
import { transcribes } from './settings'
import {
  isManaged,
  managedRevision,
  releaseStaleHolds,
  reserveMinutes,
  settleMinutes,
} from './usage'

import type { TranscriptionJob } from './jobs'
import type { StoredMediaSource } from './media-upload'
import type { BotChoice } from './bot-settings'
import type { TranscriptionPreference, TranscriptionProvider } from './preferences'
import type { MexericaTranscriptionSettings } from '@/config/mexerica-transcription'
import type { ProviderUse } from '@/mexerica/metering/sources'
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
  claim: typeof claimJob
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

export type MinuteBook = {
  reserve: typeof reserveMinutes
  settle: typeof settleMinutes
  releaseStale: typeof releaseStaleHolds
}

export const mongoMinuteBook: MinuteBook = {
  reserve: reserveMinutes,
  settle: settleMinutes,
  releaseStale: releaseStaleHolds,
}

export type WorkerDeps = {
  settings: () => MexericaTranscriptionSettings
  keys: () => SessionSealKeys
  numbers: { get(botId: string): Promise<WhatsappNumber | null> }
  choice(botId: string): Promise<BotChoice>
  /** The owner's own key for a provider (Mamute when unnamed), opened; null when they saved none. */
  ownerKey(userId: string, provider?: TranscriptionProvider): Promise<OwnerKey | null>
  /** The owner's provider and sources; today's behaviour, Mamute with every source on, if unset. */
  preference?: (userId: string) => Promise<TranscriptionPreference>
  /** The bridge while it is linked; null otherwise. */
  bridge(): Pick<BridgeClient, 'request' | 'features'> | null
  target(botId: string, chat: string, waId: string): Promise<TranscriptTarget | null>
  write(
    target: TranscriptTarget,
    media: MessageMedia,
    transcript: { state: TranscriptState; language?: string | null; text?: string },
    options?: { onlyIfAbsent?: boolean; fence?: number },
  ): Promise<boolean>
  /**
   * Where a media the bot storage keeps is read from, given since when it was queued; null, or
   * missing, when the storage keeps none and the bridge sends it.
   */
  stored?: (target: TranscriptTarget, since: Date) => Promise<StoredMediaSource | null>
  queue: JobQueue
  /** The managed service's monthly minutes: held before a file is sent, settled when it ends. */
  usage: MinuteBook
  /** Keeps each ended file in the usage record; it never throws. */
  meter?: (use: ProviderUse) => Promise<void>
  upstream?: Upstream
  now?: () => Date
  log?: (event: string) => void
}

export type Allowed =
  | { ok: true; key: OwnerKey; provider: TranscriptionProvider }
  | { ok: false; state: TranscriptState }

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
  const { settings: choice, off } = await deps.choice(job.botId)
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
    // Let in under a choice that was turned off since: never sent, even if turned on again.
    (job.choiceRev ?? -1) < (off[job.type] ?? 0) ||
    !contact
  ) {
    return { ok: false, state: 'off' }
  }
  if (job.seconds > settings.maxFileMinutes * 60 || job.bytes > fileByteLimit(settings)) {
    return { ok: false, state: 'too_long' }
  }
  const preference = (await deps.preference?.(job.ownerId)) ?? DEFAULT_TRANSCRIPTION_PREFERENCE
  const picked = providerFor(preference, 'whatsapp')

  if (!picked.ok && picked.code === 'transcription_source_off') return { ok: false, state: 'off' }
  // Past the first step, the record goes on only with the key that started it.
  const started = job.step === 'queued' ? sameKey?.revision : job.keyRevision

  // A provider the operator no longer offers, or Deepgram without the owner's own key, fails
  // clearly: the media never goes to another provider than the one picked.
  if (!picked.ok || picked.provider === 'deepgram') {
    const own = picked.ok ? await deps.ownerKey(job.ownerId, 'deepgram') : null

    if (!own) {
      deps.log?.(`transcription.${picked.ok ? 'transcription_key_missing' : picked.code}`)

      return { ok: false, state: 'failed' }
    }
    if (started !== undefined && own.revision !== started) return { ok: false, state: 'off' }

    return { ok: true, key: own, provider: 'deepgram' }
  }
  // The owner's own key pays first; without it, the operator's, where the operator offers it.
  const own = isManaged(started) ? null : await deps.ownerKey(job.ownerId)
  const managed = settings.managedKey
    ? { key: settings.managedKey, revision: managedRevision(settings.managedKey) }
    : null
  const key = isManaged(started) ? managed : (own ?? (started ? null : managed))

  if (!key || (job.step !== 'queued' && !job.keyRevision)) return { ok: false, state: 'off' }
  if (started !== undefined && key.revision !== started) return { ok: false, state: 'off' }

  return { ok: true, key, provider: 'mamute' }
}

/**
 * Ends a file's minutes: used only for a file the operator paid the provider for, else any hold
 * goes back. A file that reached the provider goes in the usage record, with whose key paid.
 */
export async function settleFile(
  deps: Pick<WorkerDeps, 'usage' | 'meter'>,
  job: TranscriptionJob,
  payer: string | undefined,
  billedSeconds: number | undefined,
  settings: MexericaTranscriptionSettings,
  at: Date,
  provider?: string,
): Promise<void> {
  const managed = isManaged(payer)

  await deps.usage.settle(
    job,
    managed && billedSeconds !== undefined ? billedSeconds : null,
    settings,
    at,
  )
  if (!payer) return
  await deps.meter?.({
    requestId: job._id,
    payerUserId: job.ownerId,
    keySource: managed ? 'ours' : 'own',
    units: { seconds: billedSeconds ?? 0 },
    ok: billedSeconds !== undefined,
    at,
    context: { teamId: job.teamId, botId: job.botId },
    ...(provider ? { provider } : {}),
  })
}
