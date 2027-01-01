import type { AgentConversation } from '../../src/api/agent-types'
import type {
  BergaBot,
  BergaProposal,
  BergaRequest,
  TowerItem,
  TowerPage,
} from '../../src/mexerica/berga/contract'

const now = new Date().toISOString()

const BOTS = {
  email: 'E-mail',
  images: 'Mexerica Imagens',
  upkeep: 'Manutenção',
}

type BotKey = keyof typeof BOTS

const bots: BergaBot[] = Object.entries(BOTS).map(([botId, name]) => ({
  botId,
  name,
  summary: '',
  ready: true,
  busy: false,
  capabilities: [],
}))

const item = (
  sessionId: string,
  botId: BotKey,
  title: string,
  status: TowerItem['status'],
): TowerItem => ({
  sessionId,
  title,
  botId,
  botName: BOTS[botId],
  source: 'bot',
  status,
  updatedAt: now,
  owned: true,
})

type Part = [BotKey, string, string, string?]

const request = (id: string, title: string, status: string, parts: Part[]): BergaRequest => ({
  id,
  title,
  status,
  createdAt: now,
  originSessionId: `origin-${id}`,
  canStop: status === 'running',
  steps: parts.map(([botId, step, state, reason], index) => ({
    index,
    botId,
    title: step,
    status: state,
    sessionId: `${id}-${String(index)}`,
    ...(reason ? { reason } : {}),
  })),
})

const asks = (sessionId: string, question: string, body: string, options: string[]) =>
  ({
    sessionId,
    isOwner: true,
    title: question,
    createdAt: now,
    lastActiveAt: now,
    inputRequests: [
      {
        id: `q-${sessionId}`,
        category: 'preference',
        question,
        body,
        options,
        askedAt: now,
        status: 'open',
      },
    ],
  }) as unknown as AgentConversation

const folder = request('folder', 'Checar a pasta .capy', 'running', [
  ['upkeep', 'Listar o que está na pasta', 'done'],
  ['upkeep', 'Ver o que já foi mesclado', 'done'],
  ['upkeep', 'Ver o que está parado', 'running'],
  ['upkeep', 'Escrever o resumo', 'pending'],
])
const menu = request('menu', 'Imagens do cardápio', 'running', [
  ['images', 'Escolher os pratos', 'done'],
  ['images', 'Fotografar', 'done'],
  ['images', 'Recortar o fundo', 'done'],
  ['images', 'Ajustar as cores', 'running'],
  ['images', 'Enviar', 'pending'],
])
const finished = [
  item('bills', 'email', 'Boletos da semana', 'done'),
  item('hours', 'upkeep', 'Horário da loja no site', 'done'),
]

const accountant = request('accountant', 'Responder à contabilidade', 'running', [
  ['email', 'Ler o pedido', 'done'],
  ['email', 'Juntar os comprovantes', 'done'],
  ['email', 'Confirmar a reunião', 'running'],
])
const domain = request('domain', 'Renovar o domínio do site', 'running', [
  ['upkeep', 'Conferir o vencimento', 'done'],
  ['upkeep', 'Renovar', 'running'],
])
const questions = [
  asks(
    'accountant-2',
    'Posso confirmar a reunião de terça?',
    'Vou responder: “Confirmado, terça às 10h.”',
    ['Recusar', 'Confirmar'],
  ),
  asks('domain-1', 'Renovo por 1 ou 2 anos?', 'Vence em 12 de janeiro.', ['1 ano', '2 anos']),
]

const proposal: BergaProposal = {
  id: 'new-agent',
  name: 'Cobranças',
  role: 'Acompanha os boletos em atraso',
  createdAt: now,
  kind: 'bot',
}

const page = (
  items: TowerItem[],
  requests: BergaRequest[],
  proposals: BergaProposal[] = [],
): TowerPage => ({ items, requests, proposals, bots, nextCursor: null, asOf: now })

const SCENES: Record<string, { tower: TowerPage; asked: AgentConversation[] }> = {
  common: { tower: page(finished, [menu]), asked: [] },
  waiting: { tower: page(finished, [accountant, domain, folder, menu]), asked: questions },
  empty: { tower: page([], []), asked: [] },
  many: {
    tower: page(
      [
        ...finished,
        item('command', 'upkeep', 'Limpar os arquivos antigos do servidor', 'attention'),
        item('single', 'email', 'Resumo das mensagens de fornecedores da semana', 'working'),
        item('lost', 'images', 'Banner da promoção', 'unknown'),
        item('review', 'images', 'Logotipo para o evento', 'ready'),
      ],
      [
        accountant,
        folder,
        menu,
        request('catalog', 'Montar o catálogo de primavera com preços novos', 'running', [
          ['images', 'Fotos', 'done'],
          ['email', 'Preços do fornecedor', 'running'],
          ['upkeep', 'Publicar', 'pending'],
        ]),
        request('backup', 'Cópia de segurança da loja', 'failed', [
          ['upkeep', 'Entrar no servidor', 'done'],
          ['upkeep', 'Copiar os arquivos', 'failed', 'O disco de destino está cheio.'],
        ]),
      ],
      [proposal],
    ),
    asked: questions.slice(0, 1),
  },
}

// The chat scenes: Berga's conversation beside the column.
SCENES.chat = { tower: page(finished, [menu]), asked: [] }
SCENES.card = { tower: page(finished, [folder, menu]), asked: [] }
SCENES.collapsed = { tower: page(finished, [accountant, domain, folder, menu]), asked: questions }

// ?scene=team: one request handed to three Agents, with projects and a measured cost.
const shop = { id: 'aurora', name: 'Loja Aurora' }
const spring = request('spring', 'Campanha de primavera', 'running', [
  ['images', 'Fotografar as novidades', 'done'],
  ['email', 'Pedir os preços ao fornecedor', 'running'],
  ['upkeep', 'Publicar no site', 'pending'],
])

spring.steps = spring.steps.map((step, index) => ({
  ...step,
  ...(index === 1 ? {} : { project: shop }),
  ...(step.status === 'pending' ? { sessionId: undefined } : {}),
  until: {
    pullRequest: 'https://github.com/example/shop/pull/1',
    attempt: 1,
    maxAttempts: 1,
    maxCostUsd: 2,
    costUsd: 0.14,
    attempts: [],
  },
}))
// The tool's result carries no cost yet; the tower's reading brings it.
const asHanded = { ...spring, steps: spring.steps.map(({ until: _until, ...step }) => step) }

SCENES.team = { tower: page(finished, [spring, menu]), asked: [] }

const words = (text: string) => ({ type: 'text' as const, text })
const said = (id: string, text: string) => ({
  id,
  role: 'user' as const,
  parts: [words(text)],
  createdAt: Date.parse(now),
  metadata: { sender: { type: 'user' as const, id: 'me', displayName: 'Ana' } },
})
const answered = (id: string, ...parts: unknown[]) => ({
  id,
  role: 'assistant' as const,
  parts,
  createdAt: Date.parse(now),
})

const delegated = (handed: BergaRequest) => ({
  type: 'tool',
  toolCallId: 'delegate',
  toolName: 'mcp__nuphos-tools__berga_delegate',
  state: 'output-available',
  input: {},
  output: { content: [words(JSON.stringify(handed))] },
})

export function transcript(name: string) {
  const start = [
    said('u1', 'Oi'),
    said('u2', 'Teste'),
    answered(
      'a1',
      words(
        'Oi, Ana 👋 Teste recebido, estou aqui.\n\nFicou pendente a checagem da `.capy`, para saber o que já foi mesclado ou está parado. Agora posso pedir isso ao Agente de Manutenção, que só olha e não apaga nada. Quer que eu peça?',
      ),
    ),
  ]

  if (name === 'chat') return start

  return [
    ...start,
    said('u3', 'Pode pedir.'),
    answered(
      'a2',
      words('Pedi ao Agente de Manutenção. Aviso aqui quando terminar.'),
      delegated(name === 'team' ? asHanded : folder),
    ),
  ]
}

export const scene = (name: string) => SCENES[name] ?? SCENES.common
