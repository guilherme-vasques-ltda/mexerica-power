// Google, Apple and the organization's provider, through the flow the apps use: this server
// registers the sign-in with the API and tells the page where to go, and the browser comes back with a
// one-time code that only this server, holding the verifier, can redeem.
import { createHash } from 'node:crypto'

import { postApi } from './api-call'
import { clearCookie, cookie, readCookie } from './cookies'
import { isFromThisPage } from './guard'
import { DATA_HEADERS, refusal } from './headers'
import { newId } from './seal'
import { StoreUnavailable } from './store'

import type { ApiConfig } from './api-call'
import type { Entry } from './entry'
import type { Store } from './store'
import type { WebServerConfig } from '@/config/web'
import type { Visitor } from '@/mexerica/web-client-channel'

export const OAUTH_COOKIE = '__Host-mexerica-oauth'
export const RETURN_PATH = '/api/web-auth/callback'
const SECONDS = 600
const PROVIDERS = new Set(['google', 'apple', 'oidc'])
/** Refusals the page has words of its own for; anything else is only "it failed". */
const TOLD = new Set(['account_exists', 'disposable_email'])

type Attempt = { state: string; verifier: string; handle: string; before: string | null }
type Deps = {
  config: ApiConfig & Pick<WebServerConfig, 'origin' | 'apiPublicUrl'>
  store: Store
  entry: Entry
}

/** The page again, at an address with nothing of the sign-in in it. */
function toPage(outcome: string | null, headers = new Headers()) {
  for (const [name, value] of Object.entries(DATA_HEADERS)) headers.set(name, value)
  headers.set('location', outcome ? `/?web-signin=${outcome}` : '/')
  headers.append('set-cookie', clearCookie(OAUTH_COOKIE))

  return new Response(null, { status: 303, headers })
}

export function createSocial({ config, store, entry }: Deps) {
  async function start(request: Request, url: URL, visitor: Visitor) {
    const provider = url.searchParams.get('provider') ?? ''

    // The page's own script asks; no address, opened or loaded, starts a sign-in.
    if (!isFromThisPage(request, config.origin))
      return refusal(403, 'forbidden_origin', 'This request did not come from Mexerica')
    if (!PROVIDERS.has(provider)) return refusal(404, 'not_found', 'Not found')
    const [id, state, verifier] = [newId(), newId(), newId()]
    const before = await entry.held(request)
    const answer = await postApi(config, request, visitor, '/auth/native/session', {
      redirectUri: `${config.origin}${RETURN_PATH}`,
      codeChallenge: createHash('sha256').update(verifier).digest('base64url'),
      codeChallengeMethod: 'S256',
      clientState: state,
    })

    if (answer instanceof Response) return answer
    const handle = (answer.data as { handle?: unknown } | null)?.handle

    if (typeof handle !== 'string') return refusal(502, 'sign_in_failed', 'Try again in a moment')
    await store.put(
      'oauth',
      id,
      { state, verifier, handle, before } satisfies Attempt,
      SECONDS * 1000,
    )
    const next = new URL(`${config.apiPublicUrl}/auth/social/${provider}/start`)

    next.search = new URLSearchParams({ handle, confirm_link: '1' }).toString()

    return new Response(JSON.stringify({ location: next.href }), {
      headers: {
        ...DATA_HEADERS,
        'content-type': 'application/json',
        // Lax: the way back is a navigation from the provider's side.
        'set-cookie': cookie(OAUTH_COOKIE, id, SECONDS, 'Lax'),
      },
    })
  }

  async function back(request: Request, url: URL, visitor: Visitor) {
    const id = readCookie(request, OAUTH_COOKIE)
    const state = url.searchParams.get('state')
    const seen = id ? await store.read<Attempt>('oauth', id) : null

    // Without the cookie of the same sign-in nothing is redeemed, repeated or written down.
    if (!seen || state !== seen.state) return toPage('failed')
    // Of two returns at the same moment, one gets the attempt.
    const attempt = await store.take<Attempt>('oauth', id!)

    if (!attempt) return toPage('failed')
    const code = url.searchParams.get('code')
    const error = url.searchParams.get('error')

    if (error || !code) return toPage(error && TOLD.has(error) ? error : 'failed')
    const answer = await postApi(config, request, visitor, '/auth/native/session/redeem', {
      handle: attempt.handle,
      codeVerifier: attempt.verifier,
      code,
    })

    if (answer instanceof Response) return toPage('unavailable')
    const headers = new Headers()
    const mfaToken = answer.data?.error?.details?.mfaToken

    if (answer.data?.error?.code === 'mfa_required' && typeof mfaToken === 'string') {
      await entry.challenge(headers, { mfaToken, before: attempt.before })

      return toPage('mfa', headers)
    }
    if (answer.status !== 200 || typeof answer.data?.token !== 'string') return toPage('failed')
    await entry.signIn(request, headers, answer.data.token, attempt.before)

    return toPage(null, headers)
  }

  const steps: Partial<Record<string, typeof back>> = {
    [`GET ${RETURN_PATH}`]: back,
    'POST /api/web-auth/start': start,
  }

  return async (request: Request, url: URL, visitor: Visitor): Promise<Response> => {
    const step = steps[`${request.method} ${url.pathname}`]

    if (!step) return refusal(404, 'not_found', 'Not found')
    try {
      return await step(request, url, visitor)
    } catch (error) {
      if (step === start) throw error

      // A navigation: the person must land on a page, not on a line of JSON.
      return toPage(error instanceof StoreUnavailable ? 'unavailable' : 'failed')
    }
  }
}
