import type { Person } from '../../src/mexerica/personal-people/contract'

const chat = 'c'.repeat(24)
const routine = { unit: 'week' as const, every: 1, lastDone: null, paused: false }

/** Fictional contacts for the People page preview. */
export const people: Person[] = [
  {
    id: 'ana',
    rev: 1,
    name: 'Ana Souza',
    relation: 'clients',
    contact: 'ana@trigobom.com.br · (11) 91234-5678',
    notes: 'Padaria Trigo Bom. Prefere ser chamada por WhatsApp, de manhã.',
    dates: [{ id: 'd1', label: 'Aniversário', month: 3, day: 14, year: null }],
    routines: [{ ...routine, id: 'r1', label: 'Entrega de pães', start: '2027-01-05' }],
    log: [
      { id: 'l1', at: '2026-12-02T13:00:00.000Z', text: 'Pediu orçamento de 200 pães por semana.' },
      {
        id: 'l2',
        at: '2026-12-11T15:00:00.000Z',
        text: 'Fechou o pedido a partir de 06/01, entrega às terças até 7h.',
        sessionId: chat,
      },
      {
        id: 'l3',
        at: '2026-12-19T11:00:00.000Z',
        text: 'Mudou o celular para (11) 98888-7777.',
        sessionId: chat,
      },
    ],
  },
  {
    id: 'bruno',
    rev: 1,
    name: 'Bruno Lima',
    relation: 'providers',
    contact: 'bruno@moinhoboavista.com.br',
    notes: 'Moinho Boa Vista.',
    dates: [],
    routines: [],
    log: [{ id: 'l4', at: '2026-12-18T10:00:00.000Z', text: '40 sacos de farinha para 08/01.' }],
  },
  {
    id: 'carla',
    rev: 1,
    name: 'Carla Dias',
    relation: 'family',
    notes: '',
    dates: [{ id: 'd2', label: 'Aniversário', month: 1, day: 9, year: 1990 }],
    routines: [],
  },
  {
    id: 'diego',
    rev: 1,
    name: 'Diego Martins',
    relation: 'colleague',
    notes: '',
    dates: [],
    routines: [],
  },
]
