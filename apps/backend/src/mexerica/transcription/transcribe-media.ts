// The bot's transcription tool (MEP-191 T8), on the WhatsApp path's client and minutes: the bot's
// owner pays, with their own key first, else the operator's. A managed file holds the longest file's
// minutes before anything is sent and is charged only what the provider confirmed; an outcome that
// cannot be known (a timeout, a lost answer, a done without its length) gives the hold back and
// charges nothing.
import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { decryptLinearSecret } from '@/lib/byos/secrets'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'
import { meterTranscription } from '@/mexerica/metering/sources'
import { accountDeletionRequested } from '@/mexerica/voice/key-store'

import { mongoTranscriptionKeyStore } from './key-store'
import { deepgramTranscribe } from './deepgram'
import { TRANSCRIPTION_KEY_PROVIDER } from './keys'
import { createTranscript, readTranscript, requestUpload } from './mamute'
import { refusedByProvider } from './mamute-translations'
import { putMediaFile } from './media-upload'
import { DEFAULT_TRANSCRIPTION_PREFERENCE, preferenceOf, providerFor } from './preferences'
import { reserveMinutes, settleMinutes } from './usage'

import type { MediaFile } from './media-source'
import type { TranscriptionPreference, TranscriptionProvider } from './preferences'
import type { MexericaTranscriptionSettings } from '@/config/mexerica-transcription'
import type { ProviderUse, UsageContext } from '@/mexerica/metering/sources'
import type { Upstream } from '@/mexerica/voice/keys'

export type TranscribeResult =
  | {
      ok: true
      payment: 'personal' | 'managed'
      text: string
      language: string | null
      seconds: number | null
    }
  | { ok: false; code: string }

export type TranscribeDeps = {
  settings: () => MexericaTranscriptionSettings
  /** The person's own key for a provider (Mamute when unnamed), opened; null when they saved none. */
  ownerKey(userId: string, provider?: TranscriptionProvider): Promise<string | null>
  /** The person's provider and sources; Mamute with every source on when unset. */
  preference?: (userId: string) => Promise<TranscriptionPreference>
  deletionPending(userId: string): Promise<boolean>
  /** Keeps the call in the usage record; it never throws. */
  meter?: (use: ProviderUse) => Promise<void>
  upstream?: Upstream
  now?: () => Date
  sleep?: (ms: number) => Promise<void>
}

/** With the upload, within the sweep's 10 minutes: a hold is never given back while awaited. */
const WAIT_MS = 6 * 60_000
const UPLOAD_MS = 3 * 60_000
const FIRST_POLL_MS = 2_000
const MAX_POLL_MS = 15_000
const MEDIA = /^(?:audio\/|video\/|application\/octet-stream)/i

export const defaultTranscribeDeps = (): TranscribeDeps => ({
  settings: () => config.mexericaTranscription,
  ownerKey: async (userId, provider = TRANSCRIPTION_KEY_PROVIDER) => {
    const stored = await mongoTranscriptionKeyStore().get(userId, provider)

    return stored ? decryptLinearSecret(stored.secret) : null
  },
  deletionPending: accountDeletionRequested,
  preference: preferenceOf,
  meter: meterTranscription,
})

const fail = (code: string): TranscribeResult => ({ ok: false, code })
const codeOf = (error: unknown) =>
  error instanceof AppError ? error.code : 'transcription_provider_unreachable'

/**
 * Sends the file and waits for its text. Once the transcript may exist, `end.unknown` stays set
 * until the provider says how it ended; a refusal of the request itself is known.
 */
async function run(
  key: string,
  file: MediaFile,
  settings: MexericaTranscriptionSettings,
  deps: TranscribeDeps,
  end: { unknown: boolean },
) {
  const upstream = deps.upstream ?? fetch
  const now = deps.now ?? (() => new Date())
  const sleep = deps.sleep ?? ((ms: number) => new Promise((done) => setTimeout(done, ms)))
  const upload = await requestUpload(settings.apiUrl, key, settings.uploadHosts, upstream)

  await putMediaFile(
    upstream,
    upload,
    settings.uploadHosts,
    { size: file.size, body: await file.open() },
    AbortSignal.timeout(UPLOAD_MS),
  )
  let state

  try {
    state = await createTranscript(settings.apiUrl, key, upload.uploadKey, upstream)
  } catch (error) {
    end.unknown = !refusedByProvider(error)
    throw error
  }
  end.unknown = true
  const deadline = now().getTime() + WAIT_MS
  let pause = FIRST_POLL_MS

  while (state.status === 'pending' && now().getTime() + pause <= deadline) {
    await sleep(pause)
    state = await readTranscript(settings.apiUrl, key, state.id, upstream)
    pause = Math.min(pause * 2, MAX_POLL_MS)
  }
  end.unknown = state.status === 'pending'

  return state
}

/** Transcribes `file` for the bot's owner `userId`, who pays. */
export async function transcribeMedia(
  userId: string,
  file: MediaFile,
  deps: TranscribeDeps = defaultTranscribeDeps(),
  context?: UsageContext,
): Promise<TranscribeResult> {
  const settings = deps.settings()
  const now = deps.now ?? (() => new Date())

  if (!settings.enabled || settings.uploadHosts.length === 0) return fail('transcription_off')
  if (file.contentType && !MEDIA.test(file.contentType)) return fail('transcription_media_invalid')
  if (file.size < 1) return fail('transcription_media_invalid')
  if (file.size > settings.maxFileBytes) return fail('transcription_file_too_large')
  if (await deps.deletionPending(userId)) return fail('account_deletion_pending')
  const choice = providerFor(
    (await deps.preference?.(userId)) ?? DEFAULT_TRANSCRIPTION_PREFERENCE,
    'files',
  )

  if (!choice.ok) return fail(choice.code)
  if (choice.provider === 'deepgram') return withDeepgram(userId, file, deps, context)
  const own = await deps.ownerKey(userId)
  const key = own ?? settings.managedKey

  if (!key) return fail('transcription_off')
  const payment = own ? 'personal' : 'managed'
  const hold = own
    ? null
    : {
        _id: `tool:${randomUUID()}`,
        ownerId: userId,
        seconds: settings.maxFileMinutes * 60,
        createdAt: now(),
      }

  if (hold && !(await reserveMinutes(hold, settings, now()))) {
    return fail(
      (await deps.deletionPending(userId))
        ? 'account_deletion_pending'
        : 'transcription_quota_exceeded',
    )
  }
  const end = { unknown: false }
  let billed: number | null = null

  try {
    const state = await run(key, file, settings, deps, end)

    if (state.status === 'done') {
      end.unknown = state.seconds === null
      billed = state.seconds

      return {
        ok: true,
        payment,
        text: state.text,
        language: state.language,
        seconds: state.seconds,
      }
    }
    if (state.status === 'failed') {
      return fail(
        state.reason === 'insufficient_balance'
          ? 'transcription_no_balance'
          : 'transcription_failed',
      )
    }

    return fail('transcription_timeout')
  } catch (error) {
    return fail(codeOf(error))
  } finally {
    if (hold && end.unknown) {
      logEvent('warn', 'mexerica.transcription.tool_unknown_outcome', { heldSeconds: hold.seconds })
    }
    if (hold) await settleMinutes(hold, billed, settings, now())
    await deps.meter?.({
      requestId: hold?._id ?? `tool:${randomUUID()}`,
      payerUserId: userId,
      keySource: own ? 'own' : 'ours',
      units: { seconds: billed ?? 0 },
      ok: billed !== null,
      at: now(),
      context,
    })
  }
}

/** Deepgram, on the person's own key only: without it, a clear error and nothing sent elsewhere. */
async function withDeepgram(
  userId: string,
  file: MediaFile,
  deps: TranscribeDeps,
  context?: UsageContext,
): Promise<TranscribeResult> {
  const key = await deps.ownerKey(userId, 'deepgram')

  if (!key) return fail('transcription_key_missing')
  let billed: number | null = null

  try {
    const body = await file.open()
    const done = await deepgramTranscribe(
      key,
      { size: file.size, contentType: file.contentType, body },
      AbortSignal.timeout(UPLOAD_MS + WAIT_MS),
      deps.upstream,
    )

    billed = done.seconds

    return { ok: true, payment: 'personal', ...done }
  } catch (error) {
    return fail(codeOf(error))
  } finally {
    await deps.meter?.({
      requestId: `tool:${randomUUID()}`,
      payerUserId: userId,
      keySource: 'own',
      provider: 'deepgram',
      units: { seconds: billed ?? 0 },
      ok: billed !== null,
      at: (deps.now ?? (() => new Date()))(),
      context,
    })
  }
}
