import {
  readJsonUpTo,
  readUpTo,
  speechAudioType,
  VOICE_PROVIDERS,
  voiceOriginIsSafe,
} from '../../src/mexerica/voice/contract.ts'
import {
  LIVE_CALL_PROVIDERS,
  parseRealtimeOptions,
} from '../../src/mexerica/voice/realtime-contract.ts'
import { accountSignal, signedIn, stillCurrent } from '../account-request.ts'
import { buildAtlasError } from '../atlas/error.ts'
import { AI_CONSENT_VERSION } from '../auth/ai-consent.ts'
import { CLIENT_VERSION_HEADER, CLIENT_VERSION_VALUE } from '../client-version.ts'

import { voiceChannels as keyAndSpeechChannels, voiceErrorFor, voiceRequest } from './voice.ts'
import { INSECURE_SERVER } from './voice-errors.ts'

import type { VoiceProvider } from '../../src/mexerica/voice/contract.ts'

const realtimePath = (provider: VoiceProvider, part: string) =>
  `/mexerica-voice/realtime/${encodeURIComponent(provider)}/${part}`

const providerOf = (value: unknown): VoiceProvider => {
  const provider = VOICE_PROVIDERS.find((entry) => entry === value)

  if (!provider || !LIVE_CALL_PROVIDERS.includes(provider)) {
    throw buildAtlasError('Voice is not available on this server', 'not_found')
  }

  return provider
}

const choiceText = (value: unknown) =>
  typeof value === 'string' && value.length > 0 && value.length <= 100 ? value : undefined

const languageText = (value: unknown) =>
  typeof value === 'string' && /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/u.test(value) ? value : 'en'

/** The most audio a voice preview may carry, the same as the server allows. */
const PREVIEW_MAX_BYTES = 2 * 1024 * 1024

/**
 * A short sample of a voice spoken by the picked live model, made on the server with the person's
 * key; played from memory.
 */
export async function previewLiveVoice(
  providerName: unknown,
  voice: unknown,
  language: unknown,
  model?: unknown,
) {
  const provider = providerOf(providerName)
  const account = await signedIn()

  if (!voiceOriginIsSafe(account.api))
    throw buildAtlasError(INSECURE_SERVER, 'voice_insecure_server')
  let res: Response

  try {
    res = await fetch(`${account.api}${realtimePath(provider, 'preview')}`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${account.token}`,
        'content-type': 'application/json',
        [CLIENT_VERSION_HEADER]: CLIENT_VERSION_VALUE,
        'x-nuphos-ai-consent-version': AI_CONSENT_VERSION,
      },
      body: JSON.stringify({
        model: choiceText(model),
        voice: choiceText(voice),
        language: languageText(language),
      }),
      redirect: 'error',
      cache: 'no-store',
      signal: accountSignal(account, 45_000),
    })
  } catch {
    stillCurrent(account)
    throw buildAtlasError('Could not reach the server; try again', 'voice_offline')
  }
  stillCurrent(account)
  if (!res.ok) throw voiceErrorFor(res.status, await readJsonUpTo(res))
  const type = speechAudioType(res.headers.get('content-type'))

  if (!type) {
    await res.body?.cancel().catch(() => undefined)
    throw buildAtlasError('Could not reach the server; try again', 'voice_unreachable')
  }

  return { type, audio: await readUpTo(res, PREVIEW_MAX_BYTES) }
}

export const liveCallChannels = {
  'mexerica:liveCallOptions': async (_e: unknown, provider: unknown) =>
    parseRealtimeOptions(await voiceRequest('GET', realtimePath(providerOf(provider), 'options'))),
  'mexerica:liveCallPreview': (
    _e: unknown,
    provider: unknown,
    voice: unknown,
    language: unknown,
    model?: unknown,
  ) => previewLiveVoice(provider, voice, language, model),
}

/** Every voice call the window makes: keys, read aloud and live voice options and previews. */
export const voiceChannels = { ...keyAndSpeechChannels, ...liveCallChannels }
