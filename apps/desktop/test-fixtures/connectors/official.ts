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
const account = (id: string, name: string, botIds: string[]) => ({
  id: id.repeat(24),
  name,
  provider: 'titanos',
  status: 'active',
  scopes: ['read'],
  botIds,
  createdAt: ago(300),
  updatedAt: ago(30),
})
const titanosAccounts = [
  account('a', 'Titanos', ['bot-vendas', 'bot-estoque']),
  account('b', 'Loja Sul', []),
]
const officialAccounts = () =>
  ['titanos', 'helium10', 'junglescout'].map((id) => {
    const connections = id === 'titanos' ? titanosAccounts.map((row) => ({ ...row })) : []

    return {
      id,
      name: { titanos: 'Titanos', helium10: 'Helium 10', junglescout: 'Jungle Scout' }[id],
      available: true,
      broadOnly: id !== 'titanos',
      ...(connections[0] ? { connection: connections[0] } : {}),
      connections,
    }
  })
const accountById = (id: string) => titanosAccounts.find((row) => row.id === id)

/** The official connectors the preview answers with: none, turned off, or Titanos with two accounts. */
export const officialMocks = (params: URLSearchParams) => ({
  mexericaSetOfficialMcpBot: (_t: string, _p: string, id: string, bot: string, on: boolean) => {
    const row = accountById(id)

    if (row) row.botIds = on ? [...row.botIds, bot] : row.botIds.filter((item) => item !== bot)

    return Promise.resolve(row)
  },
  mexericaRenameOfficialMcp: (_t: string, _p: string, id: string, name: string | null) => {
    const row = accountById(id)

    if (row) row.name = name ?? 'Titanos'

    return Promise.resolve(row)
  },
  mexericaOfficialMcpList: () =>
    Promise.resolve(
      params.get('official') === 'accounts'
        ? officialAccounts()
        : params.get('official') === 'off'
          ? ['titanos', 'helium10', 'junglescout'].map((id) => ({
              id,
              name: { titanos: 'Titanos', helium10: 'Helium 10', junglescout: 'Jungle Scout' }[id],
              available: false,
              broadOnly: id !== 'titanos',
            }))
          : null,
    ),
})
