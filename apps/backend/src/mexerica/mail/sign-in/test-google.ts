// A small Google for the tests: consent, tokens, revocation and one Gmail mailbox behind them.
import { createHash } from 'node:crypto'

import { GMAIL_API } from '../gmail-direct'

import type { GoogleFetch } from '../../google-calendar/google-http'
import type { createTestGmail } from '../test-gmail'

type Grant = { subject: string; scopes: string[]; live: boolean }

const json = (status: number, body: unknown) =>
  new Response(body === '' ? null : JSON.stringify(body), { status })

export function createTestGoogle(gmail: ReturnType<typeof createTestGmail>) {
  const codes = new Map<string, { challenge: string; scopes: string[]; subject: string }>()
  /** By token, access and refresh alike. */
  const grants = new Map<string, Grant>()
  const state = {
    subject: '',
    /** Every address asked, in order. */
    urls: [] as string[],
    renewals: 0,
    revoked: [] as string[],
    /** What the person unticks on Google's page. */
    untick: [] as string[],
    failRenewal: undefined as string | undefined,
    revokeDown: false,
    /** Refuses the access tokens given so far. */
    refuseAccess: new Set<string>(),
    always401On: undefined as string | undefined,
  }
  let count = 0

  const issue = (grant: Grant, refresh: boolean) => {
    const access = `access-${++count}`

    grants.set(access, grant)
    if (refresh) grants.set(`refresh-${count}`, grant)

    return json(200, {
      access_token: access,
      expires_in: 3600,
      scope: grant.scopes.join(' '),
      ...(refresh ? { refresh_token: `refresh-${count}` } : {}),
    })
  }

  /** The person agrees in the browser; Google sends them back with these. */
  const approve = (authorizeUrl: string) => {
    const query = new URL(authorizeUrl).searchParams
    const code = `code-${++count}`

    codes.set(code, {
      challenge: query.get('code_challenge')!,
      scopes: query
        .get('scope')!
        .split(' ')
        .filter((scope) => !state.untick.includes(scope)),
      subject: state.subject,
    })

    return { state: query.get('state')!, code }
  }

  const fetch: GoogleFetch = async (url, init) => {
    init.signal?.throwIfAborted()
    const { origin, pathname, searchParams } = new URL(url)
    const method = init.method ?? 'GET'
    const form = new URLSearchParams(typeof init.body === 'string' ? init.body : '')

    state.urls.push(`${origin}${pathname}`)
    if (url === 'https://oauth2.googleapis.com/token') {
      if (form.get('client_id') !== 'gmail-client') return json(401, { error: 'invalid_client' })
      if (form.get('grant_type') === 'refresh_token') {
        state.renewals++
        await Bun.sleep(20)
        if (state.failRenewal === 'down') throw new Error('socket closed')
        if (state.failRenewal) return json(400, { error: state.failRenewal })
        const grant = grants.get(form.get('refresh_token')!)

        return grant?.live ? issue(grant, false) : json(400, { error: 'invalid_grant' })
      }
      const given = codes.get(form.get('code')!)
      const challenge = createHash('sha256').update(form.get('code_verifier')!).digest('base64url')

      codes.delete(form.get('code')!)

      return given?.challenge === challenge
        ? issue({ subject: given.subject, scopes: given.scopes, live: true }, true)
        : json(400, { error: 'invalid_grant' })
    }
    if (url === 'https://oauth2.googleapis.com/revoke') {
      if (state.revokeDown) return json(503, {})
      const grant = grants.get(form.get('token')!)

      if (!grant?.live) return json(400, { error: 'invalid_token' })
      state.revoked.push(grant.subject)
      // One person's whole grant to the project ends, not just this token.
      for (const each of grants.values()) if (each.subject === grant.subject) each.live = false

      return json(200, {})
    }
    const token = new Headers(init.headers).get('authorization')!.replace('Bearer ', '')
    const grant = grants.get(token)

    if (!grant?.live || state.refuseAccess.has(token)) return json(401, {})
    if (url === 'https://openidconnect.googleapis.com/v1/userinfo')
      return json(200, { sub: grant.subject, email: gmail.state.address })
    if (!url.startsWith(GMAIL_API)) throw new Error(`unexpected ${url}`)
    const path = `${origin}${pathname}`.slice(GMAIL_API.length)

    if (state.always401On === path) return json(401, {})
    const has = (name: string) => grant.scopes.includes(`https://www.googleapis.com/auth/${name}`)
    const allowed =
      method === 'GET'
        ? has('gmail.readonly') || has('gmail.modify')
        : path === '/messages/send'
          ? has('gmail.send') || has('gmail.modify')
          : has('gmail.modify')

    if (!allowed) return json(403, { error: { errors: [{ reason: 'insufficientPermissions' }] } })
    const { fail } = gmail.state
    const failing = fail && path.endsWith(fail.on)

    if (failing && fail.status) return json(fail.status, {})
    const data = await gmail.answer({
      connected_account_id: '',
      user_id: '',
      endpoint: `${GMAIL_API}${path}`,
      method,
      ...(typeof init.body === 'string'
        ? { body: JSON.parse(init.body) as Record<string, unknown> }
        : {}),
      parameters: [...searchParams].map(([name, value]) => ({ name, value })),
    })

    if (failing && fail.lost) throw new Error('socket closed')

    return data === undefined ? json(404, {}) : json(data === '' ? 204 : 200, data)
  }

  return { state, approve, fetch, liveTokens: () => [...grants.keys()] }
}
