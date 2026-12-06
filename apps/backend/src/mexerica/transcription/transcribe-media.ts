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
import { accountDeletionRequested } from '@/mexerica/voice/key-store'

import { mongoTranscriptionKeyStore } from './key-store'
import { TRANSCRIPTION_KEY_PROVIDER } from './keys'
import { createTranscript, issuedUploadUrl, readTranscript, requestUpload } from './mamute'
import { refusedByProvider } from './mamute-translations'
import { reserveMinutes, settleMinutes } from './usage'

import type { MediaFile } from './media-source'
import type { MexericaTranscriptionSettings } from '@/config/mexerica-transcription'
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
  /** The person's own provider key, opened; null when they saved none. */
  ownerKey(userId: string): Promise<string | null>
  deletionPending(userId: string): Promise<boolean>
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
  ownerKey: async (userId) => {
    const stored = await mongoTranscriptionKeyStore().get(userId, TRANSCRIPTION_KEY_PROVIDER)

    return stored ? decryptLinearSecret(stored.secret) : null
  },
  deletionPending: accountDeletionRequested,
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
  const put = await upstream(issuedUploadUrl(upload, settings.uploadHosts).toString(), {
    method: 'PUT',
    body: await file.open(),
    headers: { 'Content-Length': String(file.size) },
    redirect: 'error',
    duplex: 'half',
    signal: AbortSignal.timeout(UPLOAD_MS),
  } as RequestInit)

  await put.body?.cancel().catch(() => undefined)
  if (!put.ok) throw new AppError(502, 'transcription_provider_unreachable', 'Upload failed')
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
): Promise<TranscribeResult> {
  const settings = deps.settings()
  const now = deps.now ?? (() => new Date())

  if (!settings.enabled || settings.uploadHosts.length === 0) return fail('transcription_off')
  if (file.contentType && !MEDIA.test(file.contentType)) return fail('transcription_media_invalid')
  if (file.size < 1) return fail('transcription_media_invalid')
  if (file.size > settings.maxFileBytes) return fail('transcription_file_too_large')
  if (await deps.deletionPending(userId)) return fail('account_deletion_pending')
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
  }
}
