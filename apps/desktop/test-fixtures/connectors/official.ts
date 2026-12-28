import { officialMcpName } from '../../shared/mexerica/official-mcp'

import type {
  OfficialMcpConnection,
  OfficialMcpId,
  OfficialMcpReturn,
} from '../../shared/mexerica/official-mcp'

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()

export const bots = [
  { sessionId: 'bot-vendas', title: 'Vendas', avatar: '07-ada' },
  { sessionId: 'bot-estoque', title: 'Estoque', avatar: '02-leonardo' },
  { sessionId: 'bot-anuncios', title: 'Anúncios', avatar: '05-rembrandt' },
].map((bot, at) => ({
  ...bot,
  userId: 'u1',
  teamId: 'demo',
  isOwner: true,
  createdAt: ago(600),
  lastActiveAt: ago(at * 5),
}))
const account = (
  id: string,
  name: string,
  botIds: string[],
  provider: OfficialMcpId = 'titanos',
): OfficialMcpConnection => ({
  id,
  name,
  provider,
  status: 'active',
  scopes: ['read'],
  botIds,
  createdAt: ago(300),
  updatedAt: ago(30),
})
const titanosAccounts = [
  account('a'.repeat(24), 'Titanos', ['bot-vendas', 'bot-estoque']),
  account('b'.repeat(24), 'Loja Sul', []),
]
const officialAccounts = (media: boolean) =>
  ['titanos', 'helium10', 'junglescout'].map((id) => {
    const connections =
      id === 'titanos'
        ? titanosAccounts.map((row, index) => ({
            ...row,
            ...(media && !index ? { scopes: ['media:library:upload'] } : {}),
          }))
        : []

    return {
      id,
      name: { titanos: 'Titanos', helium10: 'Helium 10', junglescout: 'Jungle Scout' }[id],
      available: true,
      privateMedia: media && id === 'titanos',
      broadOnly: id !== 'titanos',
      ...(connections[0] ? { connection: connections[0] } : {}),
      connections,
    }
  })
const accountById = (id: string) => titanosAccounts.find((row) => row.id === id)

/** The official connectors the preview answers with: none, turned off, or Titanos with two accounts. */
export const officialMocks = (params: URLSearchParams) => {
  const native = [
    'conty',
    'himetrica',
    'dinzo',
    'rankagents',
    'bling',
    'clerk',
    'confluence',
    'basecamp',
    'bitbucket',
    'mailchimp',
    'monday',
    'granola',
    'cal',
    'tally',
    'beehiiv',
    'neon',
  ] as const
  const accounts = new Map(native.map((id) => [id, [] as ReturnType<typeof account>[]]))

  if (params.get('expired') === '1')
    accounts.set('rankagents', [
      {
        ...account('c'.repeat(24), 'Rank Agents', ['bot-vendas'], 'rankagents'),
        status: 'reconnect',
      },
    ])
  const listeners = new Set<(event: OfficialMcpReturn) => void>()
  let sequence = 0

  return {
    mexericaTitanosMedia: ({ step }: { step: string }) =>
      Promise.resolve(
        step === 'prepare'
          ? { status: 'awaiting_confirmation', uploadId: crypto.randomUUID() }
          : { status: 'completed', assetId: crypto.randomUUID() },
      ),
    onOfficialMcpDeepLink: (listener: (event: OfficialMcpReturn) => void) => {
      listeners.add(listener)

      return () => listeners.delete(listener)
    },
    mexericaStartOfficialMcp: async (teamId: string, provider: (typeof native)[number]) => {
      const list = accounts.get(provider)

      if (!list) return
      if (params.get('official-error') === '1') {
        for (const notify of listeners) notify({ teamId, provider, error: 'access_denied' })

        return
      }
      const number = list.length + 1
      const service = officialMcpName(provider)
      const name = number > 1 ? `${service} ${String(number)}` : service
      const connection = account((++sequence).toString(16).padStart(24, '0'), name, [], provider)

      list.push(connection)
      for (const notify of listeners)
        notify({
          teamId,
          provider,
          connection,
        })
    },
    mexericaDisconnectOfficialMcpAccount: async (
      _teamId: string,
      provider: (typeof native)[number],
      id: string,
    ) => {
      accounts.set(
        provider,
        (accounts.get(provider) ?? []).filter((row) => row.id !== id),
      )

      return { revoked: provider !== 'dinzo' }
    },
    mexericaSetOfficialMcpBot: (_t: string, _p: string, id: string, bot: string, on: boolean) => {
      const row = accountById(id) ?? [...accounts.values()].flat().find((item) => item.id === id)

      if (row) row.botIds = on ? [...row.botIds, bot] : row.botIds.filter((item) => item !== bot)

      return Promise.resolve(row)
    },
    mexericaRenameOfficialMcp: (_t: string, _p: string, id: string, name: string | null) => {
      const row = accountById(id) ?? [...accounts.values()].flat().find((item) => item.id === id)

      if (row) row.name = name ?? officialMcpName(row.provider)

      return Promise.resolve(row)
    },
    mexericaOfficialMcpList: () =>
      Promise.resolve(
        params.get('official') === 'accounts'
          ? officialAccounts(params.get('media') === '1')
          : params.get('official') === 'off'
            ? (['titanos', 'helium10', 'junglescout', ...native] as const).map((id) => ({
                id,
                name: officialMcpName(id),
                available: false,
                broadOnly: id !== 'titanos',
              }))
            : params.get('official') === 'native'
              ? native.map((id) => {
                  const connections = (accounts.get(id) ?? []).map((row) => ({ ...row }))

                  return {
                    id,
                    name: officialMcpName(id),
                    available: true,
                    broadOnly: id === 'himetrica',
                    botAccess: true,
                    ...(connections[0] ? { connection: connections[0] } : {}),
                    connections,
                  }
                })
              : null,
      ),
  }
}
