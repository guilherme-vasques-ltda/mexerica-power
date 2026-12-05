import {
  readJsonUpTo,
  readUpTo,
  speechAudioType,
  VOICE_PROVIDERS,
  voiceOriginIsSafe,
} from '../../src/mexerica/voice/contract.ts'
import {
  isSdp,
  LIVE_CALL_PROVIDERS,
  parseRealtimeOptions,
  parseRealtimeSession,
  SDP_MAX_CHARS,
} from '../../src/mexerica/voice/realtime-contract.ts'
import { accountSignal, signedIn, stillCurrent } from '../account-request.ts'
import { atlasErrorInfo, buildAtlasError } from '../atlas/error.ts'
import { AI_CONSENT_VERSION } from '../auth/ai-consent.ts'
import { CLIENT_VERSION_HEADER, CLIENT_VERSION_VALUE } from '../client-version.ts'

import {
  INSECURE_SERVER,
  voiceChannels as keyAndSpeechChannels,
  voiceErrorFor,
  voiceRequest,
} from './voice.ts'

import type { VoiceProvider } from '../../src/mexerica/voice/contract.ts'
import type {
  RealtimeChoice,
  RealtimeConnection,
} from '../../src/mexerica/voice/realtime-contract.ts'

/** Where each provider answers the call's session description; only OpenAI for now. */
const CALL_URLS: Partial<Record<VoiceProvider, string>> = {
  openai: 'https://api.openai.com/v1/realtime/calls',
}

const realtimePath = (provider: VoiceProvider, part: string) =>
  `/mexerica-voice/realtime/${encodeURIComponent(provider)}/${part}`

const providerOf = (value: unknown): VoiceProvider => {
  const provider = VOICE_PROVIDERS.find((entry) => entry === value)

  if (!provider || !LIVE_CALL_PROVIDERS.includes(provider) || !CALL_URLS[provider]) {
    throw buildAtlasError('Voice is not available on this server', 'not_found')
  }

  return provider
}

const choiceText = (value: unknown) =>
  typeof value === 'string' && value.length > 0 && value.length <= 100 ? value : undefined

const languageText = (value: unknown) =>
  typeof value === 'string' && /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/u.test(value) ? value : 'en'

const providerFailed = () =>
  buildAtlasError('Could not reach the voice provider', 'voice_provider_unreachable')

/** Reads the provider's answer up to the size a session description may have. */
async function answerText(res: Response): Promise<string> {
  const declared = Number(res.headers.get('content-length') ?? '')

  if (!res.body || (Number.isFinite(declared) && declared > SDP_MAX_CHARS)) {
    await res.body?.cancel().catch(() => undefined)
    throw providerFailed()
  }
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let text = ''

  for (;;) {
    const { done, value } = await reader.read()

    if (done) break
    text += decoder.decode(value, { stream: true })
    if (text.length > SDP_MAX_CHARS) {
      await reader.cancel().catch(() => undefined)
      throw providerFailed()
    }
  }

  return text + decoder.decode()
}

/**
 * Opens a live call: the server makes a short credential from the person's sealed key, and this
 * process hands the window's session description to the provider with it. The credential stays
 * here and is dropped at once; the window only gets the provider's answer, and the audio then
 * flows between the window and the provider.
 */
export async function connectLiveCall(
  providerName: unknown,
  choice: RealtimeChoice & { language?: string },
  offerSdp: unknown,
): Promise<RealtimeConnection> {
  const provider = providerOf(providerName)

  if (!isSdp(offerSdp)) throw providerFailed()
  const ask = (picked: boolean) =>
    voiceRequest('POST', realtimePath(provider, 'session'), {
      model: picked ? choiceText(choice.model) : undefined,
      voice: picked ? choiceText(choice.voice) : undefined,
      language: languageText(choice.language),
    })
  // A saved model or voice the account no longer has: once more with the server's own defaults.
  const session = parseRealtimeSession(
    await ask(true).catch((error: unknown) => {
      const { code } = atlasErrorInfo(error)

      if (code === 'voice_model_unavailable' || code === 'voice_voice_unavailable')
        return ask(false)
      throw error
    }),
  )
  const callUrl = CALL_URLS[provider]

  // The credential goes only to the provider that was asked for and that the server made it for.
  if (!callUrl || session.provider !== provider) throw providerFailed()
  let res: Response

  try {
    res = await fetch(callUrl, {
      method: 'POST',
      headers: { authorization: `Bearer ${session.secret}`, 'content-type': 'application/sdp' },
      body: offerSdp,
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
    })
  } catch {
    throw providerFailed()
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined)
    // The provider's own text may echo the credential: only the category goes on.
    if (res.status === 429) {
      throw buildAtlasError(
        'The provider is limiting requests; wait a few minutes and try again',
        'voice_provider_limited',
      )
    }
    throw providerFailed()
  }
  const answerSdp = await answerText(res)

  if (!isSdp(answerSdp)) throw providerFailed()

  return { answerSdp, model: session.model, voice: session.voice, limits: session.limits }
}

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
  'mexerica:liveCallConnect': (
    _e: unknown,
    provider: unknown,
    choice: RealtimeChoice & { language?: string },
    offerSdp: unknown,
  ) => connectLiveCall(provider, choice ?? {}, offerSdp),
  'mexerica:liveCallPreview': (
    _e: unknown,
    provider: unknown,
    voice: unknown,
    language: unknown,
    model?: unknown,
  ) => previewLiveVoice(provider, voice, language, model),
}

/** Every voice call the window makes: keys, read aloud and live calls. */
export const voiceChannels = { ...keyAndSpeechChannels, ...liveCallChannels }
