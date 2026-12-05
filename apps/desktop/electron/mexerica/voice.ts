import {
  capabilitiesFromResponse,
  offerForOrigin,
  parseVoiceKey,
  isVoiceKeyOwnerRequest,
  parseVoiceKeys,
  VOICE_OFFLINE,
  unknownVoiceFailure,
  voiceOriginIsSafe,
} from '../../src/mexerica/voice/contract.ts'
import { accountSignal, signedIn, stillCurrent } from '../account-request.ts'
import { buildAtlasError } from '../atlas/error.ts'
import { AI_CONSENT_VERSION } from '../auth/ai-consent.ts'
import { CLIENT_VERSION_HEADER, CLIENT_VERSION_VALUE } from '../client-version.ts'

import type { VoiceProvider } from '../../src/mexerica/voice/contract.ts'

/** Read by status, not by body, so a server without voice behind any proxy leaves it hidden. */
export async function readVoiceCapabilities() {
  const account = await signedIn()
  const res = await fetch(`${account.api}/mexerica-voice/capabilities`, {
    headers: {
      authorization: `Bearer ${account.token}`,
      [CLIENT_VERSION_HEADER]: CLIENT_VERSION_VALUE,
      'x-nuphos-ai-consent-version': AI_CONSENT_VERSION,
    },
    cache: 'no-store',
    signal: accountSignal(account, 15_000),
  })

  if (res.status === 403 || res.status === 404) {
    await res.body?.cancel().catch(() => undefined)
    stillCurrent(account)

    return null
  }
  const text = res.ok ? await res.text() : ''

  stillCurrent(account)

  return offerForOrigin(account.api, capabilitiesFromResponse(res.status, text))
}

const keyPath = (provider: VoiceProvider) => `/mexerica-voice/keys/${encodeURIComponent(provider)}`

const INSECURE_SERVER =
  'Voice needs a server with HTTPS. This server uses plain HTTP, so voice is off here to keep your keys and messages private.'

/** The only answers passed to the window; anything else from the server or a proxy is dropped,
 * since a body that echoed the request would carry the key. */
const VOICE_ERRORS: Record<string, string> = {
  ai_consent_required: 'Confirm your AI sharing choice before using voice',
  account_deletion_pending: 'This account is being deleted',
  not_found: 'Voice is not available on this server',
  voice_key_missing: 'No key saved for this provider',
  voice_key_invalid: 'The provider did not accept this key',
  voice_key_malformed: 'This does not look like an API key',
  voice_key_checks_limited: 'Too many key checks; try again later',
  voice_provider_limited: 'The provider is limiting requests; wait a few minutes and try again',
  voice_provider_unreachable: 'Could not reach the voice provider',
}

/**
 * One call to the voice routes: the AI sharing notice this build shows, no redirect, no retry.
 * Only a known error code reaches the window, never the body. Seeing and removing one's own keys
 * sends no notice: they need no AI sharing consent.
 */
async function voiceRequest(
  method: string,
  path: string,
  body?: unknown,
  expectStatus?: number,
): Promise<unknown> {
  const account = await signedIn()
  let res: Response

  if (body !== undefined && !voiceOriginIsSafe(account.api))
    throw buildAtlasError(INSECURE_SERVER, 'voice_insecure_server')
  try {
    res = await fetch(`${account.api}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${account.token}`,
        [CLIENT_VERSION_HEADER]: CLIENT_VERSION_VALUE,
        ...(isVoiceKeyOwnerRequest(method, path)
          ? {}
          : { 'x-nuphos-ai-consent-version': AI_CONSENT_VERSION }),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'error',
      cache: 'no-store',
      signal: accountSignal(account, 60_000),
    })
  } catch {
    stillCurrent(account)
    throw buildAtlasError('Could not reach the server; try again', VOICE_OFFLINE)
  }
  stillCurrent(account)
  const answer: unknown = await res.json().catch(() => null)

  // A proxy page answering 200 is not the server's answer: only the status it promises counts.
  if (res.ok && expectStatus !== undefined && res.status !== expectStatus)
    throw buildAtlasError('Could not reach the server; try again', 'voice_unreachable')
  if (!res.ok) {
    const code = (answer as { error?: { code?: unknown } } | null)?.error?.code
    const known = typeof code === 'string' ? VOICE_ERRORS[code] : undefined

    throw known
      ? buildAtlasError(known, code as string)
      : buildAtlasError('Could not reach the server; try again', unknownVoiceFailure(res.status))
  }

  return answer
}

/** The key goes to the server once, to be checked and sealed there; it never comes back. */
export const voiceKeys = {
  list: async () => parseVoiceKeys(await voiceRequest('GET', '/mexerica-voice/keys')),
  save: async (provider: VoiceProvider, key: string) =>
    parseVoiceKey(await voiceRequest('PUT', keyPath(provider), { key })),
  test: async (provider: VoiceProvider) =>
    parseVoiceKey(await voiceRequest('POST', `${keyPath(provider)}/test`)),
  remove: async (provider: VoiceProvider) => {
    await voiceRequest('DELETE', keyPath(provider), undefined, 204)
  },
}

/** The calls the Desktop window makes for voice; registered with the app's other channels. */
export const voiceChannels = {
  'mexerica:voiceCapabilities': () => readVoiceCapabilities(),
  'mexerica:voiceKeys': () => voiceKeys.list(),
  'mexerica:saveVoiceKey': (_e: unknown, provider: VoiceProvider, key: string) =>
    voiceKeys.save(provider, key),
  'mexerica:testVoiceKey': (_e: unknown, provider: VoiceProvider) => voiceKeys.test(provider),
  'mexerica:removeVoiceKey': (_e: unknown, provider: VoiceProvider) => voiceKeys.remove(provider),
}
