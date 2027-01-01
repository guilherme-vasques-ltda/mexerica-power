// Fictional teams, issues and Tasks for the Issues preview.
import type {
  Issue,
  IssueState,
  IssueTask,
  Label,
  Person,
  TeamMeta,
} from '../../shared/mexerica/project-issues/model'

export const TEAM = 'demo-team'
export const PROJECT_ID = '10000000-0000-4000-8000-000000000001'

const uuid = (kind: number, n: number) =>
  `${kind}0000000-0000-4000-8000-${String(n).padStart(12, '0')}`

const person = (n: number, name: string): Person => ({
  id: uuid(2, n),
  name,
  avatarUrl: null,
  url: `https://linear.app/example/profiles/${n}`,
})

export const PEOPLE = {
  ma: person(1, 'Marina Prado'),
  an: person(2, 'Ana Prado'),
  ca: person(3, 'Caio Lemos'),
  ri: person(4, 'Rita Nunes'),
}

const label = (n: number, name: string, color: string): Label => ({ id: uuid(3, n), name, color })
const LABELS = {
  bug: label(1, 'Defeito', '#D64545'),
  cel: label(2, 'Celular', '#4C8BD6'),
  txt: label(3, 'Texto', '#8A63D2'),
  des: label(4, 'Desenho', '#D98A1F'),
  pag: label(5, 'Pagamento', '#3A9A6B'),
}

const state = (n: number, name: string, type: IssueState['type'], color: string): IssueState => ({
  id: uuid(4, n),
  name,
  type,
  color,
  position: n,
})
const SHOP_STATES = {
  bl: state(1, 'Backlog', 'backlog', '#8A8F98'),
  td: state(2, 'A fazer', 'unstarted', '#8A8F98'),
  pg: state(3, 'Em andamento', 'started', '#D9A21B'),
  rv: state(4, 'Em revisão', 'started', '#3F9A5B'),
  dn: state(5, 'Concluída', 'completed', '#5E6AD2'),
  cn: state(6, 'Cancelada', 'canceled', '#95A2B3'),
}
const MARKETING_STATES = {
  id: state(11, 'Ideias', 'backlog', '#8A8F98'),
  es: state(12, 'Escrevendo', 'started', '#E07B39'),
  ap: state(13, 'Com o cliente', 'started', '#B455B6'),
  pb: state(14, 'Publicado', 'completed', '#2E9E8F'),
}

const cycle = (n: number, number: number, endsAt: string | null) => ({
  id: uuid(5, n),
  name: null,
  number,
  startsAt: null,
  endsAt,
})
const CYCLES = [cycle(1, 12, '2027-01-10'), cycle(2, 13, null)]

export const PROJECTS = {
  reab: { id: uuid(6, 1), name: 'Reabertura da loja' },
  fid: { id: uuid(6, 2), name: 'Clube de pontos' },
}

const team = (n: number, key: string, name: string) => ({ id: uuid(7, n), key, name })

export const SHOP = team(1, 'LOJ', 'Loja')
export const MARKETING = team(2, 'MKT', 'Marketing')

export const TEAMS: TeamMeta[] = [
  {
    ...SHOP,
    states: Object.values(SHOP_STATES),
    labels: Object.values(LABELS),
    members: Object.values(PEOPLE),
    cycles: CYCLES,
  },
  {
    ...MARKETING,
    states: Object.values(MARKETING_STATES),
    labels: Object.values(LABELS),
    members: Object.values(PEOPLE),
    cycles: [],
  },
]

type Extra = Partial<Pick<Issue, 'dueDate' | 'cycle' | 'project' | 'parentId' | 'subIssues'>>

function issue(
  number: number,
  title: string,
  at: IssueState,
  priority: number,
  assignee: Person | null,
  labels: Label[] = [],
  extra: Extra = {},
  of = SHOP,
): Issue {
  return {
    id: uuid(8, number),
    identifier: `${of.key}-${number}`,
    title,
    url: 'https://linear.app/example',
    priority,
    dueDate: null,
    updatedAt: '2026-12-31T12:00:00.000Z',
    state: at,
    assignee,
    labels,
    cycle: null,
    project: null,
    team: of,
    parentId: null,
    subIssues: { done: 0, total: 0, more: false },
    ...extra,
  }
}

const open = { project: PROJECTS.reab, cycle: CYCLES[0]! }
const { bl, td, pg, rv, dn, cn } = SHOP_STATES
const { bug, cel, txt, des, pag } = LABELS
const { ma, an, ca, ri } = PEOPLE
const parent = { ...open, parentId: uuid(8, 30) }

export const ISSUES: Issue[] = [
  issue(58, 'Frete errado quando o pedido tem dois endereços', rv, 1, an, [bug, pag], {
    ...open,
    dueDate: '2027-01-02',
  }),
  issue(57, 'Avisar quando um produto volta ao estoque', pg, 2, ma, [cel], open),
  issue(55, 'Banner da coleção de verão em três tamanhos', pg, 3, ri, [des, cel], open),
  issue(30, 'Deixar a loja pronta para a reabertura de segunda', pg, 2, ma, [cel], {
    ...open,
    dueDate: '2027-01-04',
    subIssues: { done: 3, total: 4, more: false },
  }),
  issue(60, 'Botão de comprar some no celular com letra grande', td, 1, null, [bug, cel], {
    ...open,
    dueDate: '2026-12-30',
  }),
  issue(54, 'Escrever a página de trocas em linguagem simples', td, 3, ma, [txt], open),
  issue(52, 'Guardar o endereço do cliente entre compras', td, 2, ca, [pag], { cycle: CYCLES[1]! }),
  issue(49, 'Busca que entende nome de planta sem acento', td, 4, null, [], { cycle: CYCLES[1]! }),
  issue(47, 'Pontos para quem compra todo mês', bl, 3, an, [], { project: PROJECTS.fid }),
  issue(44, 'Cartão-presente', bl, 4, null, [pag], { project: PROJECTS.fid }),
  issue(
    41,
    'Trocar as fotos antigas dos vasos por fotos com fundo claro, uma por uma, começando pelos mais vendidos',
    bl,
    0,
    null,
    [des],
  ),
  issue(56, 'Preço com desconto aparece duas vezes', dn, 2, an, [bug], open),
  issue(50, 'Loja abre em menos de dois segundos', dn, 3, ma, [cel], { cycle: CYCLES[0]! }),
  issue(39, 'Entrar com o número do celular', cn, 0, null),
  issue(31, 'Fotos novas na página inicial', dn, 3, ma, [], parent),
  issue(32, 'Textos das 12 plantas', dn, 3, ri, [], parent),
  issue(33, 'Preço e estoque da coleção', dn, 3, an, [], parent),
  issue(34, 'Comprar pelo celular sem ajuda', pg, 1, ca, [cel], {
    ...parent,
    subIssues: { done: 1, total: 2, more: false },
  }),
  issue(35, 'Testar a compra em um celular pequeno', pg, 2, ma, [cel], {
    ...open,
    parentId: uuid(8, 34),
  }),
  issue(36, 'Aumentar o botão de pagar', dn, 3, ri, [], { ...open, parentId: uuid(8, 34) }),
]

for (const [place, each] of ISSUES.entries()) if (each.parentId) each.subIssueSortOrder = place

const post = (
  number: number,
  title: string,
  at: IssueState,
  priority: number,
  assignee: Person | null,
  labels: Label[],
) => issue(number, title, at, priority, assignee, labels, {}, MARKETING)
const { es, ap, pb, id } = MARKETING_STATES

export const MARKETING_ISSUES: Issue[] = [
  post(21, 'Post do dia da reabertura', ap, 2, ri, [txt]),
  post(19, 'Carta para quem já comprou', es, 3, ca, [txt]),
  post(15, 'Vídeo curto do ateliê', id, 4, null, [des]),
  post(12, 'Fotos da equipe para o site', pb, 0, ri, [des]),
]

export const BOTS = [
  { sessionId: 'bot-main', title: 'Agente do projeto', avatar: 'mexerica:base' },
  { sessionId: 'bot-teo', title: 'Téo', avatar: 'mexerica:designer' },
]

const task = (
  sessionId: string,
  title: string,
  number: number,
  status: IssueTask['status'],
  bot = BOTS[0]!,
): IssueTask => ({
  sessionId,
  title,
  own: true,
  status,
  bot: { id: bot.sessionId, name: bot.title },
  pulls: [],
  issueId: uuid(8, number),
  sync: 'ok',
})

export const TASKS: IssueTask[] = [
  task('t58', 'Corrigir o frete com dois endereços', 58, 'ready'),
  task('t57', 'Avisar quando um produto volta ao estoque', 57, 'open'),
  task('t55', 'Banner da coleção de verão', 55, 'open', BOTS[1]),
  {
    ...task('t30', 'Preparar a reabertura', 30, 'open'),
    pulls: [
      {
        key: 'example/shop#41',
        title: 'Fotos novas na página inicial',
        url: 'https://github.com/example/shop/pull/41',
        state: 'open',
        linkedAt: '2026-12-31T08:40:00.000Z',
      },
    ],
  },
  task('t56', 'Corrigir o preço repetido', 56, 'done'),
  task('t34', 'Revisar o caminho da compra', 34, 'open', BOTS[1]),
  task('t35', 'Testar no celular pequeno', 35, 'open'),
  {
    ...task('t31', 'Trocar as fotos da página inicial', 30, 'done', BOTS[1]),
    report: {
      summary: 'As fotos novas estão na página inicial, em três tamanhos.',
      at: '2026-12-30T18:00:00.000Z',
    },
  },
]

export const RUNNING = ['t57', 't55', 't30', 't34', 't35']
