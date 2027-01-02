// Signing in by email code or password, and the second factor, from the page.
import { postApi } from './api-call'
import { PAGE_CHALLENGE, PAGE_TOKEN } from './entry'
import { DATA_HEADERS, refusal } from './headers'
import { holdsToken } from './token-guard'

import type { ApiConfig } from './api-call'
import type { Entry } from './entry'
import type { Visitor } from '@/mexerica/web-client-channel'

/** Each sign-in of the API with the fields of the page's body that go with it. */
export const SIGN_INS: Record<string, string[]> = {
  '/auth/email/verify-code': ['email', 'code'],
  '/auth/password/sign-in': ['email', 'password'],
  '/auth/password/set': ['email', 'password', 'code'],
  // No `passkey`: its ceremony needs the Desktop.
  '/auth/mfa/verify': ['code'],
}

const BODY_LIMIT = 8192

export function createSignIn(config: ApiConfig, entry: Entry) {
  return async (request: Request, path: string, visitor: Visitor): Promise<Response> => {
    // A sign-in is a few short fields; nothing longer is read for someone not signed in.
    const length = Number(request.headers.get('content-length') ?? Number.NaN)

    if (Number.isNaN(length) || length > BODY_LIMIT)
      return refusal(413, 'payload_too_large', 'Too large')
    const given = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const body = Object.fromEntries(SIGN_INS[path]!.map((name) => [name, given?.[name]]))
    const second = path === '/auth/mfa/verify' ? await entry.pendingChallenge(request) : null

    if (path === '/auth/mfa/verify') {
      if (!second) return refusal(401, 'unauthorized', 'Sign in again')
      body.mfaToken = second.mfaToken
    }
    const before = second ? second.before : await entry.held(request)
    const answer = await postApi(config, request, visitor, path, body)

    if (answer instanceof Response) return answer
    const { status, data, retryAfter } = answer
    const headers = new Headers({ ...DATA_HEADERS, 'content-type': 'application/json' })

    if (retryAfter) headers.set('retry-after', retryAfter)
    const mfaToken = data?.error?.details?.mfaToken

    if (data?.error?.code === 'mfa_required' && typeof mfaToken === 'string') {
      await entry.challenge(headers, { mfaToken, before })
      data.error.details = { mfaToken: PAGE_CHALLENGE }
    } else if (status === 200 && typeof data?.token === 'string') {
      await entry.signIn(request, headers, data.token, before)
      await second?.done()
      data.token = PAGE_TOKEN
    }
    const text = JSON.stringify(data)

    if (holdsToken(text)) return refusal(502, 'bad_gateway', 'Try again in a moment')

    return new Response(text, { status, headers })
  }
}
