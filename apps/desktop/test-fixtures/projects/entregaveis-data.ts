// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Fictional deliverables for the Entregáveis preview: the project "Loja da Ana" and its items.
import type { Deliverable } from '../../src/mexerica/projects-area/deliverables/contract'

export const TEAM = 'demo'
export const PROJECT_ID = '11111111-1111-4111-8111-111111111111'
export const PLAN_ID = '21111111-1111-4111-8111-111111111111'
export const SPEC_ID = '22222222-2222-4222-8222-222222222222'
export const FILE_ID = '23333333-3333-4333-8333-333333333333'
export const REVIEW_ID = '24444444-4444-4444-8444-444444444444'
export const WALKTHROUGH_ID = '25555555-5555-4555-8555-555555555555'
export const TASK_ID = '26666666-6666-4666-8666-666666666666'
export const GROUP_ID = '27777777-7777-4777-8777-777777777777'
export const TASK_GUIDE = 'demo-task-guia'
export const TASK_ASK = 'demo-task-sem-guia'
export const BOT_LUME = 'bot-lume'

const planContent = `# Plano da vitrine

A vitrine nova precisa mostrar os produtos com o preço e o estoque sempre atualizados.

## O que muda

- Cartão de produto com foto, nome e preço
- Filtro por categoria no topo da página
- Aviso de último estoque quando restarem menos de três peças

## Passos

1. Ajustar a lista de produtos
2. Revisar o texto dos botões
3. Testar no celular

## O que ainda falta

- Confirmar as fotos com a Bia
- Falta publicar para teste`

const now = '2026-12-19T18:30:00.000Z'

const guideContent = `# Entrega da vitrine

## O que mudou

A vitrine agora mostra o preço e o estoque juntos, e a finalização da compra tem uma etapa a menos.

## Por que mudou

Os pedidos estavam chegando com o preço desatualizado e as pessoas abandonavam a compra no meio.

## Ordem sugerida de revisão

1. Cartão de produto com foto, nome e preço
2. Aviso de último estoque
3. Texto dos botões da finalização da compra

## O que testar e pendências

- Testar a vitrine no celular
- Confirmar as fotos com a Bia
- Falta publicar para teste

## Notas técnicas

Arquivos: lista de produtos e finalização da compra. Nenhum risco conhecido.`

export const author = (userId: string) => ({ by: 'person' as const, userId })

export const items: Deliverable[] = [
  {
    id: PLAN_ID,
    projectId: PROJECT_ID,
    folder: 'Documentos',
    kind: 'plan',
    title: 'Plano da vitrine',
    status: 'in_progress',
    link: null,
    source: { ...author('demo'), sessionId: TASK_ASK },
    revision: 2,
    createdAt: '2026-12-17T14:00:00.000Z',
    updatedAt: now,
    canManage: true,
    content: planContent,
  },
  {
    id: SPEC_ID,
    projectId: PROJECT_ID,
    folder: 'Documentos',
    kind: 'spec',
    title: 'Especificação da API',
    status: 'done',
    link: null,
    source: author('bia'),
    revision: 1,
    createdAt: '2026-12-16T13:00:00.000Z',
    updatedAt: '2026-12-18T17:10:00.000Z',
    canManage: false,
    content: '# Especificação da API\n\nOs pedidos chegam pelo aplicativo e pela página de vendas.',
  },
  {
    id: FILE_ID,
    projectId: PROJECT_ID,
    folder: 'Documentos',
    kind: 'file',
    title: 'Página de vendas',
    status: 'todo',
    link: 'https://example.com/vendas',
    source: { by: 'bot', userId: 'demo', botId: TASK_ASK, sessionId: TASK_ASK },
    revision: 1,
    createdAt: '2026-12-15T10:00:00.000Z',
    updatedAt: '2026-12-18T11:00:00.000Z',
    canManage: true,
    content: '',
  },
  {
    id: REVIEW_ID,
    projectId: PROJECT_ID,
    folder: 'Revisões',
    kind: 'review',
    title: 'Revisão de dezembro',
    status: 'done',
    link: null,
    source: { by: 'bot', userId: 'demo', botId: TASK_GUIDE, sessionId: TASK_GUIDE },
    revision: 3,
    createdAt: '2026-12-10T09:00:00.000Z',
    updatedAt: '2026-12-18T19:30:00.000Z',
    canManage: true,
    content: '# Revisão de dezembro\n\nTudo certo nos pedidos e no cadastro.',
  },
  {
    id: WALKTHROUGH_ID,
    projectId: PROJECT_ID,
    folder: 'Revisões',
    kind: 'walkthrough',
    title: 'Entrega da vitrine',
    status: 'done',
    link: null,
    source: { by: 'bot', userId: 'demo', botId: TASK_GUIDE, sessionId: TASK_GUIDE },
    revision: 1,
    createdAt: '2026-12-18T15:00:00.000Z',
    updatedAt: '2026-12-18T16:00:00.000Z',
    canManage: true,
    content: guideContent,
  },
  {
    id: TASK_ID,
    projectId: PROJECT_ID,
    folder: 'Revisões',
    kind: 'task',
    title: 'Checklist de lançamento',
    status: 'in_progress',
    link: null,
    source: author('bia'),
    revision: 1,
    createdAt: '2026-12-14T12:00:00.000Z',
    updatedAt: '2026-12-17T18:00:00.000Z',
    canManage: true,
    content: '# Checklist de lançamento\n\n- Conferir as fotos\n- Testar o pagamento',
  },
]

export const area = {
  groups: [{ id: GROUP_ID, name: 'Entrega da vitrine', order: 1 }],
  placements: [
    { ref: `task:${TASK_GUIDE}`, groupId: GROUP_ID },
    { ref: `task:${TASK_ASK}`, groupId: GROUP_ID },
  ],
}

const taskRow = (sessionId: string, title: string, ago: number, avatar?: string) => ({
  sessionId,
  userId: 'demo',
  title,
  firstMessage: title,
  agentRuntime: 'claude-code',
  lastActiveAt: new Date(Date.now() - ago * 60_000).toISOString(),
  createdAt: '2026-12-18T10:00:00.000Z',
  mexericaProjectId: PROJECT_ID,
  isOwner: true,
  ...(avatar ? { avatar } : { credentialSource: { sessionId: BOT_LUME } }),
})

export const conversations = [
  taskRow(BOT_LUME, 'Lume', 5, '16-athena'),
  taskRow(TASK_GUIDE, 'Ajustar a vitrine', 14),
  taskRow(TASK_ASK, 'Revisar o carrinho', 42),
]
