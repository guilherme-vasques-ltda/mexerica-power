import {
  isVoiceKeyOwnerRequest,
  readJsonUpTo,
  readUpTo,
  VOICE_ANSWER_MAX_BYTES,
  VOICE_OFFLINE,
  unknownVoiceFailure,
  voiceOriginIsSafe,
} from '../../src/mexerica/voice/contract.ts'
import { accountSignal, signedIn, stillCurrent } from '../account-request.ts'
import { buildAtlasError } from '../atlas/error.ts'
import { AI_CONSENT_VERSION } from '../auth/ai-consent.ts'
import { CLIENT_VERSION_HEADER, CLIENT_VERSION_VALUE } from '../client-version.ts'

import { INSECURE_SERVER, VOICE_ERRORS, voiceErrorCode } from './voice-errors.ts'

import type { SignedIn } from '../account-request.ts'

/** The headers of a voice request that needs the person's AI sharing consent. */
export const voiceHeaders = (account: Pick<SignedIn, 'token'>) => ({
  authorization: `Bearer ${account.token}`,
  [CLIENT_VERSION_HEADER]: CLIENT_VERSION_VALUE,
  'x-mexerica-ai-consent-version': AI_CONSENT_VERSION,
  'x-nuphos-ai-consent-version': AI_CONSENT_VERSION,
})

export function requireSafeVoice(account: Pick<SignedIn, 'api'>) {
  if (!voiceOriginIsSafe(account.api))
    throw buildAtlasError(INSECURE_SERVER, 'voice_insecure_server')
}

const speaking = new Map<string, AbortController>()

export async function speakFor<T>(requestId: string, play: (stop: AbortSignal) => Promise<T>) {
  const stop = new AbortController()

  speaking.set(requestId, stop)
  try {
    return await play(stop.signal)
  } finally {
    if (speaking.get(requestId) === stop) speaking.delete(requestId)
  }
}

export function stopSpeaking(requestId: string) {
  speaking.get(requestId)?.abort()
}

/** An offer read by status, not by body, so a server without it behind any proxy leaves it hidden. */
export async function readOffer(path: string) {
  const account = await signedIn()
  const res = await fetch(`${account.api}${path}`, {
    headers: {
      ...voiceHeaders(account),
    },
    cache: 'no-store',
    signal: accountSignal(account, 15_000),
  })

  if (res.status === 403 || res.status === 404) {
    await res.body?.cancel().catch(() => {})
    stillCurrent(account)

    return { api: account.api, status: res.status, text: '' }
  }
  const text = res.ok
    ? await readUpTo(res, VOICE_ANSWER_MAX_BYTES)
        .then((bytes) => new TextDecoder().decode(bytes))
        .catch(() => '')
    : ''

  stillCurrent(account)

  return { api: account.api, status: res.status, text }
}

/** The error a refused voice request shows: only a known code, never the body. */
export function voiceErrorFor(status: number, answer: unknown) {
  const code = voiceErrorCode(answer)

  return code && Object.hasOwn(VOICE_ERRORS, code)
    ? buildAtlasError(VOICE_ERRORS[code], code)
    : buildAtlasError('Could not reach the server; try again', unknownVoiceFailure(status))
}

/**
 * One call to the voice routes: the AI sharing notice this build shows, no redirect, no retry.
 * Only a known error code reaches the window, never the body. Seeing and removing one's own keys
 * sends no notice: they need no AI sharing consent. A caller may pin the account, so several
 * requests reach one server as one person, and may stop the request with its own signal.
 */
export async function voiceRequest(
  method: string,
  path: string,
  body?: unknown,
  expectStatus?: number,
  options: { account?: SignedIn; stop?: AbortSignal } = {},
): Promise<unknown> {
  const account = options.account ?? (await signedIn())
  const timeout = accountSignal(account, 60_000)
  let res: Response

  if (body !== undefined) requireSafeVoice(account)
  try {
    res = await fetch(`${account.api}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${account.token}`,
        [CLIENT_VERSION_HEADER]: CLIENT_VERSION_VALUE,
        ...(isVoiceKeyOwnerRequest(method, path)
          ? {}
          : {
              'x-mexerica-ai-consent-version': AI_CONSENT_VERSION,
              'x-nuphos-ai-consent-version': AI_CONSENT_VERSION,
            }),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'error',
      cache: 'no-store',
      signal: options.stop ? AbortSignal.any([timeout, options.stop]) : timeout,
    })
  } catch {
    stillCurrent(account)
    throw buildAtlasError('Could not reach the server; try again', VOICE_OFFLINE)
  }
  stillCurrent(account)
  const answer = await readJsonUpTo(res)

  // A proxy page answering 200 is not the server's answer: only the status it promises counts.
  if (res.ok && expectStatus !== undefined && res.status !== expectStatus)
    throw buildAtlasError('Could not reach the server; try again', 'voice_unreachable')
  if (!res.ok) throw voiceErrorFor(res.status, answer)

  return answer
}
