// The left side of ?scene=three|forty: made-up Agents, channels, folders, projects and their works.
import type { AgentConversation } from '../../src/api/agent-types'

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()

type Said = { text: string; minutes: number; unread?: boolean }

const row = (sessionId: string, title: string, { text, minutes, unread }: Said, extra: object) =>
  ({
    sessionId,
    title,
    teamId: 'team',
    firstMessage: '',
    messageCount: 4,
    createdAt: minutesAgo(minutes + 600),
    lastActiveAt: minutesAgo(minutes),
    isOwner: true,
    canArchive: true,
    watching: true,
    lifecycle: {},
    listedLifecycle: {},
    activitySeq: 2,
    readSeq: unread ? 1 : 2,
    lastMessage: { text },
    ...extra,
  }) as unknown as AgentConversation

/** An Agent and the chat with it, as the server lists them. */
const agent = (id: string, name: string, avatar: string, said: Said) => [
  row(`chat-${id}`, name, said, {
    kind: 'channel',
    faces: [{ id, name, agent: { avatar, provider: 'claude-code' } }],
  }),
  row(id, name, { ...said, unread: false }, { avatar, agentRuntime: 'claude-code' }),
]
const channel = (name: string, minutes: number, extra: object = {}, unread = false) =>
  row(
    `channel-${name}`,
    name,
    { text: 'Combinado.', minutes, unread },
    {
      kind: 'channel',
      group: true,
      faces: [
        { id: 'caio', name: 'Caio' },
        { id: 'nina', name: 'Nina', agent: { avatar: '09-frida', provider: 'claude-code' } },
      ],
      ...extra,
    },
  )
const question = (id: string, text: string) => ({
  inputRequests: [
    {
      id,
      category: 'preference',
      question: text,
      options: [],
      askedAt: minutesAgo(9),
      status: 'open',
    },
  ],
})

const project = (index: number, name: string, visibility = 'team') => ({
  id: `${String(index).repeat(8)}-1111-4111-8111-111111111111`,
  name,
  folder: `Mexerica/p${String(index)}`,
  repos: [],
  instructions: '',
  visibility,
  memberIds: [],
  createdBy: 'me',
  canEdit: true,
  revision: 1,
})
const work = (id: string, title: string, projectIndex: number, extra: object) =>
  row(
    id,
    title,
    { text: '', minutes: 12 },
    {
      agentRuntime: 'claude-code',
      mexericaProjectId: project(projectIndex, '').id,
      ...extra,
    },
  )
const running = {
  runtimeState: {
    schemaVersion: 2,
    state: 'running',
    phase: 'thinking',
    epoch: 'e',
    providerEpoch: 'p',
  },
}

const few = [
  ...agent('email', 'E-mail', '05-rembrandt', { text: 'oi', minutes: 1500 }),
  ...agent('images', 'Mexerica Imagens', '09-frida', {
    text: 'Vamos de imagens realistas 🍜 Pelos preços do cardápio, sugiro três pratos.',
    minutes: 3200,
    unread: true,
  }),
  ...agent('upkeep', 'Manutenção', '07-ada', { text: 'Site no ar, sem erros.', minutes: 3300 }),
]
const NAMES = [
  'Cobranças',
  'Atendimento',
  'Redes sociais',
  'Contratos',
  'Estoque',
  'Entregas',
  'Compras',
  'Financeiro',
  'Notas fiscais',
  'Agenda',
  'Fornecedores',
  'Relatórios da diretoria e da contabilidade',
  'Site',
  'Campanhas',
  'Traduções',
  'Recrutamento',
  'Treinamento',
  'Jurídico',
  'Pesquisa de preços',
  'Eventos',
  'Suporte',
  'Qualidade',
  'Vídeos',
  'Blog',
  'Parcerias',
  'Viagens',
  'Cardápio',
  'Logística',
  'Inventário',
  'Metas',
  'Reuniões',
  'Ouvidoria',
  'Assinaturas',
  'Cadastro',
  'Patrimônio',
  'Segurança',
  'Obras',
]
const AVATARS = ['05-rembrandt', '09-frida', '07-ada', '16-athena']
const many = NAMES.flatMap((name, index) =>
  agent(`bot-${String(index)}`, name, AVATARS[index % AVATARS.length], {
    text: index % 3 ? 'Pronto, deixei o resumo na pasta.' : 'Recebi. Aviso quando terminar.',
    minutes: 20 + index * 95,
    unread: index % 7 === 1,
  }),
)

export const SIDES = {
  three: {
    conversations: [...few, channel('geral', 30, {}, true), channel('vendas', 400)],
    projects: [project(1, 'Loja Aurora'), project(2, 'Feira do Bairro', 'private')],
    folders: [],
  },
  forty: {
    conversations: [
      ...few,
      ...many,
      channel('geral', 30, {}, true),
      channel('vendas', 400),
      channel('aprovações', 9, question('q1', 'Posso publicar?')),
      channel('campanha de primavera com a agência', 80),
      channel('entregas', 90),
      channel('financeiro', 120, {}, true),
      channel('marketing', 700),
      channel('suporte', 900),
      work('w1', 'Escolher a foto da capa', 1, question('q2', 'Qual foto?')),
      work('w2', 'Atualizar os preços', 1, running),
      work('w3', 'Publicar a tabela de frete', 2, running),
    ],
    projects: [
      project(1, 'Loja Aurora'),
      project(2, 'Feira do Bairro', 'private'),
      project(3, 'Site novo'),
      project(4, 'Campanha de primavera'),
      project(5, 'Mudança do escritório', 'members'),
      project(6, 'Catálogo 2027'),
    ],
    folders: [
      {
        id: 'folder-shop',
        name: 'Loja',
        sessionIds: ['chat-bot-4', 'chat-bot-5', 'chat-bot-6'],
        collapsed: false,
      },
      {
        id: 'folder-office',
        name: 'Escritório',
        sessionIds: ['chat-bot-7', 'chat-bot-8'],
        collapsed: true,
      },
    ],
  },
}
