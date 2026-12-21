import {
  dictationReserveProvider,
  RESERVE_HEADER,
  reserveRevision,
} from '../../shared/mexerica/voice/voice-reserve.ts'
import {
  readJsonUpTo,
  unknownVoiceFailure,
  VOICE_OFFLINE,
  voiceOriginIsSafe,
} from '../../src/mexerica/voice/contract.ts'
import { voiceModelId } from '../../shared/mexerica/voice/model-catalog.ts'
import { parseTranscript } from '../../src/mexerica/voice/transcript.ts'
import { accountSignal, signedIn, stillCurrent } from '../account-request.ts'
import { buildAtlasError } from '../atlas/error.ts'
import { AI_CONSENT_VERSION } from '../auth/ai-consent.ts'
import { AccountChangedError } from '../auth-session.ts'
import { CLIENT_VERSION_HEADER, CLIENT_VERSION_VALUE } from '../client-version.ts'
import { accountOf } from '../main/account-leave-core.ts'

import { requireMuseDictationVersion } from './muse-dictation-consent.ts'
import { INSECURE_SERVER, VOICE_ERRORS } from './voice-errors.ts'

import type { VoiceModelProvider } from '../../shared/mexerica/voice/model-catalog.ts'

type Recording = { filename: string; bytes: Uint8Array; contentType?: string; seconds?: number }
const GROK_MAX_RECORDING_BYTES = 25 * 1024 * 1024

/** Whole seconds, at least one, or nothing for a length the window did not measure. */
const takeSeconds = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value > 0
    ? String(Math.max(1, Math.round(value)))
    : undefined

/**
 * A dictation transcribed by the provider the person picked, with their own key on the server.
 * The recording goes to this server only, never to where it redirects, and is not kept.
 */
export async function transcribeWithProvider(
  account: string,
  provider: VoiceModelProvider,
  file: Recording,
  prompt?: string,
  reserve?: unknown,
  stop?: AbortSignal,
  language?: unknown,
  model?: unknown,
): Promise<{ text: string; language: string | null; reserveUsed?: true }> {
  if (model !== undefined && !voiceModelId(model))
    throw buildAtlasError(VOICE_ERRORS.voice_choice_invalid, 'voice_choice_invalid')
  if (provider === 'xai' && file.bytes.byteLength > GROK_MAX_RECORDING_BYTES)
    throw buildAtlasError(VOICE_ERRORS.recording_too_large, 'recording_too_large')
  const seconds = takeSeconds(file.seconds)
  const revision =
    model === undefined && dictationReserveProvider(provider) && reserveRevision(reserve)
  const hints =
    (provider === 'google' || provider === 'xai' || provider === 'meta') &&
    typeof language === 'string'

  return dictate(
    account,
    '/mexerica-voice/transcription',
    {
      ...(model === undefined ? { provider } : { catalogProvider: provider, model }),
      ...(seconds && { seconds }),
      ...(revision && { reserveVersion: '1', reserveRevision: revision }),
      ...(hints && { hintsVersion: '1' }),
      ...(hints &&
        (language === 'pt-BR' || language === 'pt-PT') && {
          languageHint: language,
        }),
    },
    file,
    prompt,
    true,
    stop,
  )
}

/**
 * The server's own dictation, sent like the person's: under the account that recorded it, with the
 * AI sharing notice, never to where it redirects. The server's own error message is kept, as the
 * Nuphos route reports it.
 */
export async function transcribeOnServer(
  account: string,
  teamId: string,
  file: Recording,
  prompt?: string,
  stop?: AbortSignal,
): Promise<{ text: string; language: string | null; reserveUsed?: true }> {
  return dictate(
    account,
    `/teams/${encodeURIComponent(teamId)}/voice-transcriptions`,
    {},
    file,
    prompt,
    false,
    stop,
  )
}

/**
 * Dictation on a server where voice is not safe to send (plain HTTP): Nuphos' own request, unchanged,
 * but only while `account` is still the one signed in, so a take never goes out under another.
 */
export async function transcribeAsNuphos<T>(account: string, send: () => Promise<T>): Promise<T> {
  if (accountOf(await signedIn()) !== account) throw new AccountChangedError()

  return send()
}

async function dictate(
  account: string,
  path: string,
  fields: Record<string, string>,
  file: Recording,
  prompt: string | undefined,
  personal: boolean,
  stop?: AbortSignal,
): Promise<{ text: string; language: string | null; reserveUsed?: true }> {
  const current = await signedIn()

  // The take was recorded under one account, user and server: it never goes out under another.
  if (accountOf(current) !== account) throw new AccountChangedError()
  if (!voiceOriginIsSafe(current.api))
    throw buildAtlasError(INSECURE_SERVER, 'voice_insecure_server')
  const museVersion =
    (fields.catalogProvider ?? fields.provider) === 'meta'
      ? await requireMuseDictationVersion(current)
      : undefined

  stop?.throwIfAborted()
  stillCurrent(current)
  const form = new FormData()

  for (const [key, value] of Object.entries(fields)) form.append(key, value)
  if (museVersion !== undefined) form.append('museTermsVersion', String(museVersion))
  if (prompt) form.append('prompt', prompt)
  form.append(
    'file',
    new Blob([Uint8Array.from(file.bytes)], { type: file.contentType ?? 'audio/webm' }),
    file.filename,
  )
  let res: Response

  try {
    res = await fetch(`${current.api}${path}`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${current.token}`,
        [CLIENT_VERSION_HEADER]: CLIENT_VERSION_VALUE,
        'x-mexerica-ai-consent-version': AI_CONSENT_VERSION,
        'x-nuphos-ai-consent-version': AI_CONSENT_VERSION,
      },
      body: form,
      redirect: 'error',
      cache: 'no-store',
      signal: stop
        ? AbortSignal.any([accountSignal(current, 90_000), stop])
        : accountSignal(current, 90_000),
    })
  } catch {
    stillCurrent(current)
    stop?.throwIfAborted()
    throw buildAtlasError('Could not reach the server; try again', VOICE_OFFLINE)
  }
  stillCurrent(current)
  const answer = await readJsonUpTo(res)

  stillCurrent(current)
  stop?.throwIfAborted()
  if (!res.ok) {
    const error = (answer as { error?: { code?: unknown; message?: unknown } } | null)?.error
    const code = typeof error?.code === 'string' ? error.code : undefined
    const known = code
      ? (VOICE_ERRORS[code] ??
        (personal || typeof error?.message !== 'string' ? undefined : error.message))
      : undefined

    throw known && code
      ? buildAtlasError(known, code)
      : buildAtlasError('Could not reach the server; try again', unknownVoiceFailure(res.status))
  }
  const transcript = parseTranscript(answer)

  if (!transcript)
    throw buildAtlasError('Could not reach the server; try again', 'voice_unreachable')

  return {
    ...transcript,
    ...(fields.reserveVersion === '1' &&
      res.headers.get(RESERVE_HEADER) === 'used' && { reserveUsed: true as const }),
  }
}

/**
 * The account a take is recorded under, `<user>@<server>`, checked again when it is sent, and
 * whether its server is safe for voice: on plain HTTP dictation stays the Nuphos request as it was.
 */
export async function dictationAccount(): Promise<{ account: string; safe: boolean } | null> {
  const current = await signedIn()
  const account = accountOf(current)

  return account ? { account, safe: voiceOriginIsSafe(current.api) } : null
}
