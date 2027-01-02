// Made-up data for the pictures of stage 2: choosing where it runs, running in the cloud, delivered.
import { shopTasks } from './shop-tasks'

import type { DraftPlace } from '../../src/mexerica/where-it-runs/NewWorkPlace'

export const GIFTS = '55555555-5555-4555-8555-555555555555'
const PAGE = '66666666-6666-4666-8666-666666666666'
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()

const claude = { provider: 'claude-code' as const, name: 'Claude' }
const chatgpt = { provider: 'codex' as const, name: 'ChatGPT' }
const grok = { provider: 'grok' as const, name: 'Grok' }

export const places: DraftPlace[] = [
  {
    id: 'cloud',
    name: 'Nuvem',
    note: 'Restam 12 h neste mês',
    icon: 'cloud',
    ais: [
      { provider: 'mexerica-engine', name: 'Mexerica AI' },
      { provider: 'dsh', name: 'DeepSeek', note: 'Sua chave' },
      { ...claude, note: 'Com chave da Anthropic', connect: 'Conectar' },
      { ...chatgpt, note: 'Com chave da OpenAI', connect: 'Conectar' },
      { ...grok, note: 'Você entra quando o trabalho começar' },
    ],
  },
  { id: 'a', name: 'Notebook da Ana', note: 'Este computador', icon: 'this', ais: [claude, chatgpt] },
  { id: 'b', name: 'Computador do escritório', note: 'Desligado', icon: 'other', off: true, ais: [] },
]

export const tasksOf = (projectId: string, delivered: boolean) => {
  const shop = shopTasks(projectId).filter(({ title }) =>
    ['Reescrever a página de trocas'].includes(title),
  )

  return [
    {
      ...shop[0],
      sessionId: GIFTS,
      agentRuntime: 'pi',
      title: 'Página de presentes de Natal',
      firstMessage: 'Página de presentes de Natal',
      lastActiveAt: minutesAgo(delivered ? 1 : 0),
      ...(!delivered && { onCloud: true }),
      runtimeState: { state: delivered ? 'idle' : 'active' },
      lifecycle: { settledAt: null, snoozedUntil: null, wokeReason: null },
    },
    ...shop,
  ]
}

const said = (id: string, role: string, ago: number, parts: object[]) => ({
  id,
  role,
  createdAt: minutesAgo(ago),
  parts,
})
const text = (value: string) => ({ type: 'text', text: value })
const tool = (id: string, toolName: string, input: object, output: unknown = 'ok') => ({
  type: 'tool',
  toolCallId: id,
  toolName,
  input,
  state: output === undefined ? 'input-available' : 'output-available',
  output,
})
const ASK = 'Crie uma página de presentes de Natal com os 12 vasos, separados por preço.'

export const chats = (projectId: string, delivered: boolean): Record<string, unknown[]> => ({
  [GIFTS]: delivered
    ? [
        said('g1', 'user', 19, [text(ASK)]),
        said('g2', 'assistant', 1, [
          text(
            'A página está pronta. Os 12 vasos estão em três faixas: até R$ 50, de R$ 50 a R$ 100 e acima de R$ 100. Conferi no celular e no computador.',
          ),
          tool(
            'entrega',
            'mcp__nuphos-tools__project_deliverables',
            { action: 'create' },
            { item: { id: PAGE, projectId } },
          ),
        ]),
      ]
    : [
        said('g1', 'user', 6, [text(ASK)]),
        said('g2', 'assistant', 1, [
          text('Achei os 12 vasos no catálogo. Vou separar por preço e montar a página.'),
          tool('r1', 'Read', { file_path: 'catalogo/vasos.json' }),
          tool('r2', 'Write', { file_path: 'paginas/presentes.html', content: '' }),
          text('A primeira faixa, até R$ 50, já está montada. Agora faço as outras duas.'),
        ]),
      ],
})

export const deliverable = (projectId: string) => ({
  id: PAGE,
  projectId,
  folder: '',
  kind: 'file',
  title: 'Página de presentes de Natal',
  status: 'in_progress',
  link: null,
  source: { by: 'bot', userId: 'demo' },
  revision: 1,
  createdAt: minutesAgo(1),
  updatedAt: minutesAgo(1),
  canManage: true,
  content: 'Página de presentes de Natal',
  versions: [],
})
