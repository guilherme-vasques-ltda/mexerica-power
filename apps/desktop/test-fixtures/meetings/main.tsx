// Notes > Meetings, Insights, People > Complete details and dictation in other apps, with
// made-up pt-BR data, for screenshots: vite --config vite.meetings-preview.config.mjs
// ?page=notes (default) | people | dictation, ?theme=dark and ?style=classic. Nothing leaves
// this page.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

import { buildMeetingNote } from '../../../../packages/personal-areas/src/meeting-note'

import type { Note } from '../../../../packages/personal-areas/src/notes'
import type { PeopleRequest, Person } from '../../src/mexerica/personal-people/contract'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'dark' ? 'dark' : 'light'
const page = params.get('page') ?? 'notes'

localStorage.setItem('nuphos.locale', 'pt-BR')
localStorage.setItem('nuphos.theme', theme)
document.documentElement.classList.add(theme)

const DAY = 86_400_000
const now = Date.now()
/** A day in the past at an hour that reads like real use, never in the future. */
const dayAt = (daysAgo: number, seed: number) => {
  const at = new Date(now - daysAgo * DAY)

  at.setHours(8 + (seed % 10), (seed * 17) % 60, 0, 0)

  return at.getTime() > now ? new Date(now - 20 * 60_000) : at
}
const meeting = (
  id: string,
  title: string,
  daysAgo: number,
  minutes: number,
  participants: string[],
  excerpt: string,
): Note => {
  const at = dayAt(daysAgo, title.length)
  const built = buildMeetingNote({
    title,
    startedAt: at,
    dateLabel: at.toLocaleString('pt-BR', { dateStyle: 'medium', timeStyle: 'short' }),
    durationMs: minutes * 60_000,
    consentConfirmed: true,
    participants,
    transcriptExcerpt: excerpt,
    transcript: [],
    labels: {
      localSource: 'Gravada neste computador',
      consent: 'Participantes avisados',
      duration: 'Duração',
      participants: 'Participantes',
      excerpt: 'Trecho da transcrição',
    },
  })

  return {
    id,
    rev: 1,
    title: built.title,
    body: built.body,
    category: 'meetings',
    createdAt: at.toISOString(),
    updatedAt: at.toISOString(),
  }
}
const plain = (id: string, title: string, body: string, category: string, daysAgo: number) => {
  const at = dayAt(daysAgo, title.length + body.length).toISOString()

  return { id, rev: 1, title, body, category, createdAt: at, updatedAt: at }
}
const said =
  'Então fica assim, fechamos 200 pães por semana a partir de janeiro, com entrega às terças. Eu mando a tabela nova de preços até sexta. Certo, e eu confirmo o endereço da segunda loja com a Marina.'
const recording = meeting('m0', 'Reunião local', 0, 12, ['Ana Souza'], said)

recording.body += `\n\nTranscrição\n[00:00] Áudio da reunião: ${said}`
const meetingSummary = {
  title: 'Pedido semanal da Padaria Trigo Bom',
  summary: [
    'A padaria terá entrega semanal de pães a partir de janeiro.',
    'Falta confirmar o endereço da segunda loja.',
  ],
  decisions: [
    {
      text: 'Fechado o pedido de 200 pães por semana, com entrega às terças',
      quote: 'fechamos 200 pães por semana a partir de janeiro, com entrega às terças',
    },
  ],
  nextSteps: [
    {
      text: 'Mandar a tabela nova de preços até sexta',
      quote: 'Eu mando a tabela nova de preços até sexta',
    },
    {
      text: 'Confirmar o endereço da segunda loja com a Marina',
      quote: 'eu confirmo o endereço da segunda loja com a Marina',
    },
  ],
}
const notes: Note[] = [
  recording,
  meeting(
    'm1',
    'Pedido semanal da Padaria Trigo Bom',
    0,
    28,
    ['Ana Souza'],
    'Fechamos 200 pães por semana a partir de 06/01, entrega às terças até 7h.',
  ),
  meeting(
    'm2',
    'Alinhamento com o Moinho Boa Vista',
    2,
    41,
    ['Lucas Pereira', 'Bruno Lima'],
    'Lucas confirma 40 sacos de farinha tipo 1. Contato: lucas.pereira@moinhoboavista.com.br.',
  ),
  meeting(
    'm3',
    'Revisão de preços de janeiro',
    5,
    35,
    ['Marina Costa'],
    'Reajuste de 4% nos pães especiais, mantendo o pão francês.',
  ),
  meeting(
    'm4',
    'Entrevista para auxiliar de produção',
    8,
    22,
    ['Rafael Gomes'],
    'Disponível a partir de 13/01, turno da madrugada.',
  ),
  meeting(
    'm5',
    'Planejamento da vitrine de Natal',
    12,
    50,
    ['Ana Souza', 'Marina Costa'],
    'Panetone artesanal em três tamanhos, encomendas até 20/12.',
  ),
  meeting(
    'm6',
    'Visita do fornecedor de embalagens',
    15,
    18,
    ['Carla Nunes'],
    'Amostras de sacos kraft com janela, entrega em duas semanas.',
  ),
  plain(
    'n1',
    'Ideias para o cardápio de verão',
    'Pão de fermentação natural com azeitonas e um sanduíche frio.',
    'work',
    1,
  ),
  plain(
    'n2',
    'Lista de compras da semana',
    'Fermento, sal grosso, sementes de girassol.',
    'personal',
    5,
  ),
  plain('n3', 'Manutenção do forno', 'Ligar para a assistência técnica na segunda.', 'remember', 6),
]
const summary = ({ body, ...note }: Note) => ({ ...note, preview: body.slice(0, 240) })
const ok = (value: unknown) => Promise.resolve({ ok: true as const, value })
const routine = { unit: 'week' as const, every: 1, lastDone: null, paused: false }
const people: Person[] = [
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
const store = { revision: 2, people: params.has('empty') ? [] : people }
let dictationListener: ((payload: { pausedForMeeting: boolean }) => void) | undefined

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
const mail = (_user: string, _team: string, op: { kind: string }) =>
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

Object.assign(window, {
  api: {
    mexericaMail: mail,
    apiUrlSync: () => 'https://exemplo.invalid',
    voiceTranscribe: () => Promise.resolve({ text: 'Exemplo de transcrição.' }),
    globalDictationMic: () => Promise.resolve({ ok: true }),
    globalDictationCopy: () => Promise.resolve({ ok: true }),
    onGlobalDictationTriggered: (listener: typeof dictationListener) => {
      dictationListener = listener

      return () => {
        dictationListener = undefined
      }
    },
    mexericaPersonalNotes: (_: unknown, request: { kind: string; id?: string; query?: string }) => {
      if (request.kind === 'capability')
        return ok({ personalNotes: true, version: 1, noteExtras: 1, meetingSummary: 1 })
      if (request.kind === 'summary-computer') return ok({ sharedComputer: params.has('shared') })
      if (request.kind === 'summarize')
        return params.get('summary') === 'none'
          ? Promise.resolve({ ok: false, status: 409, code: 'meeting_summary_no_model' })
          : ok({ summary: meetingSummary })
      if (request.kind === 'list') return ok({ notes: notes.map(summary) })
      if (request.kind === 'read') return ok(notes.find((note) => note.id === request.id))
      if (request.kind === 'search') {
        const query = (request.query ?? '').toLowerCase()

        return ok({
          notes: notes.filter((note) => note.body.toLowerCase().includes(query)).map(summary),
        })
      }

      return ok({ revision: 3 })
    },
    mexericaPersonalTasks: (_: unknown, request: { kind: string }) =>
      ok(request.kind === 'capability' ? { personalTasks: true, version: 1 } : { revision: 1 }),
    mexericaPersonalPeople: (_: unknown, request: PeopleRequest) => {
      if (request.kind === 'capability')
        return ok({ personalPeople: true, version: 1, personExtras: 1, personLog: 1 })
      if (request.kind !== 'apply') return ok(structuredClone(store))
      const op = request.operation
      const index = store.people.findIndex(({ id }) => id === op.id)

      store.revision += 1
      if (op.kind === 'person.create')
        store.people.push({ ...op.fields, id: op.id, rev: store.revision })
      if (op.kind === 'person.delete') store.people.splice(index, 1)
      if (op.kind === 'person.edit')
        store.people[index] = { ...store.people[index]!, ...op.fields, rev: store.revision }

      return ok({ revision: store.revision })
    },
  },
  previewTriggerDictation: () => dictationListener?.({ pausedForMeeting: false }),
})

await import('../../src/index.css')
if (params.get('style') === 'classic') {
  await import('../../src/mexerica/theme/classic.css')
  document.documentElement.setAttribute('data-mexerica-style', 'classic')
}
const { queryClient } = await import('../../src/lib/query/client')
const { setActiveTeam } = await import('../../src/lib/analytics')
const { CurrentUserContext } = await import('../../src/hooks/useCurrentUser')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')
const { PersonalNotesPage } = await import('../../src/mexerica/personal-notes/PersonalNotesPage')
const { PersonalPeoplePage } = await import('../../src/mexerica/personal-people/PersonalPeoplePage')
const { LocalMeetingIndicator } = await import('../../src/mexerica/meetings/LocalMeetingIndicator')
const { GlobalDictationHost } = await import('../../src/mexerica/voice/GlobalDictationHost')

setActiveTeam('e'.repeat(24))
const scope = { server: 'https://exemplo.invalid', teamId: 'e'.repeat(24), userId: 'demo' }
const user = { id: 'demo', name: 'Guilherme', email: 'pessoa@exemplo.invalid', username: 'demo' }
const root = document.getElementById('root')

if (!root) throw new Error('Missing preview mount point')
createRoot(root).render(
  <QueryClientProvider client={queryClient}>
    <CurrentUserContext.Provider value={user}>
      <ToastProvider>
        <div className="flex h-screen bg-appBg text-main">
          <main className="m-2 flex-1 overflow-auto rounded-2xl border border-main bg-main">
            {page === 'people' ? (
              <PersonalPeoplePage scope={scope} />
            ) : (
              <PersonalNotesPage scope={scope} />
            )}
          </main>
        </div>
        <GlobalDictationHost />
        <LocalMeetingIndicator />
      </ToastProvider>
    </CurrentUserContext.Provider>
  </QueryClientProvider>,
)
