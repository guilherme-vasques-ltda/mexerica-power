import {
  parseTranscript,
  readJsonUpTo,
  unknownVoiceFailure,
  VOICE_OFFLINE,
  voiceOriginIsSafe,
} from '../../src/mexerica/voice/contract.ts'
import { accountSignal, signedIn, stillCurrent } from '../account-request.ts'
import { AccountChangedError } from '../auth-session.ts'
import { buildAtlasError } from '../atlas/error.ts'
import { AI_CONSENT_VERSION } from '../auth/ai-consent.ts'
import { CLIENT_VERSION_HEADER, CLIENT_VERSION_VALUE } from '../client-version.ts'

import { INSECURE_SERVER, VOICE_ERRORS } from './voice-errors.ts'

import type { VoiceProvider } from '../../src/mexerica/voice/contract.ts'

type Recording = { filename: string; bytes: Uint8Array; contentType?: string }

/**
 * A dictation transcribed by the provider the person picked, with their own key on the server.
 * The recording goes to this server only, never to where it redirects, and is not kept.
 */
export async function transcribeWithProvider(
  userId: string,
  provider: VoiceProvider,
  file: Recording,
  prompt?: string,
): Promise<{ text: string; language: string | null }> {
  return dictate(userId, '/mexerica-voice/transcription', { provider }, file, prompt, true)
}

/**
 * The server's own dictation, sent like the person's: under the account that recorded it, with the
 * AI sharing notice, never to where it redirects. The server's own error message is kept, as the
 * Nuphos route reports it.
 */
export async function transcribeOnServer(
  userId: string,
  teamId: string,
  file: Recording,
  prompt?: string,
): Promise<{ text: string; language: string | null }> {
  return dictate(
    userId,
    `/teams/${encodeURIComponent(teamId)}/voice-transcriptions`,
    {},
    file,
    prompt,
    false,
  )
}

async function dictate(
  userId: string,
  path: string,
  fields: Record<string, string>,
  file: Recording,
  prompt: string | undefined,
  personal: boolean,
): Promise<{ text: string; language: string | null }> {
  const account = await signedIn()

  // The take was recorded under one account: it never goes out under another.
  if (!userId || account.userId !== userId) throw new AccountChangedError()
  if (personal && !voiceOriginIsSafe(account.api))
    throw buildAtlasError(INSECURE_SERVER, 'voice_insecure_server')
  const form = new FormData()

  for (const [key, value] of Object.entries(fields)) form.append(key, value)
  if (prompt) form.append('prompt', prompt)
  form.append(
    'file',
    new Blob([Uint8Array.from(file.bytes)], { type: file.contentType ?? 'audio/webm' }),
    file.filename,
  )
  let res: Response

  try {
    res = await fetch(`${account.api}${path}`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${account.token}`,
        [CLIENT_VERSION_HEADER]: CLIENT_VERSION_VALUE,
        'x-nuphos-ai-consent-version': AI_CONSENT_VERSION,
      },
      body: form,
      redirect: 'error',
      cache: 'no-store',
      signal: accountSignal(account, 90_000),
    })
  } catch {
    stillCurrent(account)
    throw buildAtlasError('Could not reach the server; try again', VOICE_OFFLINE)
  }
  stillCurrent(account)
  const answer = await readJsonUpTo(res)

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

  return transcript
}
