// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Fictional data for the Projects area preview: no account, no service, nothing is sent.
import type { RuntimeExecution } from '../../src/lib/runtimeExecution'

export const MEXERICA = '11111111-1111-4111-8111-111111111111'
export const LIBERDADE = '22222222-2222-4222-8222-222222222222'
export const BKZA = '33333333-3333-4333-8333-333333333333'
export const REFACTOR = '44444444-4444-4444-8444-444444444444'
export const CHEGADA = '55555555-5555-4555-8555-555555555555'
export const CAPY = '66666666-6666-4666-8666-666666666666'

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()

export const projects = [
  { id: MEXERICA, name: 'Mexerica', folder: 'Mexerica/mexerica' },
  { id: LIBERDADE, name: 'Liberdade Virtual', folder: 'Mexerica/liberdade-virtual' },
  { id: BKZA, name: 'BKZA', folder: 'Mexerica/bkza' },
].map((project) => ({
  ...project,
  repos: [],
  instructions: '',
  visibility: 'team',
  memberIds: [],
  createdBy: 'demo',
  canEdit: true,
  revision: 1,
}))

type Fixture = [
  string,
  string,
  'done' | 'working' | 'waiting' | 'stopped' | 'failed',
  string,
  number,
]

const tasks: Fixture[] = [
  ['menu', 'Escolher o novo menu', 'waiting', 'claude-code', 3],
  ['inicial', 'Ajustar a tela inicial', 'working', 'codex', 0],
  ['busca', 'Melhorar a busca', 'working', 'claude-code', 2],
  ['letras', 'Aumentar as letras', 'done', 'codex', 18],
  ['icones', 'Arrumar os ícones', 'done', 'claude-code', 26],
  ['botoes', 'Simplificar os botões', 'done', 'codex', 32],
  ['cores', 'Rever as cores', 'done', 'claude-code', 45],
  ['barra', 'Alinhar a barra lateral', 'done', 'codex', 60],
  ['escuro', 'Ajustar o modo escuro', 'done', 'claude-code', 120],
  ['convites', 'Conferir os convites', 'waiting', 'codex', 7],
  ['boas-vindas', 'Escrever as boas-vindas', 'working', 'claude-code', 4],
  ['email', 'Revisar o e-mail de cadastro', 'stopped', 'codex', 90],
  ['senha', 'Corrigir a troca de senha', 'failed', 'claude-code', 30],
  ['textos', 'Rever os textos', 'working', 'codex', 5],
  ['aulas', 'Organizar as aulas', 'waiting', 'claude-code', 8],
  ['carrinho', 'Revisar o carrinho', 'working', 'codex', 1],
  ['fotos', 'Atualizar as fotos', 'working', 'claude-code', 12],
  ['rodape', 'Arrumar o rodapé', 'done', 'codex', 300],
  ['avisos-email', 'Avisos por e-mail', 'done', 'codex', 40],
  ['avisos-celular', 'Avisos no celular', 'working', 'claude-code', 9],
  ['publicar', 'Publicar a versão', 'waiting', 'codex', 5],
  ['termos', 'Aceitar os novos termos', 'waiting', 'claude-code', 6],
]
/** What each waiting task waits for; a question unless said here (MEP-782). */
const waitsOn: Record<string, ('question' | 'sign-in' | 'approval')[]> = {
  convites: ['sign-in'],
  publicar: ['approval'],
  termos: ['question', 'sign-in'],
}
const waits = (id: string, kind: 'question' | 'sign-in' | 'approval') =>
  (waitsOn[id] ?? ['question']).includes(kind)
const projectOf: Record<string, string> = {
  textos: LIBERDADE,
  aulas: LIBERDADE,
  carrinho: BKZA,
  fotos: BKZA,
}

const bots = [
  { sessionId: 'bot-nina', title: 'Nina', avatar: '09-frida' },
  { sessionId: 'bot-lume', title: 'Lume', avatar: '16-athena' },
  { sessionId: 'bot-caju', title: 'Caju', avatar: '07-ada' },
].map((bot) => ({
  ...bot,
  userId: 'demo',
  firstMessage: '',
  agentRuntime: 'claude-code',
  lastActiveAt: minutesAgo(1),
  isOwner: true,
}))
const botOf = (index: number) => bots[index % bots.length]!.sessionId

export const tasksOnly = tasks.map(([id, title, state, provider, ago], index) => ({
  credentialSource: { sessionId: botOf(index) },
  sessionId: `demo-${id}`,
  userId: 'demo',
  title,
  firstMessage: title,
  agentRuntime: provider,
  lastActiveAt: minutesAgo(ago),
  mexericaProjectId: projectOf[id] ?? MEXERICA,
  isOwner: true,
  ...(state === 'waiting' && waits(id, 'question')
    ? {
        inputRequests: [
          {
            id: `ask-${id}`,
            category: 'question',
            question: 'Qual menu você prefere?',
            status: 'open',
            askedAt: minutesAgo(ago),
          },
        ],
      }
    : {}),
  ...(state === 'waiting' && waits(id, 'sign-in')
    ? {
        signInRequest: {
          runtimeId: 'runtime-demo',
          requesterId: 'demo',
          requesterName: 'Guilherme',
          askedUserIds: ['demo'],
          askedName: 'Guilherme',
          askedAt: minutesAgo(ago),
        },
      }
    : {}),
  ...(state === 'working'
    ? { activeRun: { streamId: `run-${id}`, startedAt: minutesAgo(ago) } }
    : {}),
  ...(state === 'failed' ? { runtimeState: { state: 'idle', phase: 'failed' } } : {}),
  ...(state === 'stopped' ? { runtimeState: { state: 'interrupted' } } : {}),
}))

export const conversations = [...bots, ...tasksOnly]

/** A tool call held for approval lives in the runtime state, as in the app. */
export const liveStates = tasks
  .filter(([id, , state]) => state === 'waiting' && waits(id, 'approval'))
  .map(
    ([id, , , , ago]) =>
      [
        `demo-${id}`,
        {
          state: 'active',
          requests: [
            {
              waitId: `wait-${id}`,
              kind: 'agent-permission',
              ref: `call-${id}`,
              createdAt: Date.now() - ago * 60_000,
            },
          ],
        },
      ] as const satisfies readonly [string, RuntimeExecution],
  )

const refactor = [
  'menu',
  'inicial',
  'busca',
  'letras',
  'icones',
  'botoes',
  'cores',
  'barra',
  'escuro',
  'publicar',
]
const chegada = ['convites', 'termos', 'boas-vindas', 'email', 'senha']

export const areas: Record<string, unknown> = {
  [MEXERICA]: {
    groups: [
      { id: REFACTOR, name: 'Refactor do front end', order: 1 },
      { id: CHEGADA, name: 'Chegada de novos usuários', order: 2 },
    ],
    placements: [
      ...refactor.map((id) => ({ ref: `task:demo-${id}`, groupId: REFACTOR })),
      ...chegada.map((id) => ({ ref: `task:demo-${id}`, groupId: CHEGADA })),
      { ref: `capy:${CAPY}:thread_tests`, groupId: REFACTOR },
      { ref: `capy:${CAPY}:thread_review`, groupId: REFACTOR },
    ],
  },
  [LIBERDADE]: { groups: [], placements: [] },
  [BKZA]: { groups: [], placements: [] },
}

export const capyOverview = {
  destination: CAPY,
  overview: {
    threads: [
      {
        id: 'thread_tests',
        title: 'Testar no celular',
        status: 'working',
        needsYou: false,
        lastActivityAt: minutesAgo(9),
        captain: 'Capy',
      },
      {
        id: 'thread_review',
        title: 'Revisar o PR do menu',
        status: 'idle',
        needsYou: true,
        lastActivityAt: minutesAgo(4),
        captain: 'Capy',
      },
      {
        id: 'thread_docs',
        title: 'Atualizar a documentação',
        status: 'idle',
        needsYou: false,
        lastActivityAt: minutesAgo(50),
        captain: 'Capy',
      },
    ],
    archived: 0,
    more: false,
  },
}
