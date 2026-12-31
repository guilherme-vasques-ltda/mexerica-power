// A simulated source for the suites of the personal Inbox. No real service is called.
import { InboxError } from './types'

import type {
  InboxIdentity,
  InboxListing,
  InboxProvider,
  InboxSource,
  InboxSourceItem,
} from './types'

export type FakeSourceAccount = {
  identity: InboxIdentity
  items: InboxSourceItem[]
  coverage?: InboxListing['coverage']
  /** Runs while the account is being listed, to change the world under the read. */
  during?: () => Promise<void>
  failWith?: InboxError
}

export const fakeItem = (ref: string, version = 1): InboxSourceItem => ({
  ref,
  reasons: ['assigned'],
  title: `Item ${ref}`,
  place: 'Projeto Exemplo',
  at: new Date(Date.UTC(2026, 0, 1) + version * 60_000).toISOString(),
  version,
  url: `https://app.asana.com/0/1/${ref}`,
})

export function fakeProvider(source: InboxSource = 'asana') {
  const accounts = new Map<string, FakeSourceAccount>()
  const tokens = new Map<string, string>()
  const revoked: string[] = []
  const forgotten: string[] = []
  let next = 0

  const holder = (accessToken: string) => {
    const account = accounts.get(tokens.get(accessToken) ?? '')

    if (!account) throw new InboxError('auth')

    return account
  }
  const grantFor = (id: string) => {
    const accessToken = `access-${++next}`

    tokens.set(accessToken, id)

    return { accessToken, refreshToken: `refresh-${id}`, expiresAt: null, scopes: ['read'] }
  }

  const provider: InboxProvider = {
    source,
    available: () => true,
    canReply: () => false,
    authorizeUrl: ({ state, redirectUri }) =>
      `https://app.asana.com/-/oauth_authorize?${new URLSearchParams({ state, redirect_uri: redirectUri }).toString()}`,
    exchange: async ({ code }) => {
      const account = accounts.get(code)

      if (!account) throw new InboxError('auth')

      return { grant: grantFor(code), identity: account.identity }
    },
    refresh: async (grant) => grantFor(grant.refreshToken!.slice('refresh-'.length)),
    revoke: async (grant) => {
      revoked.push(grant.accessToken)
      tokens.delete(grant.accessToken)

      return true
    },
    list: async ({ accessToken }) => {
      const account = holder(accessToken)

      await account.during?.()
      if (account.failWith) throw account.failWith

      return { items: account.items, coverage: account.coverage ?? 'complete' }
    },
    context: async ({ accessToken }, ref) => {
      const account = holder(accessToken)

      if (!account.items.some((item) => item.ref === ref)) throw new InboxError('access')

      return {
        entries: [{ id: '1', text: 'Comentário inventado', at: new Date(0).toISOString() }],
        partial: false,
      }
    },
    forget: async (accountId) => {
      forgotten.push(accountId)
    },
  }

  return {
    provider,
    revoked,
    forgotten,
    /** A person at the source; `id` is the code the source hands back when they approve. */
    account(id: string, items: InboxSourceItem[] = [], workspaceId = 'w1') {
      const account: FakeSourceAccount = {
        identity: {
          externalUserId: id,
          workspaceId,
          name: `${id}@example.test`,
          person: id,
          workspace: 'Espaço Exemplo',
        },
        items,
      }

      accounts.set(id, account)

      return account
    },
    refuseTokens: () => tokens.clear(),
  }
}
