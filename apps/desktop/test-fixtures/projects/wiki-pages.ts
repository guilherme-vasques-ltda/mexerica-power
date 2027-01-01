import { writtenAt } from './wiki-common'

import type { WikiPage } from '../../shared/mexerica/project-wiki.ts'

const page = (
  id: string,
  title: string,
  about: string,
  parent?: string,
  extra: Partial<WikiPage> = {},
): WikiPage => ({
  id,
  ...(parent ? { parent } : {}),
  title,
  about,
  depends: [],
  related: [],
  sources: [],
  changedAt: writtenAt,
  ...extra,
})

export const pages: WikiPage[] = [
  page(
    'comecando',
    'Começando pela Mexerica',
    'O que é, para quem serve e as palavras que aparecem no resto.',
    undefined,
    {
      related: ['o-que-e', 'uso', 'partes'],
    },
  ),
  page(
    'o-que-e',
    'O que é a Mexerica Power',
    'Um espaço de trabalho para o time conversar e trabalhar com Agentes.',
    'comecando',
    {
      related: ['vocabulario', 'uso'],
    },
  ),
  page(
    'vocabulario',
    'Palavras do dia a dia',
    'Agente, Conversa, Trabalho, Projeto, Berga e Torre.',
    'comecando',
    {
      related: ['o-que-e', 'comecando'],
    },
  ),
  page(
    'uso',
    'O que as pessoas fazem',
    'O dia a dia: conversar, pedir, acompanhar e responder.',
    undefined,
    {
      related: ['conversas', 'trabalhos', 'areas-pessoais', 'caixa-entrada'],
    },
  ),
  page(
    'conversas',
    'Conversas com Agentes e pessoas',
    'O chat com um Agente ou com um grupo da equipe.',
    'uso',
    {
      depends: ['o-que-e-agente'],
      related: ['trabalhos', 'caixa-entrada'],
    },
  ),
  page(
    'trabalhos',
    'Trabalhos e pedidos pontuais',
    'O pedido isolado que um Agente realiza até o fim.',
    'uso',
    {
      depends: ['o-que-e-agente'],
      related: ['segundo-plano', 'areas-pessoais'],
    },
  ),
  page(
    'areas-pessoais',
    'Minhas tarefas, Pessoas e Notas',
    'As três áreas privadas de cada pessoa na equipe.',
    'uso',
    {
      related: ['conversas', 'trabalhos'],
    },
  ),
  page(
    'caixa-entrada',
    'Caixa de entrada',
    'Só o que precisa da sua resposta e da sua decisão.',
    'uso',
    {
      related: ['conversas', 'trabalhos'],
    },
  ),
  page('agentes', 'Agentes e o Berga', 'Quem faz o trabalho e quem coordena.', undefined, {
    related: ['o-que-e-agente', 'berga', 'torre', 'loops', 'automacoes'],
  }),
  page(
    'o-que-e-agente',
    'O que é um Agente',
    'Um assistente que usa a conta de um provedor escolhido pela equipe.',
    'agentes',
    {
      depends: ['comecando'],
      related: [
        'conversas',
        'trabalhos',
        'segundo-plano',
        'permissoes',
        'berga',
        'torre',
        'loops',
        'automacoes',
        'skills',
        'conectores',
      ],
      sources: [
        { kind: 'repo', repo: 'exemplo/operacao', paths: ['docs/agentes.md', 'docs/conversas.md'] },
        { kind: 'project' },
      ],
    },
  ),
  page(
    'segundo-plano',
    'Pedir trabalho em segundo plano',
    'Pedir agora e receber o resultado depois, no chat ou na barra lateral.',
    'agentes',
    {
      depends: ['o-que-e-agente'],
      related: ['trabalhos', 'loops'],
    },
  ),
  page(
    'permissoes',
    'Permissões e acessos do Agente',
    'O que ele pode abrir, usar e pedir aprovação antes.',
    'agentes',
    {
      depends: ['o-que-e-agente'],
      related: ['conversas', 'skills'],
    },
  ),
  page(
    'berga',
    'O Berga coordena a equipe',
    'Um coordenador que divide um resultado em etapas.',
    'agentes',
    {
      depends: ['o-que-e-agente'],
      related: ['agentes', 'torre', 'automacoes', 'loops'],
    },
  ),
  page(
    'torre',
    'Torre de controle do Berga',
    'As etapas de cada resultado numa tela só.',
    'agentes',
    {
      depends: ['o-que-e-agente', 'berga'],
      related: ['agentes', 'loops'],
    },
  ),
  page(
    'loops',
    'Loops e trabalho recorrente',
    'Verificações e rotinas que voltam sozinhas.',
    'agentes',
    {
      depends: ['o-que-e-agente'],
      related: ['agentes', 'automacoes'],
    },
  ),
  page(
    'automacoes',
    'Agenda, gatilhos e automações',
    'Acordar um Agente por horário, webhook ou evento.',
    'agentes',
    {
      depends: ['o-que-e-agente'],
      related: ['agentes', 'loops', 'berga'],
    },
  ),
  page('partes', 'Aplicativos e recursos', 'Os aplicativos e o que eles têm em comum.', undefined, {
    related: ['skills', 'conectores', 'dentro', 'rodar'],
  }),
  page(
    'skills',
    'Skills e catálogo',
    'Instruções aprovadas que a equipe inteira pode usar.',
    'partes',
    {
      depends: ['o-que-e-agente'],
      related: ['conectores', 'partes'],
    },
  ),
  page(
    'conectores',
    'Conectores e servidores MCP',
    'Serviços externos e ferramentas ligados à equipe.',
    'partes',
    {
      depends: ['o-que-e-agente'],
      related: ['skills', 'partes'],
    },
  ),
  page('dentro', 'Como funciona por dentro', 'As peças e como uma fala com a outra.', undefined, {
    related: ['partes', 'rodar', 'cuidar'],
  }),
  page(
    'rodar',
    'Como colocar para rodar',
    'Do seu computador até um servidor próprio.',
    undefined,
    {
      related: ['dentro', 'cuidar', 'partes'],
    },
  ),
  page(
    'cuidar',
    'Cuidar da operação',
    'Manter no ar, guardar cópias e resolver problemas.',
    undefined,
    {
      related: ['dentro', 'rodar', 'mudar'],
    },
  ),
  page('mudar', 'Como mudar o projeto', 'Para quem vai alterar o código.', undefined, {
    related: ['dentro', 'cuidar'],
  }),
]
