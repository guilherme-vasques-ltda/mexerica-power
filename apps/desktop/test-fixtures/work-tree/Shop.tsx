// A shop's project as one list of work, three levels deep, for looking at the tree whole.
import { ToastProvider } from '../../src/components/ui/ToastProvider'
import { byImportance, withBranch } from '../../src/mexerica/work-tree/tree'
import { WorkList } from '../../src/mexerica/work-tree/WorkList'

import type { AgentConversation } from '../../src/api/agent-types'
import type { PartStatus } from '../../src/mexerica/delegation-card/delegation'
import type { WorkNode, WorkSubject } from '../../src/mexerica/work-tree/tree'

type Subject = WorkSubject & Partial<AgentConversation>
type Sample = [
  id: string,
  parentId: string,
  title: string,
  state: PartStatus,
  agent: string,
  minutes: number,
  more?: { question?: string; options?: string[]; note?: string },
]

const SAMPLES: Sample[] = [
  ['lanc', '', 'Lançar a coleção de verão', 'done', 'Agente do projeto', 4],
  ['fotos', 'lanc', 'Fotos dos 12 vasos', 'done', 'Téo', 6],
  [
    'f1',
    'fotos',
    'Escolher a foto da capa',
    'waiting',
    'Téo',
    3,
    { question: 'Qual foto vai na capa da loja?', options: ['Foto da varanda', 'Foto do ateliê'] },
  ],
  ['f2', 'fotos', 'Tirar o fundo das fotos', 'running', 'Téo', 6, { note: 'Foto 7 de 12' }],
  [
    'f3',
    'fotos',
    'Ajustar a luz das fotos da estufa',
    'queued',
    'Téo',
    0,
    { note: 'Começa depois de Tirar o fundo' },
  ],
  ['f4', 'fotos', 'Separar as fotos boas', 'done', 'Téo', 52],
  ['f5', 'fotos', 'Copiar as fotos da câmera', 'done', 'Téo', 70],
  ['textos', 'lanc', 'Textos dos produtos', 'done', 'Nina', 9],
  ['t1', 'textos', 'Descrever as plantas de sol', 'running', 'Nina', 9],
  ['t2', 'textos', 'Descrever as plantas de sombra', 'running', 'Nina', 12],
  ['t3', 'textos', 'Conferir nomes científicos', 'review', 'Beto', 18],
  ['t4', 'textos', 'Juntar as descrições antigas', 'done', 'Nina', 44],
  ['precos', 'lanc', 'Preços e estoque', 'done', 'Lia', 15],
  ['p1', 'precos', 'Calcular a margem de cada vaso', 'done', 'Lia', 31],
  [
    'p2',
    'precos',
    'Cadastrar os 12 produtos',
    'queued',
    'Lia',
    0,
    { note: 'Começa depois das descrições' },
  ],
  ['p3', 'precos', 'Conferir o estoque com a planilha', 'running', 'Lia', 15],
  [
    'banner',
    'lanc',
    'Banner da página inicial',
    'waiting',
    'Téo',
    2,
    {
      question: 'Qual banner vai para a página inicial?',
      options: ['Coleção de verão', 'Frete grátis'],
    },
  ],
  [
    'celular',
    'lanc',
    'Conferir a loja no celular',
    'queued',
    'Agente do projeto',
    0,
    { note: 'Começa por último' },
  ],
  ['frete', '', 'Corrigir o frete com dois endereços', 'done', 'Agente do projeto', 20],
  ['fr1', 'frete', 'Reproduzir o erro', 'done', 'Agente do projeto', 64],
  ['fr2', 'frete', 'Consertar o cálculo', 'done', 'Agente do projeto', 20],
  [
    'fr2a',
    'fr2',
    'Somar o frete dos dois endereços',
    'failed',
    'Agente do projeto',
    20,
    { note: 'O teste com CEP de Manaus não passou' },
  ],
  [
    'fr2b',
    'fr2',
    'Atualizar os testes',
    'queued',
    'Agente do projeto',
    0,
    { note: 'Começa depois do conserto' },
  ],
  [
    'fr3',
    'frete',
    'Avisar os 3 clientes afetados',
    'waiting',
    'Nina',
    22,
    {
      question: 'Posso enviar o aviso para os três clientes?',
      options: ['Enviar', 'Quero ler antes'],
    },
  ],
  ['reab', '', 'Preparar a reabertura de segunda', 'done', 'Agente do projeto', 11],
  ['r1', 'reab', 'Avisar quando um produto volta ao estoque', 'running', 'Agente do projeto', 1],
  ['r2', 'reab', 'Carta para quem já comprou', 'done', 'Nina', 11],
  ['r2a', 'r2', 'Escrever a carta', 'done', 'Nina', 40],
  ['r2b', 'r2', 'Montar a lista de envio', 'running', 'Lia', 11],
  ['r3', 'reab', 'Horário de atendimento no site', 'done', 'Agente do projeto', 95],
  [
    'r4',
    'reab',
    'Testar a compra do começo ao fim',
    'queued',
    'Agente do projeto',
    0,
    { note: 'Começa domingo às 18h' },
  ],
  ['trocas', '', 'Reescrever a página de trocas', 'review', 'Nina', 62],
  ['insta', '', 'Calendário de posts de janeiro', 'done', 'Nina', 80],
  ['i1', 'insta', 'Ideias para 12 posts', 'done', 'Nina', 130],
  ['i2', 'insta', 'Imagens dos posts', 'done', 'Téo', 88],
  ['i3', 'insta', 'Legendas', 'done', 'Nina', 80],
  ['i4', 'insta', 'Agendar os posts', 'done', 'Nina', 80],
  ['busca', '', 'Melhorar a busca da loja', 'done', 'Agente do projeto', 300],
  [
    'email',
    '',
    'Trocar o e-mail de contato em todas as páginas, no rodapé e nas mensagens automáticas',
    'done',
    'Agente do projeto',
    1500,
  ],
  ['menu', '', 'Novo menu do site', 'done', 'Téo', 2900],
]
const SHORT = new Set(['frete', 'fr1', 'fr2', 'fr2a', 'fr2b', 'fr3', 'trocas', 'busca'])

const FACES: Record<string, string> = {
  Téo: 'pitanguel',
  Nina: 'pitchaya',
  Lia: 'planilhaca',
  'Agente do projeto': 'base',
  Beto: 'maracuja-lunar',
}

function nodesOf(samples: Sample[], parentId = '', depth = 1): WorkNode<Subject>[] {
  return samples
    .filter(([, parent]) => parent === parentId)
    .toSorted((a, b) => (a[5] || Infinity) - (b[5] || Infinity))
    .map(([id, , title, state, agent, minutes, more]) => {
      const below = nodesOf(samples, id, depth + 1)
      const askedAt = new Date(Date.now() - minutes * 60_000).toISOString()
      const node: WorkNode<Subject> = {
        conversation: {
          sessionId: id,
          title,
          lastActiveAt: askedAt,
          agentRuntime: 'claude-code',
          isOwner: true,
          ...(more?.question && {
            inputRequests: [
              {
                id: `${id}-question`,
                category: 'preference',
                question: more.question,
                options: more.options,
                askedAt,
                status: 'open',
              },
            ],
          }),
        },
        state,
        depth,
        ...(parentId && { parentId }),
        face: { id: agent, name: agent, avatar: FACES[agent] },
        ...(more?.note && { note: more.note }),
      }

      return { node: withBranch(node, below), below }
    })
    .sort((a, b) => byImportance(a.node, b.node))
    .flatMap(({ node, below }) => [node, ...below])
}

export function Shop({ long, width }: { long: boolean; width: number }) {
  return (
    <ToastProvider>
      <main className="h-screen bg-surface-sheet text-main">
        <div style={{ width }} className="flex h-full flex-col border-e border-line-control">
          <WorkList
            nodes={nodesOf(long ? SAMPLES : SAMPLES.filter(([id]) => SHORT.has(id)))}
            label="Trabalhos do projeto"
            scope={{ userId: 'sample', teamId: 'sample', workId: 'shop' }}
            onOpen={(sessionId) => console.info('open', sessionId)}
          />
        </div>
      </main>
    </ToastProvider>
  )
}
