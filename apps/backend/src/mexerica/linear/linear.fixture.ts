// A simulated Linear GraphQL API for tests: in memory, with fictitious data only.
import { LINEAR_API } from './api'

import type { LinearFetch } from './api'

export type FakeLinearAccount = {
  kind: 'key' | 'oauth'
  token: string
  viewerId: string
  name: string
  organizationId: string
  organizationName: string
  urlKey: string | null
  /** Answer this status to every authenticated call (e.g. 401 after revoking a key). */
  rejectStatus: number | null
  retryAfter: string | null
  emptyViewer: boolean
}

export type FakeLinearCall = {
  url: string
  method: string
  auth: string | null
  redirect: string | null
  query: string
  variables: Record<string, unknown>
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  })

export function fakeLinear() {
  const accounts: FakeLinearAccount[] = []
  const calls: FakeLinearCall[] = []
  let seq = 0
  let answer: Response | null = null
  let transportError = false

  const addAccount = (
    slug: string,
    options: {
      kind?: 'key' | 'oauth'
      name?: string
      organizationName?: string
      urlKey?: string | null
      token?: string
      viewerId?: string
      rejectStatus?: number | null
      retryAfter?: string | null
      emptyViewer?: boolean
    } = {},
  ): FakeLinearAccount => {
    const kind = options.kind ?? 'key'
    const token =
      options.token ??
      (kind === 'key'
        ? `lin_api_SINTETICO${slug}${String(++seq).padStart(8, '0')}`
        : `lin_oauth_SINTETICO_${slug}_${String(++seq)}`)
    const account: FakeLinearAccount = {
      kind,
      token,
      viewerId: options.viewerId ?? `user-${slug}`,
      name: options.name ?? `Pessoa ${slug}`,
      organizationId: `org-${slug}`,
      organizationName: options.organizationName ?? 'Organizacao Exemplo',
      urlKey: options.urlKey === undefined ? `exemplo-${slug}` : options.urlKey,
      rejectStatus: options.rejectStatus ?? null,
      retryAfter: options.retryAfter ?? null,
      emptyViewer: options.emptyViewer ?? false,
    }

    accounts.push(account)

    return account
  }

  const answerOnce = (response: Response) => {
    answer = response
  }

  const failTransport = (on = true) => {
    transportError = on
  }

  const fetchImpl: LinearFetch = async (url, init) => {
    if (transportError) throw new Error('transport unavailable')
    const parsed = new URL(url)
    const auth = new Headers(init.headers).get('authorization')
    const body = typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : {}
    const payload = body as { query?: unknown; variables?: unknown }

    calls.push({
      url: parsed.toString(),
      method: init.method ?? 'GET',
      auth,
      redirect: init.redirect ?? null,
      query: typeof payload.query === 'string' ? payload.query : '',
      variables:
        payload.variables && typeof payload.variables === 'object'
          ? (payload.variables as Record<string, unknown>)
          : {},
    })
    if (answer) {
      const response = answer

      answer = null

      return response
    }
    if (`${parsed.origin}${parsed.pathname}` !== LINEAR_API) return json(404, {})
    const account = accounts.find((each) =>
      each.kind === 'key' ? auth === each.token : auth === `Bearer ${each.token}`,
    )

    if (!account) return json(401, { errors: [{ message: 'Authentication required' }] })
    if (account.rejectStatus !== null) {
      return json(
        account.rejectStatus,
        { errors: [{ message: 'Refused' }] },
        account.retryAfter ? { 'retry-after': account.retryAfter } : {},
      )
    }
    if (typeof payload.query !== 'string' || !payload.query.includes('viewer'))
      return json(400, { errors: [{ message: 'Bad query' }] })
    if (account.emptyViewer) return json(200, { data: { viewer: null, organization: null } })

    return json(200, {
      data: {
        viewer: { id: account.viewerId, name: account.name },
        organization: {
          id: account.organizationId,
          name: account.organizationName,
          urlKey: account.urlKey,
        },
      },
    })
  }

  return {
    addAccount,
    answerOnce,
    failTransport,
    fetch: fetchImpl,
    calls,
    accounts,
  }
}
