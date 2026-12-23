// The people already saved and the made-up sent emails of the People preview.
import type { Person } from '../../src/mexerica/personal-people/contract'

const DAY = 86_400_000
const now = Date.now()
const routine = { unit: 'week' as const, every: 1, lastDone: null, paused: false }

export const people: Person[] = [
  {
    id: 'lucas',
    rev: 1,
    name: 'Lucas Pereira',
    relation: 'providers',
    contact: '',
    notes: 'Moinho Boa Vista. Prefere falar de manhã.',
    dates: [],
    routines: [{ ...routine, id: 'r1', label: 'Pedido de farinha', start: '2027-01-04' }],
    log: [
      {
        id: 'l1',
        at: new Date(now - 2 * DAY).toISOString(),
        text: 'Confirmou 40 sacos de farinha tipo 1.',
      },
    ],
  },
  {
    id: 'ana',
    rev: 1,
    name: 'Ana Souza',
    relation: 'clients',
    contact: 'ana@trigobom.com.br · (11) 91234-5678',
    notes: 'Padaria Trigo Bom.',
    dates: [],
    routines: [],
    log: [],
  },
]

const sentTo = (daysAgo: number, address: string, name: string) => ({
  date: new Date(now - daysAgo * DAY).toISOString(),
  from: [],
  to: [{ address, name }],
})
const sentMail = [
  sentTo(1, 'marina@costadoces.com.br', 'Marina Costa'),
  sentTo(2, 'marina@costadoces.com.br', 'Marina Costa'),
  sentTo(2, 'rafael.gomes@exemplo.com.br', 'Rafael Gomes'),
  sentTo(4, 'lucas.pereira@moinhoboavista.com.br', 'Lucas Pereira'),
  sentTo(5, 'marina@costadoces.com.br', 'Marina Costa'),
  sentTo(6, 'rafael.gomes@exemplo.com.br', 'Rafael Gomes'),
  sentTo(9, 'ana@trigobom.com.br', 'Ana Souza'),
  sentTo(12, 'carla@embalagensnunes.com.br', 'Carla Nunes'),
]

export const mail = (_user: string, _team: string, op: { kind: string }) =>
  Promise.resolve(
    {
      state: { mail: { version: 1, providers: ['imap'], features: ['search'] }, active: true },
      accounts: { accounts: [{ id: 'a1', address: 'pessoa@exemplo.invalid' }] },
      folders: {
        folders: [
          { path: 'INBOX', role: 'inbox' },
          { path: 'Sent', role: 'sent' },
        ],
      },
      messages: { messages: sentMail, nextCursor: null },
    }[op.kind],
  )
