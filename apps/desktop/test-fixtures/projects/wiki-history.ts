import { blocks } from './wiki-blocks'
import { P, at, updatedAt, writtenAt } from './wiki-common'
import { pages } from './wiki-pages'

import type { WikiVersionSummary } from '../../shared/mexerica/project-wiki.ts'
import type { ServerProject } from '../../src/mexerica/projects/contract'
import type { AreaTask } from '../../src/mexerica/projects-area/model'

export const changeSummaries = [
  {
    page: 'conversas',
    heading: 'Voltar e continuar',
    reason: 'Dá para baixar uma Conversa em um arquivo de texto.',
    at: updatedAt,
  },
  {
    page: 'caixa-entrada',
    heading: 'O que aparece na Caixa de entrada',
    reason: 'A Caixa de entrada agora mostra itens pessoais do Slack e do Asana.',
    at: updatedAt,
  },
  {
    page: 'trabalhos',
    heading: 'Quem cria um Trabalho',
    reason: 'Entrou a Pergunta rápida, que não cria um Trabalho.',
    at: at(1, 18, 5),
  },
  {
    page: 'segundo-plano',
    heading: 'Pedir agora e receber depois',
    reason: 'A lista de trabalhos auxiliares agora mostra a árvore inteira.',
    at: at(1, 18, 5),
  },
  {
    page: 'automacoes',
    heading: 'Calendário e lembretes',
    reason: 'Mudar o horário de um evento do Google aparece na hora no Calendário.',
    at: at(2, 11, 40),
  },
]

const pageTitle = (id: string) => pages.find((item) => item.id === id)?.title ?? id
const change = (
  id: string,
  summary: (typeof changeSummaries)[number],
  kind: 'added' | 'changed' | 'removed' = 'changed',
) => ({
  id,
  page: summary.page,
  title: pageTitle(summary.page),
  ...(summary.heading ? { heading: summary.heading } : {}),
  kind,
  ...(summary.reason ? { reason: summary.reason } : {}),
})

const diffs: Record<string, { before: string; after: string }> = {
  'conversas:Voltar e continuar': {
    before:
      'Quando você fechar o aplicativo, a Conversa continua guardada na barra lateral e pode ser reaberta depois.',
    after:
      'Quando você fechar o aplicativo, a Conversa continua guardada na barra lateral e pode ser reaberta depois. Para guardar uma cópia, use **Baixar conversa** no menu Mais ações. O arquivo registra quem escreveu, quando e os nomes dos anexos.',
  },
  'caixa-entrada:O que aparece na Caixa de entrada': {
    before:
      'Aparecem ali as perguntas do Agente, os pedidos de aprovação e as menções em canais compartilhados.',
    after:
      'Aparecem ali as perguntas do Agente, os pedidos de aprovação de ferramentas e fluxos, as menções em canais compartilhados e os pedidos de colegas para usar o seu computador. Cada linha mostra a origem, a hora e o motivo.',
  },
  'trabalhos:Quem cria um Trabalho': {
    before: 'Um Trabalho nasce de um pedido numa Conversa ou de uma automação.',
    after:
      'Um Trabalho nasce de um pedido numa Conversa, de uma automação ou da Caixa de entrada. A Pergunta rápida não cria um Trabalho: ela devolve a resposta direto no chat.',
  },
  'segundo-plano:Pedir agora e receber depois': {
    before: 'Enquanto o Agente trabalha, a lista mostra os trabalhos auxiliares.',
    after:
      'Escolha **Em segundo plano** na mensagem ou peça um Trabalho. Enquanto o Agente trabalha, a barra lateral mostra os trabalhos auxiliares em três níveis e cada etapa aparece no Trabalho correspondente.',
  },
  'automacoes:Calendário e lembretes': {
    before: 'O Calendário reúne execuções de automações e verificações de Loops.',
    after:
      'O Calendário reúne execuções de automações, próximas verificações de Loops, lembretes e tarefas pessoais. Mudar o horário de um evento do Google aparece na hora no Calendário.',
  },
}

export const versionItems: WikiVersionSummary[] = [
  {
    revision: 6,
    author: 'auto',
    at: updatedAt,
    canUndo: true,
    changes: [change('v6-0', changeSummaries[0]), change('v6-1', changeSummaries[1])],
  },
  {
    revision: 5,
    author: 'ana',
    at: at(1, 18, 5),
    canUndo: true,
    changes: [change('v5-0', changeSummaries[2]), change('v5-1', changeSummaries[3])],
  },
  {
    revision: 4,
    author: 'auto',
    at: at(2, 11, 40),
    canUndo: true,
    changes: [change('v4-0', changeSummaries[4])],
  },
  {
    revision: 1,
    author: 'auto',
    at: writtenAt,
    created: true,
    canUndo: false,
    changes: ['comecando', 'uso', 'agentes', 'o-que-e-agente', 'partes'].map((id, index) => ({
      id: `v1-${index}`,
      page: id,
      title: pageTitle(id),
      kind: 'added' as const,
    })),
  },
]
export const detailedVersion = (revision: number): WikiVersionSummary => {
  const item = versionItems.find((version) => version.revision === revision) ?? versionItems[0]

  return {
    ...item,
    changes: item.changes.map((entry) => {
      const diff =
        diffs[`${entry.page}:${entry.heading ?? ''}`] ??
        (entry.kind === 'added'
          ? { before: null, after: blocks.find((part) => part.page === entry.page)?.text ?? '' }
          : { before: null, after: null })

      return { ...entry, before: diff.before, after: diff.after }
    }),
  }
}

export const notes = [
  {
    id: 'note-1',
    kind: 'decision' as const,
    text: 'A Wiki é escrita a partir dos repositórios, das decisões e dos Trabalhos do projeto.',
    version: 1,
    authorId: 'ana',
    updatedAt: at(2, 12, 0),
    forgottenAt: null,
    canManage: true,
  },
  {
    id: 'note-2',
    kind: 'decision' as const,
    text: 'Uma parte escrita por uma pessoa não muda nas próximas atualizações automáticas.',
    version: 1,
    authorId: 'ana',
    updatedAt: at(4, 9, 30),
    forgottenAt: null,
    canManage: true,
  },
  {
    id: 'note-3',
    kind: 'note' as const,
    text: 'O limite diário padrão é de 6 atualizações automáticas.',
    version: 1,
    authorId: 'ana',
    updatedAt: at(6, 16, 10),
    forgottenAt: null,
    canManage: true,
  },
]

export const baseProject: ServerProject = {
  id: P,
  name: 'Mexerica Power',
  folder: 'exemplo/mexerica',
  repos: [
    { fullName: 'exemplo/mexerica', branch: 'main' },
    { fullName: 'exemplo/site', branch: 'main' },
    { fullName: 'exemplo/operacao', branch: 'main' },
  ],
  instructions:
    'Um lugar para o time conversar e trabalhar com Agentes de IA na mesma Conversa. Cada um traz a IA que já usa, e o trabalho aparece no computador, no celular e no navegador.',
  visibility: 'team',
  memberIds: [],
  createdBy: 'ana',
  canEdit: true,
  revision: 1,
}

export const tasks: AreaTask[] = [
  {
    ref: 'task:waiting',
    title: 'Escolher a ordem das Conversas na lateral',
    state: 'waiting',
    who: 'Ana',
    lastActivityAt: updatedAt,
    source: 'native',
    own: true,
  },
  {
    ref: 'task:working',
    title: 'Mostrar os Trabalhos em três níveis',
    state: 'working',
    who: 'Ana',
    lastActivityAt: updatedAt,
    source: 'native',
    own: true,
  },
]
