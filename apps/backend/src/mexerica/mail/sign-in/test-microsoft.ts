// A small Microsoft for the tests: consent, tokens that replace each other, and one Outlook mailbox behind them.
import { createHash } from 'node:crypto'

import { GRAPH_API } from './outlook'

import type { GoogleFetch } from '../../google-calendar/google-http'
import type { createTestOutlook } from '../test-outlook'

const LOGIN = 'https://login.microsoftonline.com/common/oauth2/v2.0'
const GRAPH = 'https://graph.microsoft.com/'

const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status })

export function createTestMicrosoft(outlook: ReturnType<typeof createTestOutlook>) {
  const codes = new Map<string, { challenge: string; scopes: string[] }>()
  /** What each token may do, access and refresh alike. */
  const tokens = new Map<string, string[]>()
  const state = {
    /** Every address asked, in order. */
    urls: [] as string[],
    /** What each renewal asked to keep. */
    renewals: [] as string[],
    /** Allowed in the past: Microsoft puts these in every token. */
    before: [] as string[],
    /** What Microsoft or the organization leaves out. */
    withhold: [] as string[],
    failRenewal: undefined as string | undefined,
    refuseAccess: new Set<string>(),
    always401On: undefined as string | undefined,
    noMailbox: false,
  }
  let count = 0

  const issue = (asked: string[]) => {
    const scopes = [...new Set([...asked, ...state.before])].filter(
      (scope) => !state.withhold.includes(scope),
    )
    const [access, refresh] = [`ms-access-${++count}`, `ms-refresh-${count}`]

    tokens.set(access, scopes)
    tokens.set(refresh, scopes)

    return json(200, {
      token_type: 'Bearer',
      access_token: access,
      refresh_token: refresh,
      expires_in: 3600,
      scope: scopes.map((scope) => GRAPH + scope).join(' '),
    })
  }
  const named = (scope: string | null) =>
    (scope ?? '')
      .split(' ')
      .filter((each) => each.startsWith(GRAPH))
      .map((each) => each.slice(GRAPH.length))

  /** The person agrees in the browser; Microsoft sends them back with these. */
  const approve = (authorizeUrl: string) => {
    const query = new URL(authorizeUrl).searchParams
    const code = `ms-code-${++count}`

    codes.set(code, { challenge: query.get('code_challenge')!, scopes: named(query.get('scope')) })

    return { state: query.get('state')!, code }
  }

  async function token(form: URLSearchParams) {
    if (
      form.get('client_id') !== 'outlook-client' ||
      form.get('client_secret') !== 'outlook-secret'
    )
      return json(401, { error: 'invalid_client' })
    if (form.get('grant_type') === 'refresh_token') {
      state.renewals.push(form.get('scope') ?? '')
      await Bun.sleep(20)
      if (state.failRenewal === 'down') throw new Error('socket closed')
      if (state.failRenewal) return json(400, { error: state.failRenewal })

      return tokens.has(form.get('refresh_token')!)
        ? issue(named(form.get('scope')))
        : json(400, { error: 'invalid_grant' })
    }
    const given = codes.get(form.get('code')!)
    const challenge = createHash('sha256').update(form.get('code_verifier')!).digest('base64url')

    codes.delete(form.get('code')!)

    return given?.challenge === challenge
      ? issue(given.scopes)
      : json(400, { error: 'invalid_grant' })
  }

  const fetch: GoogleFetch = async (url, init) => {
    init.signal?.throwIfAborted()
    const { origin, pathname, searchParams } = new URL(url)
    const method = init.method ?? 'GET'
    const text = typeof init.body === 'string' ? init.body : undefined
    const headers = Object.fromEntries(new Headers(init.headers))

    state.urls.push(`${origin}${pathname}`)
    if (url === `${LOGIN}/token`) return token(new URLSearchParams(text))
    if (!url.startsWith(GRAPH_API)) throw new Error(`unexpected ${url}`)
    const bearer = headers.authorization!.replace('Bearer ', '')
    const scopes = tokens.get(bearer)
    const path = `${origin}${pathname}`.slice(GRAPH_API.length)

    if (!scopes || state.refuseAccess.has(bearer) || state.always401On === path)
      return json(401, { error: { code: 'InvalidAuthenticationToken' } })
    const whole = headers['content-type'] === 'text/plain'
    const body = text && !whole ? (JSON.parse(text) as Record<string, unknown>) : undefined
    const steps = (body?.requests as { method: string }[] | undefined) ?? [{ method }]
    const reads = steps.every((step) => step.method === 'GET')
    const needed =
      path === '/me'
        ? ['User.Read']
        : reads
          ? ['Mail.Read', 'Mail.ReadWrite']
          : path === '/me/sendMail' || path.endsWith('/send')
            ? ['Mail.Send']
            : ['Mail.ReadWrite']

    if (!needed.some((scope) => scopes.includes(scope)))
      return json(403, { error: { code: 'ErrorAccessDenied' } })
    if (state.noMailbox && path !== '/me')
      return json(404, { error: { code: 'MailboxNotEnabledForRESTAPI' } })
    const { status, data } = await outlook.respond({
      path,
      method,
      query: Object.fromEntries(searchParams),
      headers,
      ...(body ? { body } : {}),
      ...(whole ? { text } : {}),
    })

    return json(status, data)
  }

  return { state, approve, fetch, tokens: () => [...tokens.keys()] }
}
