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
- Publicar em homologação`

const now = '2026-12-19T18:30:00.000Z'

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
    source: { ...author('demo'), sessionId: 'demo-plano' },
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
    source: { by: 'bot', userId: 'bot-lume', sessionId: 'demo-lume' },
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
    source: { by: 'bot', userId: 'bot-lume', sessionId: 'demo-lume' },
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
    title: 'Guia do que mudou',
    status: 'todo',
    link: null,
    source: author('demo'),
    revision: 1,
    createdAt: '2026-12-18T15:00:00.000Z',
    updatedAt: '2026-12-18T16:00:00.000Z',
    canManage: true,
    content: '# Guia do que mudou\n\nO checkout agora tem uma etapa a menos.',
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
