// Fictional accounts of a Mexerica Plugins service and of Google Calendar, with each Bot's
// permissions on them kept in memory, for the connector pages of the preview.
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()

export const catalogConnections = [
  { id: 'h1', identity: 'vendas@pomar.example', name: 'Vendas Brasil', number: 1 },
  { id: 'h2', identity: 'suporte@pomar.example', name: null, number: 2 },
].map((row) => ({
  ...row,
  toolkit: 'hubspot',
  serviceName: 'HubSpot',
  status: 'active',
  displayName: row.name ?? `HubSpot ${row.number}`,
  project: 'bound',
}))

const calendarAccounts = [
  { id: 'g1', email: 'ana@pomar.example', label: 'Trabalho' },
  { id: 'g2', email: 'ana.casa@exemplo.example', label: null },
].map((row) => ({ ...row, status: 'active', hiddenCalendarIds: [], createdAt: ago(900) }))

const all = ['read', 'create', 'edit', 'delete']
const policies = new Map<string, { mode: string; effects: string[]; revision: number }>([
  ['bot-vendas|composio:h1', { mode: 'selected', effects: ['read'], revision: 1 }],
  ['bot-anuncios|composio:h1', { mode: 'selected', effects: ['read', 'create'], revision: 1 }],
  ['bot-estoque|google-calendar:g1', { mode: 'none', effects: [], revision: 1 }],
])
const entries = () => [
  ...catalogConnections.map((row) => ({
    connection: `composio:${row.id}`,
    source: 'composio',
    service: 'hubspot',
    name: row.displayName,
    account: row.identity,
  })),
  ...calendarAccounts.map((row) => ({
    connection: `google-calendar:${row.id}`,
    source: 'personal',
    service: 'google-calendar',
    name: row.label ?? row.email,
    account: row.email,
  })),
]

/** What the preview server answers for these accounts. */
export const accountMocks = {
  atlasCatalogConnections: () => Promise.resolve(catalogConnections),
  atlasConnectionNames: () =>
    Promise.resolve(
      catalogConnections.map((row) => ({
        id: row.id,
        displayName: row.displayName,
        name: row.name,
        number: row.number,
        revision: 1,
        editable: true,
      })),
    ),
  atlasConnectionPolicies: (_team: string, botId: string) =>
    Promise.resolve({
      version: 1,
      connections: entries().map((entry) => ({
        ...entry,
        reach: 'dispatch',
        applicableEffects: all,
        policy: policies.get(`${botId}|${entry.connection}`) ?? {
          mode: 'unset',
          effects: [],
          revision: 0,
        },
      })),
    }),
  atlasWriteConnectionPolicy: (
    _team: string,
    change: { botId: string; connection: string; write: { mode: string; effects?: string[] } },
  ) => {
    const key = `${change.botId}|${change.connection}`
    const revision = (policies.get(key)?.revision ?? 0) + 1

    policies.set(key, { mode: change.write.mode, effects: change.write.effects ?? [], revision })

    return Promise.resolve({})
  },
  mexericaGoogleCalendarList: () =>
    Promise.resolve({
      google: { available: true },
      feeds: { available: true },
      accounts: calendarAccounts,
      feedList: [],
    }),
  mexericaGoogleCalendarCalendars: (_team: string, account: string) =>
    Promise.resolve(
      account === 'g1'
        ? [
            { id: 'g1-main', name: 'Agenda da loja', color: '#e8710a', primary: true },
            { id: 'g1-team', name: 'Entregas', color: '#0b8043', primary: false },
          ]
        : [{ id: 'g2-main', name: 'Pessoal', color: '#7986cb', primary: true }],
    ),
}
