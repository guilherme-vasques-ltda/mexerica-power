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

/**
 * A dictation transcribed by the provider the person picked, with their own key on the server.
 * The recording goes to this server only, never to where it redirects, and is not kept.
 */
export async function transcribeWithProvider(
  userId: string,
  provider: VoiceProvider,
  file: { filename: string; bytes: Uint8Array; contentType?: string },
  prompt?: string,
): Promise<{ text: string; language: string | null }> {
  const account = await signedIn()

  // The take was recorded under one account: it never goes out under another.
  if (!userId || account.userId !== userId) throw new AccountChangedError()

  if (!voiceOriginIsSafe(account.api))
    throw buildAtlasError(INSECURE_SERVER, 'voice_insecure_server')
  const form = new FormData()

  form.append('provider', provider)
  if (prompt) form.append('prompt', prompt)
  form.append(
    'file',
    new Blob([Uint8Array.from(file.bytes)], { type: file.contentType ?? 'audio/webm' }),
    file.filename,
  )
  let res: Response

  try {
    res = await fetch(`${account.api}/mexerica-voice/transcription`, {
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
    const code = (answer as { error?: { code?: unknown } } | null)?.error?.code
    const known = typeof code === 'string' ? VOICE_ERRORS[code] : undefined

    throw known
      ? buildAtlasError(known, code as string)
      : buildAtlasError('Could not reach the server; try again', unknownVoiceFailure(res.status))
  }
  const transcript = parseTranscript(answer)

  if (!transcript)
    throw buildAtlasError('Could not reach the server; try again', 'voice_unreachable')

  return transcript
}
