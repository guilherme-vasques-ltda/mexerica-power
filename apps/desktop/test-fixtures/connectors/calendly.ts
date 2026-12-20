// Fictional Calendly accounts for the preview: `&calendly=empty` has none, `&calendly=accounts`
// has two (one with a key missing the booking-notice permission). A Bot's choice, a rename and
// a disconnect are kept in memory.
import { bots } from './official'

const SCOPES = [
  'users:read',
  'event_types:read',
  'scheduled_events:read',
  'scheduled_events:write',
  'scheduling_links:write',
  'webhooks:write',
]

const start = (params: URLSearchParams) =>
  params.get('calendly') === 'accounts'
    ? [
        {
          id: 'c1',
          name: 'Calendly',
          calendlyName: 'Ana Exemplo',
          email: 'ana@pomar.example',
          tokenTail: 'x9Z1',
          status: 'active',
          missingScopes: [],
          orgAdmin: null,
          bots: [{ botId: bots[0]!.sessionId, effects: ['read', 'create'] }],
          notices: { state: 'on', switches: { booked: true, canceled: true, rescheduled: true } },
          createdAt: '2026-12-19T00:00:00.000Z',
        },
        {
          id: 'c2',
          name: 'Comercial',
          calendlyName: 'Ana Exemplo',
          email: 'vendas@pomar.example',
          tokenTail: 'Q7mR',
          status: 'active',
          missingScopes: ['webhooks:write'],
          orgAdmin: null,
          bots: [],
          notices: {
            state: 'failed',
            switches: { booked: true, canceled: true, rescheduled: true },
          },
          createdAt: '2026-12-19T00:00:00.000Z',
        },
      ]
    : []

export function calendlyMocks(params: URLSearchParams) {
  let accounts = start(params)
  const find = (id: string) => accounts.find((each) => each.id === id)!

  return {
    mexericaCalendlyList: () =>
      Promise.resolve({ version: 1, available: true, scopes: SCOPES, accounts }),
    mexericaCalendlyRename: (_team: string, id: string, name: string | null) => {
      find(id).name = name ?? 'Calendly'

      return Promise.resolve(find(id))
    },
    mexericaCalendlySetBot: (_team: string, id: string, botId: string, effects: string[]) => {
      const account = find(id)

      account.bots = [
        ...account.bots.filter((each) => each.botId !== botId),
        ...(effects.length > 0 ? [{ botId, effects }] : []),
      ]

      return Promise.resolve(account)
    },
    mexericaCalendlySetNotices: (_team: string, id: string, switches: never) => {
      find(id).notices = { ...find(id).notices, switches }

      return Promise.resolve(find(id))
    },
    mexericaCalendlyDisconnect: (_team: string, id: string) => {
      accounts = accounts.filter((each) => each.id !== id)

      return Promise.resolve()
    },
  }
}
